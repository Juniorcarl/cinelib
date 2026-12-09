import { NativeModules } from 'react-native';
import { MediaRepository } from '../../database/repositories/mediaRepository';
import { parseFilename } from '../recognition/RulesEngine';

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
