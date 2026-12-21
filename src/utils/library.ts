import { MediaFile } from '../types';
import { parseFilename } from '../services/recognition/RulesEngine';
import { displayTitle, isShow, episodeTag } from './media';

/**
 * Turns a flat list of files into library cards.
 * All episodes of the same Series/Anime become ONE card (the earliest episode),
 * with episodeCount set. Movies and documentaries stay as they are.
 * `latestId` is the newest file in the group (used for "recently added").
 */
export const groupLibrary = (files: MediaFile[]): MediaFile[] => {
  const groups = new Map<string, MediaFile>();
  const result: MediaFile[] = [];

  for (const f of files) {
    if (f.category === 'Series' || f.category === 'Anime') {
      const p = parseFilename(f.filename);
      const key = `${f.category}|${p.title.toLowerCase()}`;
      const existing = groups.get(key);

      if (!existing) {
        const card: MediaFile = { ...f, episodeCount: 1, latestId: f.id };
        groups.set(key, card);
        result.push(card);
      } else {
        existing.episodeCount = (existing.episodeCount || 1) + 1;
        const latest = Math.max(existing.latestId || 0, f.id);

        // Keep the earliest episode as the card's file
        const current = parseFilename(existing.filename);
        const isEarlier =
          p.seasonNumber < current.seasonNumber ||
          (p.seasonNumber === current.seasonNumber && p.episodeNumber < current.episodeNumber);
        if (isEarlier) {
          const count = existing.episodeCount;
          Object.assign(existing, f, { episodeCount: count });
        }
        existing.latestId = latest;
      }
    } else {
      result.push({ ...f, latestId: f.id });
    }
  }

  return result;
};

// ---------------------------------------------------------------------------
// Watch status (for the grid filters)
// ---------------------------------------------------------------------------
export interface StatusInfo {
  total: number;
  watched: number;
  inProgress: boolean;
}

const groupKeyOf = (f: any): string =>
  isShow(f) ? `${f.category}|${displayTitle(f).toLowerCase()}` : `m:${f.id}`;

export const buildStatusMap = (
  all: MediaFile[],
  progressRows: any[],
  watchedRows: any[],
): Record<string, StatusInfo> => {
  const watched = new Set<number>(watchedRows.map((r) => r.file_id));
  const inProgress = new Set<number>(progressRows.filter((p) => p.position_ms > 0).map((p) => p.file_id));
  const map: Record<string, StatusInfo> = {};

  for (const f of all) {
    const key = groupKeyOf(f);
    if (!map[key]) {
      map[key] = { total: 0, watched: 0, inProgress: false };
    }
    map[key].total += 1;
    if (watched.has(f.id)) {
      map[key].watched += 1;
    }
    if (inProgress.has(f.id)) {
      map[key].inProgress = true;
    }
  }
  return map;
};

export const statusOf = (map: Record<string, StatusInfo>, item: any): StatusInfo =>
  map[groupKeyOf(item)] || { total: 1, watched: 0, inProgress: false };

// ---------------------------------------------------------------------------
// "Next up": the next unwatched episode of every show you have started
// ---------------------------------------------------------------------------
export const computeNextUp = (all: MediaFile[], watchedRows: any[], progressRows: any[]): MediaFile[] => {
  const watchedAt = new Map<number, string>(watchedRows.map((r) => [r.file_id, String(r.watched_at)]));
  const inProgress = new Set<number>(progressRows.filter((p) => p.position_ms > 0).map((p) => p.file_id));

  const shows = new Map<string, MediaFile[]>();
  for (const f of all) {
    if (!isShow(f)) {
      continue;
    }
    const key = groupKeyOf(f);
    if (!shows.has(key)) {
      shows.set(key, []);
    }
    shows.get(key)!.push(f);
  }

  const found: { item: MediaFile; at: string }[] = [];

  shows.forEach((episodes) => {
    episodes.sort((a, b) => {
      const pA = parseFilename(a.filename);
      const pB = parseFilename(b.filename);
      if (pA.seasonNumber !== pB.seasonNumber) {
        return pA.seasonNumber - pB.seasonNumber;
      }
      return pA.episodeNumber - pB.episodeNumber;
    });

    let lastWatched = -1;
    episodes.forEach((ep, i) => {
      if (watchedAt.has(ep.id)) {
        lastWatched = i;
      }
    });
    if (lastWatched < 0) {
      return;
    }

    const next = episodes[lastWatched + 1];
    // Episodes already started show up in "Continue Watching" instead
    if (!next || watchedAt.has(next.id) || inProgress.has(next.id)) {
      return;
    }
    found.push({
      item: { ...next, nextUpLabel: episodeTag(next.filename) },
      at: watchedAt.get(episodes[lastWatched].id) || '',
    });
  });

  return found.sort((a, b) => b.at.localeCompare(a.at)).map((x) => x.item);
};

// ---------------------------------------------------------------------------
// Genre rows for the Home screen
// ---------------------------------------------------------------------------
export const computeGenreRows = (items: MediaFile[], maxRows = 6): { genre: string; items: MediaFile[] }[] => {
  const map = new Map<string, MediaFile[]>();

  for (const item of items) {
    const genres = (item.genres || '').split('|').filter(Boolean);
    for (const g of genres) {
      if (!map.has(g)) {
        map.set(g, []);
      }
      map.get(g)!.push(item);
    }
  }

  return Array.from(map.entries())
    .map(([genre, list]) => ({ genre, items: list }))
    .filter((row) => row.items.length >= 2)
    .sort((a, b) => b.items.length - a.items.length)
    .slice(0, maxRows);
};
