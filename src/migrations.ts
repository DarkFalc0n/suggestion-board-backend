import type { Database } from 'bun:sqlite';

const migrations: string[] = [
  // v1: Initial schema
  `
  CREATE TABLE IF NOT EXISTS boards (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    admin_token_hash TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS suggestions (
    id TEXT PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    author_name TEXT DEFAULT 'Anonymous',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_suggestions_board_id ON suggestions(board_id);
  `,
  // v2: Track whether a board's title has been edited
  `
  ALTER TABLE boards ADD COLUMN edited INTEGER NOT NULL DEFAULT 0;
  `,
  // v3: Required board owner name; legacy rows fall back to Anonymous
  `
  ALTER TABLE boards ADD COLUMN name TEXT NOT NULL DEFAULT 'Anonymous';
  `,
];

export function runMigrations(db: Database): void {
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA busy_timeout = 5000;');

  const row = db.query<{ user_version: number }, []>('PRAGMA user_version').get();
  const currentVersion = row?.user_version ?? 0;

  if (currentVersion > migrations.length) {
    throw new Error(
      `Database schema version (${currentVersion}) is newer than available migrations (${migrations.length}).`
    );
  }

  for (let i = currentVersion; i < migrations.length; i++) {
    const nextVersion = i + 1;
    const applyMigration = db.transaction(() => {
      db.exec(migrations[i]);
      db.exec(`PRAGMA user_version = ${nextVersion}`);
    });

    applyMigration();
    console.log(`[db] Migrated database to version ${nextVersion}`);
  }
}