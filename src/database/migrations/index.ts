export const migrations = [
  {
    version: 1,
    name: 'initial',
    sql: `
      DROP TABLE IF EXISTS files;
      DROP TABLE IF EXISTS progress;
      
      CREATE TABLE files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        path TEXT UNIQUE,
        filename TEXT,
        size_bytes INTEGER,
        duration_ms INTEGER,
        category TEXT,
        title_id INTEGER,
        poster_url TEXT, 
        review_status TEXT DEFAULT 'confirmed',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE progress (
        file_id INTEGER PRIMARY KEY,
        position_ms INTEGER DEFAULT 0,
        duration_ms INTEGER DEFAULT 0,
        updated_at TEXT DEFAULT (datetime('now'))
      );
    `
  },
  {
    version: 2,
    name: 'descriptions_and_thumbnails',
    sql: `
      ALTER TABLE files ADD COLUMN overview TEXT;
      ALTER TABLE files ADD COLUMN tmdb_id INTEGER;
      ALTER TABLE files ADD COLUMN tmdb_type TEXT;
      ALTER TABLE files ADD COLUMN rating REAL;
      ALTER TABLE files ADD COLUMN thumbnail_path TEXT;
      ALTER TABLE files ADD COLUMN episode_title TEXT;
      ALTER TABLE files ADD COLUMN episode_overview TEXT;
    `
  },
  {
    version: 3,
    name: 'favourites',
    sql: `
      CREATE TABLE IF NOT EXISTS favorites (
        key TEXT PRIMARY KEY,
        created_at TEXT DEFAULT (datetime('now'))
      );

      UPDATE files SET poster_url = NULL, tmdb_id = NULL, tmdb_type = NULL, episode_title = NULL, episode_overview = NULL WHERE category IN ('Series', 'Movie');
    `
  },
  {
    version: 4,
    name: 'watched_overrides_subtitles_genres',
    sql: `
      CREATE TABLE IF NOT EXISTS watched (
        file_id INTEGER PRIMARY KEY,
        watched_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS title_overrides (
        key TEXT PRIMARY KEY,
        tmdb_id INTEGER,
        tmdb_type TEXT
      );

      CREATE TABLE IF NOT EXISTS subtitles (
        file_id INTEGER PRIMARY KEY,
        path TEXT,
        name TEXT,
        mime TEXT
      );

      ALTER TABLE files ADD COLUMN genres TEXT;
    `
  }
];
