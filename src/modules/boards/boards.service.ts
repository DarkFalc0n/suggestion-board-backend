import { randomBytes } from 'node:crypto';
import { nanoid } from 'nanoid';
import { db } from '../../db';
import { hashToken } from '../../lib/auth';

export interface BoardRow {
  id: string;
  slug: string;
  title: string;
  admin_token_hash: string;
  created_at: string;
}

export interface SuggestionRow {
  id: string;
  content: string;
  author_name: string;
  created_at: string;
}

export function findBoardBySlug(slug: string) {
  return db.query('SELECT * FROM boards WHERE slug = ?').get(slug) as BoardRow | null;
}

export function createBoard(title: string) {
  const id = nanoid();
  const slug = nanoid(8);
  const rawAdminToken = randomBytes(32).toString('hex');
  const adminTokenHash = hashToken(rawAdminToken);

  db.query('INSERT INTO boards (id, slug, title, admin_token_hash) VALUES (?, ?, ?, ?)').run(
    id,
    slug,
    title,
    adminTokenHash
  );

  return { slug, title, rawAdminToken };
}

export function updateBoardTitle(boardId: string, title: string) {
  db.query('UPDATE boards SET title = ? WHERE id = ?').run(title, boardId);
}

export function getSuggestionsByBoardId(boardId: string) {
  return db
    .query(
      `SELECT id, content, author_name, created_at
       FROM suggestions
       WHERE board_id = ?
       ORDER BY created_at DESC, rowid DESC`
    )
    .all(boardId) as SuggestionRow[];
}

export function createSuggestion(boardId: string, content: string, authorName: string) {
  const id = nanoid();
  const finalAuthor = authorName || 'Anonymous';

  db.query(
    'INSERT INTO suggestions (id, board_id, content, author_name) VALUES (?, ?, ?, ?)'
  ).run(id, boardId, content, finalAuthor);

  return { id, content, author_name: finalAuthor };
}

export function deleteSuggestion(boardId: string, suggestionId: string) {
  const result = db
    .query('DELETE FROM suggestions WHERE id = ? AND board_id = ?')
    .run(suggestionId, boardId);
  return result.changes > 0;
}
