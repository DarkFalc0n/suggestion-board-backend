import { Hono, type Context } from 'hono';
import { isValidAdminToken, setAdminCookie } from '../../lib/auth';
import { getFrontendBoardUrl } from '../../lib/frontend';
import { loadBoard, requireAdmin, type BoardEnv } from './boards.middleware';
import {
  createBoard,
  createSuggestion,
  DEFAULT_SUGGESTIONS_LIMIT,
  deleteSuggestion,
  getPaginatedSuggestionsByBoardId,
  MAX_SUGGESTIONS_LIMIT,
  updateBoardTitle,
} from './boards.service';

async function readJsonObject(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => null);
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return {};
  }
  return body as Record<string, unknown>;
}

type ParsedPagination =
  | { ok: true; page: number; limit: number }
  | { ok: false; error: string };

function parsePositiveInteger(value: string): number | null {
  if (!/^[1-9]\d*$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function parsePagination(c: Context): ParsedPagination {
  const pageParam = c.req.query('page');
  const limitParam = c.req.query('limit');

  const page = pageParam === undefined ? 1 : parsePositiveInteger(pageParam);
  if (page === null) {
    return { ok: false, error: 'page must be a positive integer' };
  }

  const limit =
    limitParam === undefined ? DEFAULT_SUGGESTIONS_LIMIT : parsePositiveInteger(limitParam);
  if (limit === null) {
    return { ok: false, error: 'limit must be a positive integer' };
  }
  if (limit > MAX_SUGGESTIONS_LIMIT) {
    return { ok: false, error: `limit must be at most ${MAX_SUGGESTIONS_LIMIT}` };
  }

  return { ok: true, page, limit };
}

export const boardsRoute = new Hono<BoardEnv>()
  // Create a new board
  .post('/', async (c) => {
    const body = await readJsonObject(c);
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';

    if (!title || title.length > 100) {
      return c.json({ error: 'Title is required (max 100 chars)' }, 400);
    }

    if (!name || name.length > 50) {
      return c.json({ error: 'Name is required (max 50 chars)' }, 400);
    }

    const { slug, rawAdminToken } = createBoard(title, name);
    setAdminCookie(c, slug, rawAdminToken);

    return c.json(
      {
        slug,
        title,
        name,
        edited: false,
        shareUrl: `/b/${slug}`,
        claimUrl: `/api/boards/${slug}/claim?token=${rawAdminToken}`,
      },
      201
    );
  })
  // Get a board. Existing suggestions are only exposed to board admins;
  // non-admin callers receive an empty list instead. Admins get one page of
  // suggestions at a time, newest first, with pagination metadata.
  .get('/:slug', loadBoard, (c) => {
    const board = c.get('board');
    const isAdmin = c.get('isAdmin');
    const parsed = parsePagination(c);
    if (!parsed.ok) {
      return c.json({ error: parsed.error }, 400);
    }

    const suggestionsPage = isAdmin
      ? getPaginatedSuggestionsByBoardId(board.id, parsed.page, parsed.limit)
      : {
          suggestions: [],
          pagination: {
            page: parsed.page,
            limit: parsed.limit,
            total: 0,
            totalPages: 0,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        };

    c.header('Cache-Control', 'no-store');

    return c.json({
      slug: board.slug,
      title: board.title,
      name: board.name,
      createdAt: board.created_at,
      isAdmin,
      edited: board.edited === 1,
      ...suggestionsPage,
    });
  })
  // Add a resolution suggestion
  .post('/:slug/suggestions', loadBoard, async (c) => {
    const board = c.get('board');
    const body = await readJsonObject(c);
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    const authorName =
      typeof body.authorName === 'string' ? body.authorName.trim().slice(0, 50) : '';

    if (!content || content.length > 500) {
      return c.json({ error: 'Suggestion must be between 1 and 500 chars' }, 400);
    }

    const suggestion = createSuggestion(board.id, content, authorName);
    return c.json(suggestion, 201);
  })
  // Admin-only: Get one page of suggestions, newest first
  .get('/:slug/suggestions', loadBoard, requireAdmin, (c) => {
    const board = c.get('board');
    const parsed = parsePagination(c);
    if (!parsed.ok) {
      return c.json({ error: parsed.error }, 400);
    }

    c.header('Cache-Control', 'no-store');
    return c.json(getPaginatedSuggestionsByBoardId(board.id, parsed.page, parsed.limit));
  })
  // Admin-only: Delete a suggestion
  .delete('/:slug/suggestions/:suggestionId', loadBoard, requireAdmin, (c) => {
    const board = c.get('board');
    const suggestionId = c.req.param('suggestionId');

    const deleted = deleteSuggestion(board.id, suggestionId);
    if (!deleted) {
      return c.json({ error: 'Suggestion not found' }, 404);
    }
    return c.json({ deleted: true });
  })
  // Admin-only: Update board title
  .patch('/:slug', loadBoard, requireAdmin, async (c) => {
    const board = c.get('board');
    const body = await readJsonObject(c);
    const title = typeof body.title === 'string' ? body.title.trim() : '';

    if (!title || title.length > 100) {
      return c.json({ error: 'Title is required (max 100 chars)' }, 400);
    }

    const edited = updateBoardTitle(board.id, title);
    return c.json({ slug: board.slug, title, edited });
  })
  // Claim admin access on a new device via recovery link
  .get('/:slug/claim', loadBoard, (c) => {
    const board = c.get('board');
    const token = c.req.query('token');

    if (!isValidAdminToken(token, board.admin_token_hash)) {
      return c.json({ error: 'Invalid claim token' }, 403);
    }

    setAdminCookie(c, board.slug, token);
    return c.redirect(getFrontendBoardUrl(board.slug));
  });
