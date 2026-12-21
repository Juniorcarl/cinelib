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
export interface ScanResult {
  scanned: number;
  added: number;
  removed: number;
}

export const scanDeviceForVideos = async (): Promise<ScanResult> => {
  if (!MediaScanner?.scanVideos) {
    throw new Error(
      'Native MediaScanner module not found. It must exist in android/app/src/main/java and be registered in MainApplication.',
    );
  }

  try {
    const videos: NativeVideo[] = await MediaScanner.scanVideos();
    let added = 0;
    const scannedPaths = new Set<string>();

    for (const video of videos) {
      const parsed = parseFilename(video.filename, video.folder);

      // Real junk (WhatsApp, camera, screen recordings) has no title: skip it
      if (parsed.category === 'Unknown' && !parsed.title) {
        continue;
      }

      // Not sure what it is (e.g. a personal phone video): it stays hidden from
      // the library and waits in Settings > Needs Review
      const unsure = parsed.category === 'Unknown';

      scannedPaths.add(video.path);

      const result: any = await MediaRepository.insertFile({
        path: video.path,
        filename: video.filename,
        sizeBytes: video.sizeBytes,
        durationMs: video.durationMs,
        category: parsed.category,
        titleId: null,
        posterUrl: null,
        reviewStatus: unsure ? 'needs_review' : 'confirmed',
      });
      if (result && result.rowsAffected > 0) {
        added++;
      }
    }

    // Forget videos that were deleted from the phone. Safety rules: never when the scan
    // found nothing, and never when it would remove most of the library (for example a
    // memory card that was taken out for a moment).
    let removed = 0;
    if (scannedPaths.size > 0) {
      const known = await MediaRepository.getAllPaths();
      const missing = known.filter((k) => !scannedPaths.has(k.path)).map((k) => k.id);
      const tooMany = known.length > 10 && missing.length > known.length * 0.5;
      if (missing.length > 0 && !tooMany) {
        await MediaRepository.deleteFilesByIds(missing);
        removed = missing.length;
      }
    }

    return { scanned: videos.length, added, removed };
  } catch (error) {
    console.error('Failed to scan videos:', error);
    throw error;
  }
};
