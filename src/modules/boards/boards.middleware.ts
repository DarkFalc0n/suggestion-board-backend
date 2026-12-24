import { defineMiddleware } from 'hono/handler';
import { getCookie } from 'hono/cookie';
import { isValidAdminToken } from '../../lib/auth';
import { findBoardBySlug, type BoardRow } from './boards.service';

export type BoardEnv = {
  Variables: {
    board: BoardRow;
    isAdmin: boolean;
  };
};

export const loadBoard = defineMiddleware<BoardEnv>(async (c, next) => {
  const slug = c.req.param('slug');
  if (!slug) return c.json({ error: 'Board not found' }, 404);

  const board = findBoardBySlug(slug);
  if (!board) {
    return c.json({ error: 'Board not found' }, 404);
  }

  const token = getCookie(c, `board_admin_${slug}`);
  c.set('board', board);
  c.set('isAdmin', isValidAdminToken(token, board.admin_token_hash));
  await next();
});

export const requireAdmin = defineMiddleware<BoardEnv>(async (c, next) => {
  if (!c.get('isAdmin')) {
    return c.json({ error: 'Admin cookie required for this action' }, 403);
  }
  await next();
});
