import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { oggToM4a } from '../src/audioConvert';

// With the real ffmpeg, as the engine's image has it: a note made here in Telegram's format (Opus in OGG).

let dir: string;
let ogg: Uint8Array;
const ffmpeg = (...args: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'convert-test-'));
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:a', 'libopus', '-ac', '1', join(dir, 'note.ogg'));
  ogg = new Uint8Array(readFileSync(join(dir, 'note.ogg')));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('oggToM4a', () => {
  it('turns Telegram’s Opus into mono AAC in MP4, as long as it was', async () => {
    const m4a = await oggToM4a(ogg);
    writeFileSync(join(dir, 'out.m4a'), m4a);
    const probe = JSON.parse(
      execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,channels:format=duration,format_name', '-of', 'json', join(dir, 'out.m4a')]).toString(),
    ) as { streams: Array<{ codec_name: string; channels: number }>; format: { duration: string; format_name: string } };
    expect(probe.streams).toEqual([{ codec_name: 'aac', channels: 1 }]);
    expect(probe.format.format_name).toContain('m4a');
    expect(Number(probe.format.duration)).toBeCloseTo(2, 0);
    // Its index before its audio, so it plays as it downloads.
    const at = (box: string) => Buffer.from(m4a).indexOf(box);
    expect(at('moov')).toBeLessThan(at('mdat'));
  });

  it('refuses what is no OGG, whatever ffmpeg could make of it', async () => {
    ffmpeg('-i', join(dir, 'note.ogg'), join(dir, 'note.wav'));
    await expect(oggToM4a(new Uint8Array(readFileSync(join(dir, 'note.wav'))))).rejects.toMatchObject({ code: 'bad_audio', status: 422 });
    await expect(oggToM4a(new TextEncoder().encode('OggS, pero no'))).rejects.toMatchObject({ code: 'bad_audio' });
  });
});
