import {ChannelType} from '@fluxerjs/core';

/**
 * Channels whose messages this bot can scan and delete.
 * On Fluxer, GuildVoice and GuildStageVoice are text-capable (in-channel chat).
 */
export function isPurgeableChannel(ch) {
  const t = Number(ch?.type);
  return (
    t === ChannelType.GuildText ||
    t === ChannelType.GuildVoice ||
    t === ChannelType.GuildStageVoice ||
    t === ChannelType.GuildAnnouncement ||
    t === ChannelType.PublicThread ||
    t === ChannelType.PrivateThread ||
    t === ChannelType.AnnouncementThread ||
    t === ChannelType.GuildForum ||
    t === ChannelType.GuildMedia ||
    t === 0 ||
    t === 2 ||
    t === 5 ||
    t === 10 ||
    t === 11 ||
    t === 12 ||
    t === 13 ||
    t === 15 ||
    t === 16
  );
}
