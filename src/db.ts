import { Database } from 'bun:sqlite';
import { runMigrations } from './migrations';

export const db = new Database(process.env.DB_PATH || 'boards.db');
runMigrations(db);
