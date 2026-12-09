import { MediaRepository } from '../../database/repositories/mediaRepository';
import { generateThumbnail } from '../native/DeviceControls';

let running = false;

/**
 * Takes a screenshot from every video that does not have one yet.
 * Runs one at a time in the background. onProgress is called now and then so
 * the screens can refresh and show the new pictures.
 */
export const generateMissingThumbnails = async (onProgress?: () => void): Promise<void> => {
  if (running) {
    return;
  }
  running = true;

  try {
    const rows = await MediaRepository.getFilesNeedingThumbnail();
    let done = 0;

    for (const row of rows) {
      const duration = Number(row.duration_ms) || 0;
      // Pick a frame ~15% into the video (skips black intros and title cards)
      const timeMs = duration > 0 ? Math.max(3000, Math.min(duration * 0.15, duration - 1000)) : 10000;

      try {
        const savedPath = await generateThumbnail(row.path, String(row.id), timeMs);
        await MediaRepository.updateThumbnail(row.id, savedPath);
      } catch (e) {
        // '' = tried and failed, so we don't retry the same file on every start
        await MediaRepository.updateThumbnail(row.id, '');
      }

      done++;
      if (done % 8 === 0) {
        onProgress?.();
      }
    }

    if (done > 0) {
      onProgress?.();
    }
  } catch (e) {
    console.warn('Thumbnail generation stopped', e);
  } finally {
    running = false;
  }
};
