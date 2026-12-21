import { db } from '../index';
import { MediaFile } from '../../types';

export const MediaRepository = {
  async insertFile(file: Omit<MediaFile, 'id' | 'createdAt' | 'updatedAt'>) {
    const query = `
      INSERT OR IGNORE INTO files (path, filename, size_bytes, duration_ms, category, title_id, poster_url, review_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `;
    return db.execute(query, [
      file.path,
      file.filename,
      file.sizeBytes,
      file.durationMs,
      file.category,
      file.titleId,
      file.posterUrl || null,
      file.reviewStatus,
    ]);
  },

  async getAllFiles() {
    const result = await db.execute("SELECT * FROM files WHERE review_status = 'confirmed'");
    return result.rows as unknown as MediaFile[];
  },

  async getNeedsReviewFiles() {
    const result = await db.execute(
      "SELECT * FROM files WHERE review_status = 'needs_review'",
    );
    return result.rows as unknown as MediaFile[];
  },

  async confirmFile(id: number, category: string, titleId: number | null) {
    return db.execute(
      "UPDATE files SET review_status = 'confirmed', category = ?, title_id = ?, updated_at = datetime('now') WHERE id = ?",
      [category, titleId, id],
    );
  },

  // "Not a movie": hide it for good (rescans will not bring it back)
  async ignoreFile(id: number) {
    return db.execute(
      "UPDATE files SET review_status = 'ignored', updated_at = datetime('now') WHERE id = ?",
      [id],
    );
  },

  async updatePoster(id: number, posterUrl: string) {
    return db.execute('UPDATE files SET poster_url = ? WHERE id = ?', [posterUrl, id]);
  },

  // ---- Favourites (one per title, not per episode) -------------------------
  async getFavouriteKeys(): Promise<string[]> {
    const result = await db.execute('SELECT key FROM favorites ORDER BY created_at DESC');
    return ((result.rows as unknown as any[]) || []).map((r) => r.key as string);
  },

  async setFavourite(key: string, on: boolean) {
    if (on) {
      return db.execute('INSERT OR IGNORE INTO favorites (key) VALUES (?)', [key]);
    }
    return db.execute('DELETE FROM favorites WHERE key = ?', [key]);
  },

  async setCategory(id: number, category: string) {
    return db.execute("UPDATE files SET category = ?, updated_at = datetime('now') WHERE id = ?", [category, id]);
  },

  async getFileById(id: number) {
    const result = await db.execute('SELECT * FROM files WHERE id = ?', [id]);
    return (result.rows?.[0] as any) || null;
  },

  // ---- Metadata (poster, description) ----------------------------------
  // poster_url NULL = never tried, '' = tried and nothing found
  async getFilesNeedingMetadata() {
    const result = await db.execute(
      `SELECT id, filename, category FROM files
       WHERE review_status = 'confirmed'
         AND (poster_url IS NULL OR (poster_url != '' AND tmdb_id IS NULL))`,
    );
    return result.rows as unknown as { id: number; filename: string; category: string }[];
  },

  async updateMetadata(
    id: number,
    meta: {
      posterUrl: string | null;
      overview: string;
      tmdbId: number;
      tmdbType: string;
      rating: number | null;
      genres?: string;
    },
  ) {
    return db.execute(
      'UPDATE files SET poster_url = ?, overview = ?, tmdb_id = ?, tmdb_type = ?, rating = ?, genres = ? WHERE id = ?',
      [meta.posterUrl || '', meta.overview || '', meta.tmdbId, meta.tmdbType, meta.rating, meta.genres ?? '', id],
    );
  },

  async markNoMetadata(id: number) {
    return db.execute("UPDATE files SET poster_url = '' WHERE id = ?", [id]);
  },

  // ---- Episode titles and descriptions -----------------------------------
  async getEpisodesNeedingInfo() {
    const result = await db.execute(
      `SELECT id, filename, tmdb_id FROM files
       WHERE review_status = 'confirmed'
         AND category IN ('Series', 'Anime')
         AND tmdb_type = 'tv'
         AND tmdb_id IS NOT NULL
         AND episode_title IS NULL`,
    );
    return result.rows as unknown as { id: number; filename: string; tmdb_id: number }[];
  },

  async updateEpisodeInfo(id: number, title: string, overview: string) {
    return db.execute('UPDATE files SET episode_title = ?, episode_overview = ? WHERE id = ?', [
      title,
      overview,
      id,
    ]);
  },

  // ---- Screenshots taken from the videos ---------------------------------
  async getFilesNeedingThumbnail() {
    const result = await db.execute(
      "SELECT id, path, duration_ms FROM files WHERE thumbnail_path IS NULL AND review_status = 'confirmed'",
    );
    return result.rows as unknown as { id: number; path: string; duration_ms: number }[];
  },

  async updateThumbnail(id: number, path: string) {
    return db.execute('UPDATE files SET thumbnail_path = ? WHERE id = ?', [path, id]);
  },

  // ---- Deleting ------------------------------------------------------------
  async deleteFileRecord(id: number) {
    await db.execute('DELETE FROM progress WHERE file_id = ?', [id]);
    return db.execute('DELETE FROM files WHERE id = ?', [id]);
  },

  async getAllProgress() {
    const result = await db.execute(
      'SELECT file_id, position_ms, duration_ms, updated_at FROM progress WHERE position_ms > 0',
    );
    return result.rows as unknown as any[];
  },

  // Videos that were started but not finished, most recent first
  async getContinueWatching() {
    const result = await db.execute(
      `SELECT f.*, p.position_ms AS position_ms, p.duration_ms AS progress_duration_ms
       FROM files f
       JOIN progress p ON p.file_id = f.id
       WHERE p.position_ms > 0
         AND f.review_status = 'confirmed'
         AND (p.duration_ms = 0 OR p.position_ms < p.duration_ms * 0.95)
       ORDER BY p.updated_at DESC
       LIMIT 10`,
    );
    return result.rows as unknown as any[];
  },

  async getProgress(fileId: number) {
    const result = await db.execute(
      'SELECT position_ms, duration_ms FROM progress WHERE file_id = ?',
      [fileId],
    );
    return (result.rows?.[0] as any) || null;
  },

  async saveProgress(fileId: number, positionMs: number, durationMs: number) {
    return db.execute(
      `INSERT INTO progress (file_id, position_ms, duration_ms, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(file_id) DO UPDATE SET
       position_ms = excluded.position_ms,
       duration_ms = excluded.duration_ms,
       updated_at = datetime('now')`,
      [fileId, positionMs, durationMs],
    );
  },

  // ---- Library housekeeping --------------------------------------------------
  async countFiles(): Promise<number> {
    const result = await db.execute('SELECT COUNT(*) AS n FROM files');
    return Number((result.rows?.[0] as any)?.n || 0);
  },

  async getAllPaths() {
    const result = await db.execute('SELECT id, path FROM files');
    return result.rows as unknown as { id: number; path: string }[];
  },

  async deleteFilesByIds(ids: number[]) {
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const marks = chunk.map(() => '?').join(',');
      await db.execute(`DELETE FROM progress WHERE file_id IN (${marks})`, chunk);
      await db.execute(`DELETE FROM watched WHERE file_id IN (${marks})`, chunk);
      await db.execute(`DELETE FROM subtitles WHERE file_id IN (${marks})`, chunk);
      await db.execute(`DELETE FROM files WHERE id IN (${marks})`, chunk);
    }
  },

  // ---- Watched marks ---------------------------------------------------------
  async getWatchedRows() {
    const result = await db.execute('SELECT file_id, watched_at FROM watched');
    return result.rows as unknown as { file_id: number; watched_at: string }[];
  },

  async setWatched(fileId: number, on: boolean) {
    if (on) {
      return db.execute("INSERT OR REPLACE INTO watched (file_id, watched_at) VALUES (?, datetime('now'))", [fileId]);
    }
    return db.execute('DELETE FROM watched WHERE file_id = ?', [fileId]);
  },

  // ---- Manual TMDB matches ---------------------------------------------------
  async getOverrides(): Promise<Record<string, { tmdbId: number; tmdbType: 'movie' | 'tv' }>> {
    const result = await db.execute('SELECT key, tmdb_id, tmdb_type FROM title_overrides');
    const map: Record<string, { tmdbId: number; tmdbType: 'movie' | 'tv' }> = {};
    ((result.rows as unknown as any[]) || []).forEach((r) => {
      map[r.key] = { tmdbId: r.tmdb_id, tmdbType: r.tmdb_type };
    });
    return map;
  },

  async setOverride(key: string, tmdbId: number, tmdbType: string) {
    return db.execute('INSERT OR REPLACE INTO title_overrides (key, tmdb_id, tmdb_type) VALUES (?, ?, ?)', [
      key,
      tmdbId,
      tmdbType,
    ]);
  },

  async resetEpisodeInfoForIds(ids: number[]) {
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const marks = chunk.map(() => '?').join(',');
      await db.execute(
        `UPDATE files SET episode_title = NULL, episode_overview = NULL WHERE id IN (${marks})`,
        chunk,
      );
    }
  },

  // ---- Subtitle files added by the user ---------------------------------------
  async getSubtitle(fileId: number) {
    const result = await db.execute('SELECT path, name, mime FROM subtitles WHERE file_id = ?', [fileId]);
    return (result.rows?.[0] as any) || null;
  },

  async setSubtitle(fileId: number, path: string, name: string, mime: string) {
    return db.execute('INSERT OR REPLACE INTO subtitles (file_id, path, name, mime) VALUES (?, ?, ?, ?)', [
      fileId,
      path,
      name,
      mime,
    ]);
  },

  async removeSubtitle(fileId: number) {
    return db.execute('DELETE FROM subtitles WHERE file_id = ?', [fileId]);
  },

  // ---- Genres for files that were matched before genres were stored -------------
  async getGenreBackfillTargets() {
    const result = await db.execute(
      `SELECT DISTINCT tmdb_id, tmdb_type FROM files
       WHERE tmdb_id IS NOT NULL AND tmdb_type IS NOT NULL AND genres IS NULL`,
    );
    return result.rows as unknown as { tmdb_id: number; tmdb_type: 'movie' | 'tv' }[];
  },

  async updateGenres(tmdbId: number, tmdbType: string, genres: string) {
    return db.execute('UPDATE files SET genres = ? WHERE tmdb_id = ? AND tmdb_type = ?', [genres, tmdbId, tmdbType]);
  },

  // ---- Backup ------------------------------------------------------------------
  async getProgressWithPaths() {
    const result = await db.execute(
      'SELECT f.path AS path, p.position_ms AS position_ms, p.duration_ms AS duration_ms FROM progress p JOIN files f ON f.id = p.file_id WHERE p.position_ms > 0',
    );
    return result.rows as unknown as { path: string; position_ms: number; duration_ms: number }[];
  },

  async getWatchedWithPaths() {
    const result = await db.execute('SELECT f.path AS path FROM watched w JOIN files f ON f.id = w.file_id');
    return result.rows as unknown as { path: string }[];
  },
};
