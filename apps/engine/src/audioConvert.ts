// Another app's voice note as one every phone plays: Telegram's are Opus in OGG, which an iPhone doesn't
// (docs/plans/ongoing/chat-import.md). ffmpeg is in the engine's image (apps/engine/Dockerfile).

import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Refusal } from './connections';
import { log } from './log';

/** A one-hour note takes a few seconds. */
const CONVERT_TIMEOUT_MS = 60_000;

/**
 * OGG into mono AAC in MP4 at the app's own 32 kbit/s. The file is somebody's upload, so ffmpeg is told it is OGG
 * rather than left to guess, opens nothing but files, and gets none of the engine's environment.
 */
export async function oggToM4a(ogg: Uint8Array): Promise<Uint8Array> {
  const dir = await mkdtemp(join(tmpdir(), 'note-'));
  try {
    const from = join(dir, 'in.ogg');
    const to = join(dir, 'out.m4a');
    await writeFile(from, ogg);
    const code = await run(['-nostdin', '-v', 'quiet', '-protocol_whitelist', 'file', '-f', 'ogg', '-i', from,
      '-map', '0:a:0', '-map_metadata', '-1', '-ac', '1', '-ar', '32000', '-c:a', 'aac', '-b:a', '32k', '-movflags', '+faststart', to]);
    if (code !== 0) throw new Refusal(422, 'bad_audio', 'the audio could not be converted');
    return new Uint8Array(await readFile(to));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** ffmpeg's exit code; null when it was stopped for taking too long. */
function run(args: string[]): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: 'ignore', env: { PATH: process.env.PATH }, timeout: CONVERT_TIMEOUT_MS, killSignal: 'SIGKILL' });
    child.on('error', (e) => {
      log.error('engine.audio.convert.failed', { error: e });
      reject(new Refusal(503, 'conversion_off', 'ffmpeg could not be started'));
    });
    child.on('close', resolve);
  });
}
