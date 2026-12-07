import {listPolicies} from './config.js';
import {messageHasProtectedAttachment} from './attachments.js';
import {formatDuration} from './time.js';

const PAGE_SIZE = 100;
const BULK_SIZE = 100;
const MAX_ARCHIVED_THREAD_PAGES = 20;
/** Discord/Fluxer channel flag: forum/media post is pinned to the parent. */
const CHANNEL_FLAG_PINNED = 1 << 1;

function envInt(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function isForumOrMedia(channel) {
  const t = Number(channel?.type);
  return t === 15 || t === 16 || (Boolean(channel?.threads) && !channel?.messages?.fetch);
}

/**
 * Forum/media posts can be pinned on the parent channel via channel flags.
 * Retention must not touch those threads — deleting their starter (or emptying
 * them) would close/archive a post that moderators intentionally pinned.
 */
export function isPinnedForumThread(thread) {
  if (!thread) return false;
  if (thread.pinned === true) return true;
  const flags = Number(thread.flags ?? 0);
  return Number.isFinite(flags) && (flags & CHANNEL_FLAG_PINNED) !== 0;
}

/**
 * Forum/media (and message-started) threads use the starter message id as the
 * channel id. Deleting that message closes/deletes the whole post — including
 * newer replies still inside the retention window.
 */
export function isThreadStarterMessage(channel, msg) {
  if (!channel?.id || !msg?.id) return false;
  return String(msg.id) === String(channel.id);
}

function messageCreatedMs(msg) {
  const d = msg.createdAt;
  if (d instanceof Date) return d.getTime();
  if (typeof d === 'string' || typeof d === 'number') return new Date(d).getTime();
  // Snowflake fallback: (id >> 22) + Discord/Fluxer epoch
  try {
    const id = BigInt(msg.id);
    return Number((id >> 22n) + 1420070400000n);
  } catch {
    return 0;
  }
}

async function deleteChunk(channel, chunk, channelId) {
  if (!chunk.length) return {deleted: 0, errors: []};
  try {
    await channel.bulkDelete(chunk);
    return {deleted: chunk.length, errors: []};
  } catch (err) {
    if (chunk.length === 1) {
      if (err?.statusCode === 404) return {deleted: 0, errors: []};
      return {deleted: 0, errors: [err.message || String(err)]};
    }
    console.warn(
      `bulkDelete failed for ${channelId} (${chunk.length} msgs), falling back to single deletes:`,
      err?.message || err,
    );
    let deleted = 0;
    const errors = [];
    for (const id of chunk) {
      try {
        await channel.bulkDelete([id]);
        deleted += 1;
      } catch (singleErr) {
        if (singleErr?.statusCode !== 404) {
          errors.push(`${id}: ${singleErr?.message || singleErr}`);
        }
      }
      await sleep(250);
    }
    return {deleted, errors};
  }
}

async function fetchForumThreads(client, channel) {
  const byId = new Map();
  if (channel.guildId) {
    try {
      const guild = await client.guilds.fetch(channel.guildId);
      const active = await guild.fetchActiveThreads();
      for (const t of active?.threads?.values?.() || active?.threads || []) {
        if (String(t.parentId) === String(channel.id)) {
          byId.set(String(t.id), t);
        }
      }
    } catch (err) {
      console.warn('fetchActiveThreads failed', channel.id, err?.message || err);
    }
  }
  if (channel.threads?.fetchArchived) {
    let before = undefined;
    for (let page = 0; page < MAX_ARCHIVED_THREAD_PAGES; page += 1) {
      try {
        const res = await channel.threads.fetchArchived({type: 'public', limit: 100, before});
        const list = [...(res?.threads?.values?.() || res?.threads || [])];
        for (const t of list) {
          byId.set(String(t.id), t);
        }
        if (!res?.hasMore || !list.length) break;
        const last = list[list.length - 1];
        const nextBefore = last?.threadMetadata?.archiveTimestamp || last?.archiveTimestamp;
        if (!nextBefore || nextBefore === before) break;
        before = nextBefore;
        await sleep(200);
      } catch (err) {
        console.warn('fetchArchived failed', channel.id, err?.message || err);
        break;
      }
    }
  }
  return [...byId.values()];
}

async function purgeMessageChannel(channel, policy, {dryRun, maxDelete, maxPages}) {
  const cutoff = Date.now() - policy.retainMs;
  let before = undefined;
  let scanned = 0;
  let matched = 0;
  let deleted = 0;
  let skippedProtected = 0;
  let skippedStarters = 0;
  let pages = 0;
  let hitLiveWindow = false;
  const sampleIds = [];
  const deleteErrors = [];

  // Cap both dry-run matches and live deletes with the same budget.
  while (pages < maxPages && matched < maxDelete) {
    pages += 1;
    const opts = {limit: PAGE_SIZE};
    if (before) opts.before = before;
    let batch;
    try {
      batch = await channel.messages.fetch(opts);
    } catch (err) {
      return {
        channelId: policy.channelId,
        label: policy.label,
        ok: false,
        error: err.message || String(err),
        scanned,
        matched,
        deleted,
        skippedProtected,
        skippedStarters,
        dryRun,
      };
    }

    const msgs = [...(batch?.values?.() || batch || [])];
    if (!msgs.length) break;

    // API returns newest-first typically
    msgs.sort((a, b) => messageCreatedMs(b) - messageCreatedMs(a));
    before = msgs[msgs.length - 1]?.id;

    const expired = [];
    for (const msg of msgs) {
      scanned += 1;
      const created = messageCreatedMs(msg);
      if (!created || created >= cutoff) {
        continue;
      }
      if (isThreadStarterMessage(channel, msg)) {
        skippedStarters += 1;
        continue;
      }
      if (policy.skipPinned && msg.pinned) continue;
      if (messageHasProtectedAttachment(msg)) {
        skippedProtected += 1;
        continue;
      }
      expired.push(msg);
    }

    if (expired.length === 0) {
      const oldestOnPage = messageCreatedMs(msgs[msgs.length - 1]);
      if (oldestOnPage && oldestOnPage >= cutoff) {
        // Entire page is still within retention; keep going older.
      } else {
        hitLiveWindow = true;
      }
    }

    const remaining = Math.max(0, maxDelete - matched);
    const batchExpired = expired.slice(0, remaining);
    matched += batchExpired.length;
    for (const msg of batchExpired.slice(0, 5)) {
      if (sampleIds.length < 5) sampleIds.push(msg.id);
    }

    if (!dryRun && batchExpired.length) {
      const ids = batchExpired.map((m) => String(m.id));
      for (let i = 0; i < ids.length && deleted < maxDelete; i += BULK_SIZE) {
        const chunk = ids.slice(i, Math.min(i + BULK_SIZE, ids.length, maxDelete - deleted + i));
        if (!chunk.length) break;
        const res = await deleteChunk(channel, chunk, channel.id);
        deleted += res.deleted;
        if (res.errors.length) {
          deleteErrors.push(...res.errors);
        }
        await sleep(350);
      }
    }

    if (msgs.length < PAGE_SIZE) break;
    if (matched >= maxDelete) break;
    await sleep(200);
  }

  return {
    channelId: policy.channelId,
    label: policy.label,
    ok: deleteErrors.length === 0 || deleted > 0,
    error: deleteErrors.length ? `${deleteErrors.length} delete error(s): ${deleteErrors[0]}` : undefined,
    scanned,
    matched,
    deleted: dryRun ? 0 : deleted,
    wouldDelete: dryRun ? matched : undefined,
    skippedProtected,
    skippedStarters,
    dryRun,
    pages,
    retain: policy.retain,
    retainLabel: formatDuration(policy.retainMs),
    cutoff,
    hitLiveWindow,
    sampleIds,
    capped: matched >= maxDelete || pages >= maxPages,
  };
}

/**
 * Scan one channel (or all threads in a forum/media channel) and delete (or count)
 * messages older than the policy cutoff.
 */
export async function purgeChannel(client, policy, {dryRun = false} = {}) {
  const maxDelete = envInt('MAX_DELETE_PER_CHANNEL', 2000);
  const maxPages = envInt('MAX_PAGES_PER_CHANNEL', 50);

  const channel = await client.channels.fetch(policy.channelId).catch(() => null);
  if (!channel) {
    return {
      channelId: policy.channelId,
      label: policy.label,
      ok: false,
      error: 'channel not found',
      scanned: 0,
      matched: 0,
      deleted: 0,
      dryRun,
    };
  }

  if (isForumOrMedia(channel)) {
    const threads = await fetchForumThreads(client, channel);
    let scanned = 0;
    let matched = 0;
    let deleted = 0;
    let skippedProtected = 0;
    let skippedStarters = 0;
    let skippedPinnedThreads = 0;
    let pages = 0;
    const errors = [];
    const sampleIds = [];

    for (const thread of threads) {
      if (!thread?.messages?.fetch || !thread?.bulkDelete) continue;
      if (isPinnedForumThread(thread)) {
        skippedPinnedThreads += 1;
        continue;
      }
      const used = dryRun ? matched : deleted;
      const remaining = Math.max(0, maxDelete - used);
      if (remaining === 0) break;
      const res = await purgeMessageChannel(thread, policy, {
        dryRun,
        maxDelete: remaining,
        maxPages,
      });
      scanned += res.scanned;
      matched += res.matched;
      deleted += res.deleted;
      skippedProtected += res.skippedProtected || 0;
      skippedStarters += res.skippedStarters || 0;
      pages += res.pages || 0;
      if (res.sampleIds) {
        for (const id of res.sampleIds) {
          if (sampleIds.length < 5) sampleIds.push(id);
        }
      }
      if (!res.ok && res.error) errors.push(`${thread.name || thread.id}: ${res.error}`);
      await sleep(150);
    }

    return {
      channelId: policy.channelId,
      label: policy.label,
      ok: errors.length === 0,
      error: errors.length ? errors.slice(0, 2).join('; ') : undefined,
      scanned,
      matched,
      deleted: dryRun ? 0 : deleted,
      wouldDelete: dryRun ? matched : undefined,
      skippedProtected,
      skippedStarters,
      skippedPinnedThreads,
      dryRun,
      pages,
      threads: threads.length,
      retain: policy.retain,
      retainLabel: formatDuration(policy.retainMs),
      cutoff: Date.now() - policy.retainMs,
      sampleIds,
      capped: (dryRun ? matched : deleted) >= maxDelete,
    };
  }

  if (!channel.messages?.fetch || !channel.bulkDelete) {
    return {
      channelId: policy.channelId,
      label: policy.label,
      ok: false,
      error: 'channel is not text-based / cannot bulk-delete',
      scanned: 0,
      matched: 0,
      deleted: 0,
      dryRun,
    };
  }

  return purgeMessageChannel(channel, policy, {dryRun, maxDelete, maxPages});
}

export async function purgeAll(client, {dryRun = false, onlyChannelId = null} = {}) {
  const policies = listPolicies().filter((p) => p.enabled);
  const selected = onlyChannelId
    ? policies.filter((p) => String(p.channelId) === String(onlyChannelId))
    : policies;
  const results = [];
  for (const policy of selected) {
    const result = await purgeChannel(client, policy, {dryRun});
    results.push(result);
    console.log(
      'purge',
      policy.channelId,
      policy.label || '',
      dryRun ? 'dry' : 'live',
      `scanned=${result.scanned}`,
      `matched=${result.matched}`,
      `deleted=${result.deleted}`,
      `keptAttach=${result.skippedProtected || 0}`,
      result.error || 'ok',
    );
  }
  return results;
}

export function summarizeResults(results) {
  const ok = results.filter((r) => r.ok);
  const scanned = ok.reduce((n, r) => n + r.scanned, 0);
  const matched = ok.reduce((n, r) => n + r.matched, 0);
  const deleted = ok.reduce((n, r) => n + r.deleted, 0);
  const skippedProtected = ok.reduce((n, r) => n + (r.skippedProtected || 0), 0);
  const failed = results.filter((r) => !r.ok);
  return {
    scanned,
    matched,
    deleted,
    skippedProtected,
    failed: failed.length,
    channels: results.length,
  };
}
