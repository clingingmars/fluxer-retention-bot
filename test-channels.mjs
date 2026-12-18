import {ChannelType} from '@fluxerjs/core';
import {isPurgeableChannel} from './src/channels.js';

let failed = 0;

function check(label, got, expected) {
  if (got !== expected) {
    console.error(`fail ${label}\n  got ${got}\n  expected ${expected}`);
    failed += 1;
  } else {
    console.log(`ok ${label}`);
  }
}

const allowed = [
  ['GuildText', ChannelType.GuildText],
  ['GuildVoice', ChannelType.GuildVoice],
  ['GuildStageVoice', ChannelType.GuildStageVoice],
  ['GuildAnnouncement', ChannelType.GuildAnnouncement],
  ['PublicThread', ChannelType.PublicThread],
  ['PrivateThread', ChannelType.PrivateThread],
  ['AnnouncementThread', ChannelType.AnnouncementThread],
  ['GuildForum', ChannelType.GuildForum],
  ['GuildMedia', ChannelType.GuildMedia],
  ['numeric voice 2', 2],
  ['numeric stage 13', 13],
];

for (const [label, type] of allowed) {
  check(`allows ${label}`, isPurgeableChannel({type}), true);
}

const rejected = [
  ['DM', {type: ChannelType.DM}],
  ['GroupDM', {type: ChannelType.GroupDM}],
  ['GuildCategory', {type: ChannelType.GuildCategory}],
  ['GuildLink', {type: ChannelType.GuildLink}],
  ['null channel', null],
  ['missing type', {}],
];

for (const [label, ch] of rejected) {
  check(`rejects ${label}`, isPurgeableChannel(ch), false);
}

if (failed) {
  console.error(`${failed} failure(s)`);
  process.exit(1);
}
console.log('all ok');
