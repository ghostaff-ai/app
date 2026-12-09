import { fileUrl } from '@ghostaff/shared/services';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';

// A file sent in the chat, opened: in the browser on the web, in the phone's own viewer on a phone.
// Through a short-lived link the bucket's policy gives only to who may read its chat, or to every
// member once the organisation's memory links it (direccion-files-everything.md).

export async function openFile(path: string, name: string): Promise<void> {
  const url = await fileUrl(supabase, path, name);
  if (Platform.OS === 'web') window.open(url, '_blank', 'noopener');
  else await WebBrowser.openBrowserAsync(url);
}
