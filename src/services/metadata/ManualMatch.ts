import { MediaRepository } from '../../database/repositories/mediaRepository';
import { SearchResult } from './TMDBService';
import { displayTitle } from '../../utils/media';

/**
 * The user picked the right title from the search list.
 * Applies it to every file of that title, remembers it for future episodes, and
 * clears the episode names so they are downloaded again for the right show.
 */
export const applyManualMatch = async (files: any[], result: SearchResult): Promise<void> => {
  if (files.length === 0) {
    return;
  }

  const key = displayTitle(files[0]).toLowerCase();
  await MediaRepository.setOverride(key, result.tmdbId, result.tmdbType);

  for (const f of files) {
    await MediaRepository.updateMetadata(f.id, result);
    if (result.isAnime && (f.category === 'Series' || f.category === 'Movie')) {
      await MediaRepository.setCategory(f.id, 'Anime');
    }
  }
  await MediaRepository.resetEpisodeInfoForIds(files.map((f) => f.id));
};
