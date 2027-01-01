// The channels' rows (supabase/migrations/20261201500000_channel_links.sql), with the service role.

import type { Db } from '@ghostaff/shared/services';
import type { ChannelSpace, ChannelStore } from './inbox';

export function supabaseChannelStore(admin: Db): ChannelStore {
  return {
    async firstSight(channel, messageId) {
      const { data, error } = await admin
        .from('channel_messages')
        .upsert({ channel, external_message_id: messageId }, { onConflict: 'channel,external_message_id', ignoreDuplicates: true })
        .select('external_message_id');
      if (error) throw error;
      return (data ?? []).length > 0;
    },

    async forget(channel, messageId) {
      const { error } = await admin.from('channel_messages').delete().eq('channel', channel).eq('external_message_id', messageId);
      if (error) throw error;
    },

    async link(code, channel, externalId) {
      const { data, error } = await admin.rpc('link_channel', { code, channel, external_id: externalId });
      if (error) throw error;
      return typeof data === 'string' ? data : null;
    },

    async linkOf(channel, externalId) {
      const { data, error } = await admin
        .from('channel_links')
        .select('user_id, space_id')
        .eq('channel', channel)
        .eq('external_id', externalId)
        .maybeSingle();
      if (error) throw error;
      return data ? { userId: data.user_id, spaceId: data.space_id } : null;
    },

    async spacesOf(userId) {
      const { data, error } = await admin
        .from('memberships')
        .select('organizations!inner(id, name, kind, created_by, agents(id, is_main))')
        .eq('user_id', userId);
      if (error) throw error;
      return (data ?? []).map(({ organizations: o }): ChannelSpace => ({
        orgId: o.id,
        name: o.name,
        personal: o.kind === 'personal' && o.created_by === userId,
        mainAgentId: o.agents.find((a) => a.is_main)?.id ?? null,
      }));
    },
  };
}
