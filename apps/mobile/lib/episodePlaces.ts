import type { EpisodeProgress, Program } from '@ghostaff/shared';

// Where the person is in each episode, from the player to the lists that show it. The player keeps a place in the
// database as it plays; a list was read before that, and nothing reads it again while it stays on screen under the
// full player. So each place kept is also told here: the lists open take it at once, and one read before the
// database had it takes it too. After that the database's word stands, as it may have come from another device.

type Place = { progress: EpisodeProgress; /** When its save ended, on `clock`; null while it is on its way. */ settled: number | null };

let clock = 0;
const places = new Map<string, Place>();
const listeners = new Set<(episodeId: string, progress: EpisodeProgress) => void>();

/** `place` over what the list knew: heard stays heard, and a length or language known isn't lost, as in the database. */
function moved(programs: Program[], episodeId: string, place: EpisodeProgress): Program[] {
  return programs.map((p) =>
    p.episodes.some((e) => e.id === episodeId)
      ? {
          ...p,
          episodes: p.episodes.map((e) =>
            e.id === episodeId
              ? {
                  ...e,
                  progress: {
                    positionMs: place.positionMs,
                    heard: place.heard || !!e.progress?.heard,
                    lang: place.lang ?? e.progress?.lang ?? null,
                    durationMs: place.durationMs ?? e.progress?.durationMs ?? null,
                  },
                }
              : e,
          ),
        }
      : p,
  );
}

/** The player keeps `progress` with `save`: the lists open show it now. */
export async function keepPlace(episodeId: string, progress: EpisodeProgress, save: () => Promise<unknown>): Promise<void> {
  const place: Place = { progress, settled: null };
  places.set(episodeId, place);
  listeners.forEach((l) => l(episodeId, progress));
  try {
    await save();
  } finally {
    place.settled = ++clock;
  }
}

/** A read of the programmes starts: what it returns, with the places the database didn't have yet when it began. */
export function readingPlaces(): (programs: Program[]) => Program[] {
  const began = ++clock;
  return (programs) => {
    let out = programs;
    for (const [id, p] of places) if (p.settled === null || p.settled > began) out = moved(out, id, p.progress);
    return out;
  };
}

/** Follows the places as they are kept: `onMove` gets how to bring a list up to date. */
export function followPlaces(onMove: (bring: (programs: Program[]) => Program[]) => void): () => void {
  const l = (episodeId: string, progress: EpisodeProgress) => onMove((programs) => moved(programs, episodeId, progress));
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
