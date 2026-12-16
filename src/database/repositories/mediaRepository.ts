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

  async getFileById(id: number) {
    const result = await db.execute('SELECT * FROM files WHERE id = ?', [id]);
    return (result.rows?.[0] as any) || null;
  },

  // ---- Category correction (e.g. Series -> Anime when TMDB knows better) ---
  async setCategory(id: number, category: string) {
    return db.execute(
      "UPDATE files SET category = ?, updated_at = datetime('now') WHERE id = ?",
      [category, id],
    );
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
    },
  ) {
    return db.execute(
      'UPDATE files SET poster_url = ?, overview = ?, tmdb_id = ?, tmdb_type = ?, rating = ? WHERE id = ?',
      [meta.posterUrl || '', meta.overview || '', meta.tmdbId, meta.tmdbType, meta.rating, id],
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
};