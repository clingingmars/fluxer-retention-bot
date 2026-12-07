import {Client, Events, parsePrefixCommand, ChannelType} from '@fluxerjs/core';
import {
  getPolicy,
  listPolicies,
  loadConfig,
  removePolicy,
  upsertPolicy,
} from './config.js';
import {canManageRetention} from './permissions.js';
import {buildRetainPolicyPatch} from './policy-patch.js';
import {purgeAll, summarizeResults} from './purge.js';
import {resolveEffectiveDryRun} from './scan-options.js';
import {formatDuration, formatWhen, parseDuration} from './time.js';

const PREFIX = process.env.BOT_PREFIX || '!';
const CMD = (process.env.COMMAND_NAME || 'retain').toLowerCase();
const INSTANCE = process.env.FLUXER_INSTANCE_URL;
const TOKEN = process.env.FLUXER_BOT_TOKEN;
const SCAN_INTERVAL_MS = Math.max(60_000, Number(process.env.SCAN_INTERVAL_MS) || 3_600_000);
const GLOBAL_DRY_RUN = String(process.env.DRY_RUN || 'true').toLowerCase() !== 'false';

if (!INSTANCE) {
  console.error('FLUXER_INSTANCE_URL is required');
  process.exit(1);
}
if (!TOKEN) {
  console.error('FLUXER_BOT_TOKEN is required');
  process.exit(1);
}

const HELP = `**Fluxer Retention Bot**
Deletes messages older than a per-channel retention window (supports text, announcement, thread, forum, and media channels).

**Setup a channel**
\`${PREFIX}${CMD} add #channel 30d\`
\`${PREFIX}${CMD} set #channel 7d\`
\`${PREFIX}${CMD} pins #channel keep|delete\`
\`${PREFIX}${CMD} remove #channel\`
\`${PREFIX}${CMD} enable #channel\` / \`${PREFIX}${CMD} disable #channel\`

**Run**
\`${PREFIX}${CMD} dry [#channel]\` — count what would be deleted (no deletes)
\`${PREFIX}${CMD} run [#channel]\` — delete now (managers only; respects \`DRY_RUN\` env)
\`${PREFIX}${CMD} run [#channel] --live\` — delete even when global \`DRY_RUN\` is on
\`${PREFIX}${CMD} list\` / \`${PREFIX}${CMD} status\`

**Durations:** \`90m\`, \`12h\`, \`7d\`, \`2w\` (minimum practical value depends on scan interval).
Pinned messages are kept by default. Pinned forum/media posts are never purged (so they are not closed by retention). Forum/media thread starters are never deleted (that would close the post). Messages with document/spreadsheet/presentation/archive attachments are kept whole.
Manager roles: \`MANAGER_ROLE_NAMES\`.
Global dry-run mode: **${GLOBAL_DRY_RUN ? 'ON' : 'OFF'}** (\`DRY_RUN\` env).`;

const NO_PING = {parse: [], users: [], roles: [], repliedUser: false};

let scanning = false;
let lastScanAt = null;
let lastScanSummary = null;

const client = await Client.fromDiscovery(INSTANCE);
client.on('error', (err) => {
  console.error('client error', err?.message || err);
});

function extractChannelId(args) {
  for (const a of args) {
    const m = String(a).match(/(\d{16,22})/);
    if (m) return m[1];
    const mention = String(a).match(/<#(\d{16,22})>/);
    if (mention) return mention[1];
  }
  return null;
}

function isPurgeableChannel(ch) {
  const t = Number(ch?.type);
  return (
    t === ChannelType.GuildText ||
    t === ChannelType.GuildAnnouncement ||
    t === ChannelType.PublicThread ||
    t === ChannelType.PrivateThread ||
    t === ChannelType.AnnouncementThread ||
    t === ChannelType.GuildForum ||
    t === ChannelType.GuildMedia ||
    t === 0 ||
    t === 5 ||
    t === 10 ||
    t === 11 ||
    t === 12 ||
    t === 15 ||
    t === 16
  );
}

async function requireManager(message) {
  if (!message.guildId) {
    await message.reply('Use this in a community.');
    return false;
  }
  const guild = await client.guilds.fetch(message.guildId).catch(() => null);
  if (!(await canManageRetention(guild, message.author.id))) {
    await message.reply('Only a manager role can change retention policy or force a purge.');
    return false;
  }
  return true;
}

function formatPolicyLine(p) {
  const name = p.label ? `**${p.label}**` : '';
  const state = p.enabled ? 'on' : 'OFF';
  return `• <#${p.channelId}> ${name} — retain \`${p.retain}\` (${formatDuration(p.retainMs)}), pinned ${
    p.skipPinned ? 'kept' : 'deleted'
  }, ${state}`;
}

async function runScan({dryRun = false, forceLive = false, onlyChannelId = null, reason = 'scheduled'} = {}) {
  if (scanning) return {busy: true};
  scanning = true;
  const effectiveDry = resolveEffectiveDryRun({
    globalDryRun: GLOBAL_DRY_RUN,
    dryRun,
    forceLive,
  });
  try {
    console.log('scan start', reason, effectiveDry ? 'dry' : 'live', onlyChannelId || 'all');
    const results = await purgeAll(client, {dryRun: effectiveDry, onlyChannelId});
    const summary = summarizeResults(results);
    lastScanAt = Date.now();
    lastScanSummary = {at: lastScanAt, reason, dryRun: effectiveDry, summary, results};
    console.log('scan done', summary);
    return {busy: false, dryRun: effectiveDry, summary, results};
  } finally {
    scanning = false;
  }
}

client.on(Events.Ready, () => {
  console.log(`Logged in as ${client.user?.username} (${client.user?.id})`);
  console.log(`DRY_RUN=${GLOBAL_DRY_RUN} scan every ${SCAN_INTERVAL_MS}ms`);
  try {
    client.user?.setPresence?.({
      status: 'online',
      activities: [{name: `${PREFIX}${CMD} help`, type: 0}],
    });
  } catch (err) {
    console.error('presence failed', err);
  }
  // Initial delayed scan so guild/channel cache can warm
  setTimeout(() => {
    runScan({dryRun: GLOBAL_DRY_RUN, reason: 'startup'}).catch((err) => console.error('startup scan', err));
  }, 15_000);
  setInterval(() => {
    runScan({dryRun: GLOBAL_DRY_RUN, reason: 'interval'}).catch((err) => console.error('interval scan', err));
  }, SCAN_INTERVAL_MS).unref?.();
});

client.on(Events.MessageCreate, async (message) => {
  try {
    if (message.author?.bot) return;
    const parsed = parsePrefixCommand(message.content || '', PREFIX);
    if (!parsed) return;
    const name = String(parsed.command || '').toLowerCase();
    if (name !== CMD && name !== 'retention' && name !== 'janitor') return;
    const args = parsed.args || [];
    const sub = String(args[0] || 'help').toLowerCase();
    const rest = args.slice(1);

    if (sub === 'help' || sub === '?') {
      await message.reply({content: HELP, allowedMentions: NO_PING});
      return;
    }

    if (sub === 'list' || sub === 'status') {
      const policies = listPolicies();
      const lines = policies.length
        ? policies.map(formatPolicyLine).join('\n')
        : '_No channels configured. Use `!retain add #channel 30d`._';
      const scanLine = lastScanAt
        ? `Last scan: ${formatWhen(lastScanAt)} (${lastScanSummary?.dryRun ? 'dry-run' : 'live'}) — scanned ${
            lastScanSummary?.summary?.scanned ?? 0
          }, matched ${lastScanSummary?.summary?.matched ?? 0}, deleted ${
            lastScanSummary?.summary?.deleted ?? 0
          }, kept-attach ${lastScanSummary?.summary?.skippedProtected ?? 0}`
        : 'Last scan: _none yet_';
      await message.reply({
        content:
          `**Retention** (global dry-run **${GLOBAL_DRY_RUN ? 'ON' : 'OFF'}**)\n${lines}\n\n${scanLine}\n` +
          `Scan interval: ${formatDuration(SCAN_INTERVAL_MS)}`,
        allowedMentions: NO_PING,
      });
      return;
    }

    if (sub === 'add' || sub === 'set') {
      if (!(await requireManager(message))) return;
      const channelId = extractChannelId(rest) || message.channelId;
      const retainRaw = rest.find((a) => parseDuration(a)) || rest[rest.length - 1];
      const retain = parseDuration(retainRaw) ? retainRaw : null;
      if (!channelId || !retain) {
        await message.reply(`Usage: \`${PREFIX}${CMD} ${sub} #channel 30d\``);
        return;
      }
      const ch = await client.channels.fetch(channelId).catch(() => null);
      if (!ch || !isPurgeableChannel(ch)) {
        await message.reply('That does not look like a text, thread, or forum channel I can purge.');
        return;
      }
      const existing = getPolicy(channelId);
      const policy = upsertPolicy(
        channelId,
        buildRetainPolicyPatch({
          existing,
          retain: String(retain).toLowerCase(),
          label: ch.name || null,
          updatedAt: Date.now(),
          updatedBy: message.author.id,
        }),
      );
      await message.reply({
        content: `Retention for <#${policy.channelId}> set to \`${policy.retain}\` (pinned ${
          policy.skipPinned ? 'kept' : 'deleted'
        }). ${
          GLOBAL_DRY_RUN ? 'Global DRY_RUN is still ON — deletes are simulated until you set `DRY_RUN=false` or pass `--live`.' : ''
        }`,
        allowedMentions: NO_PING,
      });
      return;
    }

    if (sub === 'pins' || sub === 'pinned') {
      if (!(await requireManager(message))) return;
      const channelId = extractChannelId(rest) || message.channelId;
      if (!getPolicy(channelId)) {
        await message.reply(`Not configured. Use \`${PREFIX}${CMD} add #channel 30d\` first.`);
        return;
      }
      const modeArg = rest.find((a) => !String(a).match(/\d{16,22}/))?.toLowerCase();
      let skipPinned;
      if (['keep', 'skip', 'on', 'true'].includes(modeArg)) {
        skipPinned = true;
      } else if (['delete', 'purge', 'off', 'false'].includes(modeArg)) {
        skipPinned = false;
      } else {
        await message.reply(`Usage: \`${PREFIX}${CMD} pins #channel keep|delete\``);
        return;
      }
      const policy = upsertPolicy(channelId, {
        skipPinned,
        updatedAt: Date.now(),
        updatedBy: message.author.id,
      });
      await message.reply({
        content: `Pinned messages in <#${policy.channelId}> will now be **${policy.skipPinned ? 'kept' : 'deleted'}**.`,
        allowedMentions: NO_PING,
      });
      return;
    }

    if (sub === 'remove' || sub === 'rm' || sub === 'delete') {
      if (!(await requireManager(message))) return;
      const channelId = extractChannelId(rest) || message.channelId;
      if (!removePolicy(channelId)) {
        await message.reply('That channel is not in the retention list.');
        return;
      }
      await message.reply({content: `Removed retention for <#${channelId}>.`, allowedMentions: NO_PING});
      return;
    }

    if (sub === 'enable' || sub === 'disable') {
      if (!(await requireManager(message))) return;
      const channelId = extractChannelId(rest) || message.channelId;
      if (!getPolicy(channelId)) {
        await message.reply(`Not configured. Use \`${PREFIX}${CMD} add #channel 30d\` first.`);
        return;
      }
      const policy = upsertPolicy(channelId, {
        enabled: sub === 'enable',
        updatedAt: Date.now(),
        updatedBy: message.author.id,
      });
      await message.reply({
        content: `<#${policy.channelId}> retention ${policy.enabled ? 'enabled' : 'disabled'}.`,
        allowedMentions: NO_PING,
      });
      return;
    }

    if (sub === 'dry' || sub === 'dryrun' || sub === 'preview') {
      if (!(await requireManager(message))) return;
      if (scanning) {
        await message.reply('A scan is already running — try again in a minute.');
        return;
      }
      const channelId = extractChannelId(rest);
      await message.reply(channelId ? `Dry-run on <#${channelId}>…` : 'Dry-run on all configured channels…');
      const out = await runScan({dryRun: true, onlyChannelId: channelId, reason: 'manual-dry'});
      if (out.busy) {
        await message.reply('Busy.');
        return;
      }
      const lines = out.results
        .map((r) => {
          const tInfo = r.threads != null ? `, ${r.threads} threads` : '';
          if (!r.ok) return `• <#${r.channelId}> error: ${r.error}`;
          const kept = r.skippedProtected ? `, kept-attach ${r.skippedProtected}` : '';
          return `• <#${r.channelId}> scanned ${r.scanned}${tInfo}, would delete **${r.matched}**${kept} (retain \`${r.retain}\`)`;
        })
        .join('\n');
      await message.reply({
        content: `**Dry-run complete**\n${lines || '_No channels._'}`,
        allowedMentions: NO_PING,
      });
      return;
    }

    if (sub === 'run' || sub === 'purge' || sub === 'sweep') {
      if (!(await requireManager(message))) return;
      if (scanning) {
        await message.reply('A scan is already running — try again in a minute.');
        return;
      }
      const channelId = extractChannelId(rest);
      const forceLive = rest.some((a) => String(a).toLowerCase() === '--live');
      if (GLOBAL_DRY_RUN && !forceLive) {
        await message.reply(
          'Global `DRY_RUN=true` — this will only simulate. Pass `--live` to delete anyway, or set `DRY_RUN=false` in `.env` and restart.',
        );
      }
      const willDry = resolveEffectiveDryRun({
        globalDryRun: GLOBAL_DRY_RUN,
        dryRun: false,
        forceLive,
      });
      await message.reply(
        `${willDry ? 'Dry-run' : 'Live purge'} ${channelId ? `on <#${channelId}>` : 'on all configured channels'}…`,
      );
      const out = await runScan({
        dryRun: false,
        forceLive,
        onlyChannelId: channelId,
        reason: 'manual-run',
      });
      if (out.busy) {
        await message.reply('Busy.');
        return;
      }
      const lines = out.results
        .map((r) => {
          const tInfo = r.threads != null ? `, ${r.threads} threads` : '';
          if (!r.ok) return `• <#${r.channelId}> error: ${r.error}`;
          const kept = r.skippedProtected ? `, kept-attach ${r.skippedProtected}` : '';
          return `• <#${r.channelId}> scanned ${r.scanned}${tInfo}, matched ${r.matched}, deleted **${r.deleted}**${kept}`;
        })
        .join('\n');
      await message.reply({
        content: `**${out.dryRun ? 'Dry-run' : 'Purge'} complete**\n${lines || '_No channels._'}`,
        allowedMentions: NO_PING,
      });
      return;
    }

    await message.reply({content: HELP, allowedMentions: NO_PING});
  } catch (err) {
    console.error('handler error', err);
    try {
      await message.reply('Something went wrong running that command.');
    } catch {}
  }
});

// Touch config on boot so data dir exists
loadConfig();

await client.login(TOKEN);
