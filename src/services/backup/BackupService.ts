import { MediaRepository } from '../../database/repositories/mediaRepository';
import { saveTextFile, pickTextFile } from '../native/DeviceControls';
import { APP_NAME } from '../../brand';

/** Saves favourites, watch progress, watched marks and manual matches to the Downloads folder. */
export const exportBackup = async (): Promise<string> => {
  const [favourites, overrides, progress, watched] = await Promise.all([
    MediaRepository.getFavouriteKeys(),
    MediaRepository.getOverrides(),
    MediaRepository.getProgressWithPaths(),
    MediaRepository.getWatchedWithPaths(),
  ]);

  const payload = {
    app: APP_NAME,
    version: 1,
    createdAt: new Date().toISOString(),
    favourites,
    overrides: Object.entries(overrides).map(([key, v]) => ({ key, tmdbId: v.tmdbId, tmdbType: v.tmdbType })),
    progress: progress.map((p) => ({ path: p.path, positionMs: p.position_ms, durationMs: p.duration_ms })),
    watched: watched.map((w) => ({ path: w.path })),
  };

  const fileName = `${APP_NAME.toLowerCase()}-backup-${new Date().toISOString().slice(0, 10)}.json`;
  return saveTextFile(fileName, JSON.stringify(payload, null, 2));
};

export interface RestoreResult {
  restored: number;
  skipped: number;
}

/** Lets the user pick a backup file and puts everything back. Returns null if cancelled. */
export const importBackup = async (): Promise<RestoreResult | null> => {
  const text = await pickTextFile();
  if (text === null || text === undefined) {
    return null;
  }

  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This file is not a valid backup.');
  }
  if (!data || !Array.isArray(data.favourites)) {
    throw new Error('This file is not a valid backup.');
  }

  const files = await MediaRepository.getAllPaths();
  const idByPath = new Map<string, number>(files.map((f) => [f.path, f.id]));

  let restored = 0;
  let skipped = 0;

  for (const key of data.favourites) {
    await MediaRepository.setFavourite(String(key), true);
    restored++;
  }
  for (const o of data.overrides || []) {
    await MediaRepository.setOverride(o.key, o.tmdbId, o.tmdbType);
    restored++;
  }
  for (const p of data.progress || []) {
    const id = idByPath.get(p.path);
    if (id === undefined) {
      skipped++;
      continue;
    }
    await MediaRepository.saveProgress(id, p.positionMs, p.durationMs);
    restored++;
  }
  for (const w of data.watched || []) {
    const id = idByPath.get(w.path);
    if (id === undefined) {
      skipped++;
      continue;
    }
    await MediaRepository.setWatched(id, true);
    restored++;
  }

  return { restored, skipped };
};
