import * as DocumentPicker from 'expo-document-picker';

// A Trello board's JSON export, chosen from the phone's or the computer's files (roadmap.md, «Traer de
// Trello»): its text, as it was downloaded, for the engine to read. Null when the person closed the picker.

export async function pickTrelloExport(): Promise<{ name: string; text: string; bytes: number } | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', 'application/octet-stream'], multiple: false, copyToCacheDirectory: true });
  const asset = res.canceled ? null : res.assets[0];
  if (!asset) return null;
  // The web hands the file itself; a phone, a copy in the app's cache to read.
  const text = asset.file ? await asset.file.text() : await (await fetch(asset.uri)).text();
  return { name: asset.name, text, bytes: asset.size ?? text.length };
}
