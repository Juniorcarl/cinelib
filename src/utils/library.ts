import { MediaFile } from '../types';
import { parseFilename } from '../services/recognition/RulesEngine';

/**
 * Turns a flat list of files into library cards.
 * All episodes of the same Series/Anime become ONE card (the earliest episode),
 * with episodeCount set. Movies and documentaries stay as they are.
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
        const card: MediaFile = { ...f, episodeCount: 1 };
        groups.set(key, card);
        result.push(card);
      } else {
        existing.episodeCount = (existing.episodeCount || 1) + 1;

        // Keep the earliest episode as the card's file
        const current = parseFilename(existing.filename);
        const isEarlier =
          p.seasonNumber < current.seasonNumber ||
          (p.seasonNumber === current.seasonNumber && p.episodeNumber < current.episodeNumber);
        if (isEarlier) {
          const count = existing.episodeCount;
          Object.assign(existing, f, { episodeCount: count });
        }
      }
    } else {
      result.push(f);
    }
  }

  return result;
};
