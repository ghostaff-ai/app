import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { audioLengthMs } from '../src/audioLength';

/** An MPEG 1 layer III frame at 128 kbit/s and 44.1 kHz: 417 bytes, 1152 samples. */
const frame = () => {
  const f = new Uint8Array(417);
  f.set([0xff, 0xfb, 0x90, 0x00]);
  return f;
};
const join = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts));
const box = (name: string, ...contents: Uint8Array[]) => {
  const inside = join(...contents);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(inside.length + 8);
  head.write(name, 4, 'latin1');
  return join(head, inside);
};
const mvhd = (scale: number, length: number) => {
  const b = Buffer.alloc(100);
  b.writeUInt32BE(scale, 12);
  b.writeUInt32BE(length, 16);
  return box('mvhd', b);
};
const mvhd64 = (scale: number, length: number) => {
  const b = Buffer.alloc(112);
  b[0] = 1;
  b.writeUInt32BE(scale, 20);
  b.writeBigUInt64BE(BigInt(length), 24);
  return box('mvhd', b);
};

describe('how long an audio is, from its bytes (audioLength.ts)', () => {
  it('reads a real mp3: ten minutes of silence', () => {
    const bytes = new Uint8Array(readFileSync(new URL('../../../.maestro/fixtures/silence.mp3', import.meta.url)));
    expect(Math.abs(audioLengthMs(bytes, 'audio/mpeg')! - 600_000)).toBeLessThan(200);
  });

  it('counts an mp3’s frames, past a tag before, between and after them', () => {
    const tag = new Uint8Array(10 + 200);
    tag.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 1, 72]); // 1 × 128 + 72 bytes
    tag.set([0xff, 0xfb, 0x90, 0x00], 50); // a cover's bytes that look like a frame
    const hundred = Array.from({ length: 100 }, frame);
    const expected = Math.round((100 * 1152 * 1000) / 44_100);
    expect(audioLengthMs(join(tag, ...hundred.slice(0, 50), new Uint8Array(30), ...hundred.slice(50), new Uint8Array(128)), 'audio/mpeg')).toBe(expected);
  });

  it('reads an m4a’s header, wherever it is and in either size', () => {
    const ftyp = box('ftyp', new Uint8Array(8));
    expect(audioLengthMs(join(ftyp, box('mdat', new Uint8Array(500)), box('moov', mvhd(1000, 61_500))), 'audio/mp4')).toBe(61_500);
    expect(audioLengthMs(join(ftyp, box('moov', box('udta'), mvhd64(48_000, 48_000 * 90))), 'audio/mp4')).toBe(90_000);
  });

  it('says it doesn’t know rather than guess', () => {
    expect(audioLengthMs(new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 1, 2, 3]), 'audio/mpeg')).toBeNull();
    expect(audioLengthMs(new Uint8Array(), 'audio/mpeg')).toBeNull();
    expect(audioLengthMs(box('ftyp', new Uint8Array(8)), 'audio/mp4')).toBeNull();
    expect(audioLengthMs(box('moov', box('mvhd', new Uint8Array(4))), 'audio/mp4')).toBeNull();
    expect(audioLengthMs(box('moov', mvhd(0, 10)), 'audio/mp4')).toBeNull();
    expect(audioLengthMs(frame(), 'application/pdf')).toBeNull();
  });
});
