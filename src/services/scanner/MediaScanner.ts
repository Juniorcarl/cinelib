import { NativeModules } from 'react-native';
import { MediaRepository } from '../../database/repositories/mediaRepository';
import { parseFilename } from '../recognition/RulesEngine';
import { fetchMoviePoster } from '../metadata/TMDBService';

interface NativeVideo {
  id: number;
  filename: string;
  sizeBytes: number;
  durationMs: number;
  path: string;
  folder: string;
}

const { MediaScanner } = NativeModules;

/**
 * Reads all videos from the phone (via the native module), recognises them
 * and saves them in the database. Returns how many videos were processed.
 */
export const scanDeviceForVideos = async (): Promise<number> => {
  if (!MediaScanner?.scanVideos) {
    throw new Error(
      'Native MediaScanner module not found. It must exist in android/app/src/main/java and be registered in MainApplication.',
    );
  }

  try {
    const videos: NativeVideo[] = await MediaScanner.scanVideos();
    let savedCount = 0;

    for (const video of videos) {
      const parsed = parseFilename(video.filename, video.folder);

      // Real junk (WhatsApp, camera, screen recordings) has no title: skip it
      if (parsed.category === 'Unknown' && !parsed.title) {
        continue;
      }

      // Not sure what it is (e.g. a personal phone video): it stays hidden from
      // the library and waits in Settings > Needs Review
      const unsure = parsed.category === 'Unknown';

      await MediaRepository.insertFile({
        path: video.path,
        filename: video.filename,
        sizeBytes: video.sizeBytes,
        durationMs: video.durationMs,
        category: parsed.category,
        titleId: null,
        posterUrl: null,
        reviewStatus: unsure ? 'needs_review' : 'confirmed',
      });
      savedCount++;
    }

    return savedCount;
  } catch (error) {
    console.error('Failed to scan videos:', error);
    throw error;
  }
};

/**
 * Downloads posters for every file that does not have one yet.
 * Episodes of the same show share one lookup. Stops quietly if offline.
 */
export const fetchMissingPosters = async (): Promise<void> => {
  const rows = await MediaRepository.getFilesWithoutPoster();
  const cache = new Map<string, string | null>();

  for (const row of rows) {
    const parsed = parseFilename(row.filename);
    if (!parsed.title) {
      continue;
    }

    const key = `${parsed.title.toLowerCase()}|${parsed.year ?? ''}`;
    let url = cache.get(key);

    if (url === undefined) {
      try {
        url = await fetchMoviePoster(parsed.title, parsed.year);
      } catch (e) {
        console.warn('Poster fetch stopped (offline?)', e);
        return;
      }
      cache.set(key, url);
    }

    // '' means "looked it up, nothing found" so we don't ask again every scan
    await MediaRepository.updatePoster(row.id, url ?? '');
  }
};