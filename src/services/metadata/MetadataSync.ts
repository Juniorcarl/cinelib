import { MediaRepository } from '../../database/repositories/mediaRepository';
import { parseFilename } from '../recognition/RulesEngine';
import {
  fetchTitleMetadata,
  fetchSeasonEpisodes,
  TitleMetadata,
  EpisodeInfo,
} from './TMDBService';

let running: Promise<void> | null = null;

/**
 * Downloads posters + descriptions (per title) and episode names + descriptions
 * (per season). Safe to call from several places: only one run happens at a time.
 * Stops quietly if the phone is offline.
 */
export const syncMetadata = (): Promise<void> => {
  if (!running) {
    running = doSync()
      .catch((e) => console.warn('Metadata sync stopped', e))
      .finally(() => {
        running = null;
      });
  }
  return running;
};

const doSync = async (): Promise<void> => {
  // 1. Posters and descriptions
  const rows = await MediaRepository.getFilesNeedingMetadata();
  const titleCache = new Map<string, TitleMetadata | null>();

  for (const row of rows) {
    const parsed = parseFilename(row.filename);
    if (!parsed.title) {
      continue;
    }

    const key = `${row.category}|${parsed.title.toLowerCase()}|${parsed.year ?? ''}`;
    let meta = titleCache.get(key);

    if (meta === undefined) {
      meta = await fetchTitleMetadata(parsed.title, parsed.year); // throws when offline -> stops
      titleCache.set(key, meta);
    }

    if (meta) {
      await MediaRepository.updateMetadata(row.id, meta);
      // The filename said "Series" (or "Movie") but TMDB knows it is Japanese animation
      if (meta.isAnime && (row.category === 'Series' || row.category === 'Movie')) {
        await MediaRepository.setCategory(row.id, 'Anime');
      }
    } else {
      await MediaRepository.markNoMetadata(row.id);
    }
  }

  // 2. Episode names and descriptions
  const episodes = await MediaRepository.getEpisodesNeedingInfo();
  const seasonCache = new Map<string, Record<number, EpisodeInfo> | null>();

  for (const row of episodes) {
    const parsed = parseFilename(row.filename);
    const key = `${row.tmdb_id}|${parsed.seasonNumber}`;
    let season = seasonCache.get(key);

    if (season === undefined) {
      season = await fetchSeasonEpisodes(row.tmdb_id, parsed.seasonNumber);
      seasonCache.set(key, season);
    }

    const info = season ? season[parsed.episodeNumber] : undefined;
    // '' = looked it up, nothing there (so we don't ask again)
    await MediaRepository.updateEpisodeInfo(row.id, info?.name ?? '', info?.overview ?? '');
  }
};
