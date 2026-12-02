import { type Channel, type ChannelLink, instagramLinkUrl, linkMessage, listMyChannelLinks, offeredChannels, removeChannelLink, startChannelLink, whatsappLinkUrl } from '@ghostaff/shared/services';
import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { useEngine } from './useConnections';
import { supabase } from '../supabase';

const NAMES: Record<Channel, string> = { whatsapp: 'WhatsApp', instagram: 'Instagram' };

/**
 * Your own WhatsApp or Instagram linked to Ghostaff's number or account (whatsapp-instagram-channels.md).
 * `address` is Ghostaff's number or username: null until read or when the engine doesn't have that
 * channel on, so the row isn't offered. Read again when the app comes back, as it does from WhatsApp or
 * Instagram after the linking message is sent.
 */
export function useChannel(channel: Channel) {
  const engine = useEngine();
  const [address, setAddress] = useState<string | null>(null);
  const [link, setLink] = useState<ChannelLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The linking message copied for Instagram, whose DM links take no text: the person pastes it. */
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!engine) return;
    try {
      const [offered, links] = await Promise.all([offeredChannels(engine), listMyChannelLinks(supabase)]);
      setAddress(channel === 'whatsapp' ? (offered.whatsapp?.number ?? null) : (offered.instagram?.username ?? null));
      const mine = links.find((l) => l.channel === channel) ?? null;
      setLink(mine);
      if (mine) setCopied(null);
    } catch {
      // The row is a nicety on Perfil: without the engine or the list, it isn't offered.
      setAddress(null);
    }
  }, [engine, channel]);

  useEffect(() => {
    void load();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load();
    });
    return () => sub.remove();
  }, [load]);

  /**
   * A fresh code, and the channel opened on Ghostaff: WhatsApp with the linking message written,
   * Instagram on a DM with the message copied to paste.
   */
  const connect = useCallback(async () => {
    if (!address || busy) return;
    setError(null);
    setBusy(true);
    try {
      const code = await startChannelLink(supabase, channel);
      if (channel === 'whatsapp') {
        await Linking.openURL(whatsappLinkUrl(address, code));
      } else {
        await Clipboard.setStringAsync(linkMessage(code));
        setCopied(linkMessage(code));
        await Linking.openURL(instagramLinkUrl(address));
      }
    } catch {
      setError(`No se ha podido abrir ${NAMES[channel]}. Inténtalo otra vez.`);
    } finally {
      setBusy(false);
    }
  }, [address, busy, channel]);

  const disconnect = useCallback(async () => {
    setError(null);
    try {
      await removeChannelLink(supabase, channel);
      setLink(null);
    } catch {
      setError('No se ha podido desconectar. Inténtalo otra vez.');
    }
  }, [channel]);

  return { address, link, busy, error, copied, connect, disconnect, reload: load };
}
