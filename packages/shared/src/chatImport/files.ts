// The files of an export as the browser hands them over: a folder, or a .zip of it. A .zip is read from its index,
// one entry at a time, so a chat with gigabytes of photos opens without loading them.

import { readTelegramExport } from './telegram';
import { type ChatExport, ChatImportError } from './types';

/** An export's files by their path in it. */
export type ExportFiles = Map<string, () => Promise<Blob>>;

/** What `<input type="file" webkitdirectory>` gives. */
export function folderFiles(files: Iterable<File & { webkitRelativePath?: string }>): ExportFiles {
  return new Map([...files].map((f) => [f.webkitRelativePath || f.name, async () => f]));
}

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const NOT_32_BITS = 0xffffffff;

export async function zipFiles(zip: Blob): Promise<ExportFiles> {
  const bad = () => new ChatImportError('bad_zip');
  const view = async (from: number, to: number) => new DataView(await zip.slice(from, to).arrayBuffer());

  // The index's place is written at the very end, before a comment of up to 64 KB.
  const tailAt = Math.max(0, zip.size - 22 - 0xffff);
  const tail = await view(tailAt, zip.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== END) end--;
  if (end < 0) throw bad();
  const size = tail.getUint32(end + 12, true);
  const from = tail.getUint32(end + 16, true);
  if (from === NOT_32_BITS || from + size > zip.size) throw bad(); // over 4 GB: its folder still opens

  const files: ExportFiles = new Map();
  const index = await view(from, from + size);
  for (let at = 0; at + 46 <= index.byteLength; ) {
    if (index.getUint32(at, true) !== ENTRY) throw bad();
    const encrypted = (index.getUint16(at + 8, true) & 1) !== 0;
    const method = index.getUint16(at + 10, true);
    const packed = index.getUint32(at + 20, true);
    const nameLength = index.getUint16(at + 28, true);
    const header = index.getUint32(at + 42, true);
    const path = new TextDecoder().decode(new Uint8Array(index.buffer, at + 46, nameLength));
    at += 46 + nameLength + index.getUint16(at + 30, true) + index.getUint16(at + 32, true);
    if (path.endsWith('/') || path.startsWith('__MACOSX/')) continue;
    files.set(path, async () => {
      if (encrypted || (method !== 0 && method !== 8) || header === NOT_32_BITS) throw bad();
      // The entry's own header repeats the name, and its extra field can have another length than the index's.
      const local = await view(header + 26, header + 30);
      const start = header + 30 + local.getUint16(0, true) + local.getUint16(2, true);
      const data = zip.slice(start, start + packed);
      if (method === 0) return data;
      return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    });
  }
  return files;
}

/** A chat's export, read, and how to open the files it names. */
export interface OpenedExport {
  chat: ChatExport;
  file(path: string): Promise<Blob>;
}

/** Finds the export among the files chosen (its folder may be inside another) and reads it. */
export async function openChatExport(files: ExportFiles): Promise<OpenedExport> {
  const depth = (p: string) => p.split('/').length;
  const nearest = (name: string) => [...files.keys()].filter((p) => p === name || p.endsWith(`/${name}`)).sort((a, b) => depth(a) - depth(b))[0];
  const result = nearest('result.json');
  if (!result) throw new ChatImportError(nearest('messages.html') ? 'html_export' : 'no_export');
  const root = result.slice(0, -'result.json'.length);
  const text = await (await files.get(result)!()).text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ChatImportError('no_export');
  }
  return {
    chat: readTelegramExport(json, (path) => files.has(root + path)),
    file: (path) => {
      const open = files.get(root + path);
      if (!open) throw new ChatImportError('no_export');
      return open();
    },
  };
}
