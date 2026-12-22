// How long an audio is, read from its own bytes: what an agent posts says its minutes before anyone plays it
// (escuchar.md, decision 2). No decoder: an MP3's frames each say how long they last, and an M4A says its length
// in its header.

const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const RATES = [44_100, 48_000, 32_000];

/** The layer III frame that starts at `at`: its size in bytes and its seconds; null when none does. */
function mp3Frame(b: Uint8Array, at: number): { size: number; seconds: number } | null {
  if (at + 4 > b.length || b[at] !== 0xff || (b[at + 1]! & 0xe0) !== 0xe0) return null;
  const version = (b[at + 1]! >> 3) & 3; // 3 is MPEG 1, 2 is MPEG 2, 0 is MPEG 2.5
  const layer = (b[at + 1]! >> 1) & 3; // 1 is layer III
  const bitrate = (version === 3 ? BITRATES_V1 : BITRATES_V2)[b[at + 2]! >> 4];
  const base = RATES[(b[at + 2]! >> 2) & 3];
  if (version === 1 || layer !== 1 || !bitrate || !base) return null;
  const rate = version === 3 ? base : version === 2 ? base / 2 : base / 4;
  const samples = version === 3 ? 1152 : 576;
  return { size: Math.floor((samples / 8) * ((bitrate * 1000) / rate)) + ((b[at + 2]! >> 1) & 1), seconds: samples / rate };
}

function mp3Seconds(b: Uint8Array): number {
  let at = 0;
  // An ID3v2 tag first: its size in four bytes of seven bits.
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33 && b.length > 10) at = 10 + ((b[6]! << 21) | (b[7]! << 14) | (b[8]! << 7) | b[9]!);
  let seconds = 0;
  while (at + 4 <= b.length) {
    const frame = mp3Frame(b, at);
    if (frame) {
      seconds += frame.seconds;
      at += frame.size;
    } else at += 1; // a tag between or after the frames
  }
  return seconds;
}

function mp4Seconds(b: Uint8Array): number {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  /** Where the box named `name` holds its contents, among those from `from` to `to`. */
  const box = (name: string, from: number, to: number): { from: number; to: number } | null => {
    let at = from;
    while (at + 8 <= to) {
      const short = view.getUint32(at);
      const head = short === 1 ? 16 : 8;
      if (at + head > to) return null;
      const size = short === 1 ? Number(view.getBigUint64(at + 8)) : short === 0 ? to - at : short;
      if (size < head) return null;
      if (String.fromCharCode(...b.subarray(at + 4, at + 8)) === name) return { from: at + head, to: Math.min(to, at + size) };
      at += size;
    }
    return null;
  };
  const moov = box('moov', 0, b.length);
  const mvhd = moov && box('mvhd', moov.from, moov.to);
  if (!mvhd) return 0;
  const long = b[mvhd.from] === 1; // version 1 keeps its times in 64 bits
  if (mvhd.to - mvhd.from < (long ? 32 : 20)) return 0;
  const scale = view.getUint32(mvhd.from + (long ? 20 : 12));
  const length = long ? Number(view.getBigUint64(mvhd.from + 24)) : view.getUint32(mvhd.from + 16);
  return scale > 0 ? length / scale : 0;
}

/** An audio's length in milliseconds; null when its bytes don't say. */
export function audioLengthMs(bytes: Uint8Array, mediaType: string): number | null {
  const seconds = mediaType === 'audio/mpeg' ? mp3Seconds(bytes) : mediaType === 'audio/mp4' ? mp4Seconds(bytes) : 0;
  return seconds > 0 ? Math.round(seconds * 1000) : null;
}
