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

  // Files we have never tried to find a poster for ('' means "tried, nothing found")
  async getFilesWithoutPoster() {
    const result = await db.execute(
      "SELECT id, filename FROM files WHERE poster_url IS NULL AND review_status = 'confirmed'",
    );
    return result.rows as unknown as { id: number; filename: string }[];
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