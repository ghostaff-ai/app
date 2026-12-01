import { type ChannelLink, listMyChannelLinks, offeredChannels, removeChannelLink, startChannelLink, whatsappLinkUrl } from '@ghostaff/shared/services';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { useEngine } from './useConnections';
import { supabase } from '../supabase';

/**
 * Your own WhatsApp linked to Ghostaff's number (whatsapp-instagram-channels.md): null until read or
 * when the engine has no number, so the row isn't offered. Read again when the app comes back, as it
 * does from WhatsApp after the linking message is sent.
 */
export function useWhatsapp() {
  const engine = useEngine();
  const [number, setNumber] = useState<string | null>(null);
  const [link, setLink] = useState<ChannelLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!engine) return;
    try {
      const [offered, links] = await Promise.all([offeredChannels(engine), listMyChannelLinks(supabase)]);
      setNumber(offered.whatsapp?.number ?? null);
      setLink(links.find((l) => l.channel === 'whatsapp') ?? null);
    } catch {
      // The row is a nicety on Perfil: without the engine or the list, it isn't offered.
      setNumber(null);
    }
  }, [engine]);

  useEffect(() => {
    void load();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load();
    });
    return () => sub.remove();
  }, [load]);

  /** A fresh code, and WhatsApp opened on Ghostaff's number with the linking message written. */
  const connect = useCallback(async () => {
    if (!number || busy) return;
    setError(null);
    setBusy(true);
    try {
      await Linking.openURL(whatsappLinkUrl(number, await startChannelLink(supabase, 'whatsapp')));
    } catch {
      setError('No se ha podido abrir WhatsApp. Inténtalo otra vez.');
    } finally {
      setBusy(false);
    }
  }, [number, busy]);

  const disconnect = useCallback(async () => {
    setError(null);
    try {
      await removeChannelLink(supabase, 'whatsapp');
      setLink(null);
    } catch {
      setError('No se ha podido desconectar. Inténtalo otra vez.');
    }
  }, []);

  return { number, link, busy, error, connect, disconnect, reload: load };
}
