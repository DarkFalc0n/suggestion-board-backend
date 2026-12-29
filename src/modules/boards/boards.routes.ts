import { Hono, type Context } from 'hono';
import { isValidAdminToken, setAdminCookie } from '../../lib/auth';
import { loadBoard, requireAdmin, type BoardEnv } from './boards.middleware';
import {
  createBoard,
  createSuggestion,
  deleteSuggestion,
  getSuggestionsByBoardId,
  updateBoardTitle,
} from './boards.service';

async function readJsonObject(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => null);
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return {};
  }
  return body as Record<string, unknown>;
}

export const boardsRoute = new Hono<BoardEnv>()
  // Create a new board
  .post('/', async (c) => {
    const body = await readJsonObject(c);
    const title = typeof body.title === 'string' ? body.title.trim() : '';

    if (!title || title.length > 100) {
      return c.json({ error: 'Title is required (max 100 chars)' }, 400);
    }

    const { slug, rawAdminToken } = createBoard(title);
    setAdminCookie(c, slug, rawAdminToken);

    return c.json(
      {
        slug,
        title,
        shareUrl: `/b/${slug}`,
        claimUrl: `/api/boards/${slug}/claim?token=${rawAdminToken}`,
      },
      201
    );
  })
  // Get a board. Existing suggestions are only exposed to board admins;
  // non-admin callers receive an empty list instead.
  .get('/:slug', loadBoard, (c) => {
    const board = c.get('board');
    const isAdmin = c.get('isAdmin');
    const suggestions = isAdmin ? getSuggestionsByBoardId(board.id) : [];

    c.header('Cache-Control', 'no-store');

    return c.json({
      slug: board.slug,
      title: board.title,
      createdAt: board.created_at,
      isAdmin,
      suggestions,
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

    updateBoardTitle(board.id, title);
    return c.json({ slug: board.slug, title });
  })
  // Claim admin access on a new device via recovery link
  .get('/:slug/claim', loadBoard, (c) => {
    const board = c.get('board');
    const token = c.req.query('token');

    if (!isValidAdminToken(token, board.admin_token_hash)) {
      return c.json({ error: 'Invalid claim token' }, 403);
    }

    setAdminCookie(c, board.slug, token);
    return c.redirect(`/b/${board.slug}`);
  });
