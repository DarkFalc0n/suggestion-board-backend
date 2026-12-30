import { randomBytes } from 'node:crypto';
import { nanoid } from 'nanoid';
import { db } from '../../db';
import { hashToken } from '../../lib/auth';

export interface BoardRow {
  id: string;
  slug: string;
  title: string;
  name: string;
  admin_token_hash: string;
  edited: number;
  created_at: string;
}

export interface SuggestionRow {
  id: string;
  content: string;
  author_name: string;
  created_at: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface PaginatedSuggestions {
  suggestions: SuggestionRow[];
  pagination: PaginationMeta;
}

export const DEFAULT_SUGGESTIONS_LIMIT = 10;
export const MAX_SUGGESTIONS_LIMIT = 100;

export function findBoardBySlug(slug: string) {
  return db.query('SELECT * FROM boards WHERE slug = ?').get(slug) as BoardRow | null;
}

export function createBoard(title: string, name: string) {
  const id = nanoid();
  const slug = nanoid(8);
  const rawAdminToken = randomBytes(32).toString('hex');
  const adminTokenHash = hashToken(rawAdminToken);

  db.query(
    'INSERT INTO boards (id, slug, title, name, admin_token_hash) VALUES (?, ?, ?, ?, ?)'
  ).run(id, slug, title, name, adminTokenHash);

  return { slug, title, name, rawAdminToken };
}

export function updateBoardTitle(boardId: string, title: string) {
  db.query(
    `UPDATE boards
     SET edited = CASE WHEN title <> ? THEN 1 ELSE edited END,
         title = ?
     WHERE id = ?`
  ).run(title, title, boardId);

  const row = db.query('SELECT edited FROM boards WHERE id = ?').get(boardId) as {
    edited: number;
  } | null;
  return row?.edited === 1;
}

function countSuggestionsByBoardId(boardId: string) {
  const row = db
    .query('SELECT COUNT(*) AS total FROM suggestions WHERE board_id = ?')
    .get(boardId) as { total: number };
  return row.total;
}

export function getPaginatedSuggestionsByBoardId(
  boardId: string,
  page: number,
  limit: number
): PaginatedSuggestions {
  const total = countSuggestionsByBoardId(boardId);
  const totalPages = Math.ceil(total / limit);
  const rawOffset = (page - 1) * limit;
  const offset = Number.isSafeInteger(rawOffset) ? rawOffset : Number.MAX_SAFE_INTEGER;

  // Newest first; rowid breaks ties for suggestions created within the same second.
  const suggestions = db
    .query(
      `SELECT id, content, author_name, created_at
       FROM suggestions
       WHERE board_id = ?
       ORDER BY created_at DESC, rowid DESC
       LIMIT ? OFFSET ?`
    )
    .all(boardId, limit, offset) as SuggestionRow[];

  return {
    suggestions,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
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
