import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { db } from './db';
import { corsMiddleware } from './lib/cors';
import { getFrontendBoardUrl } from './lib/frontend';
import { boardsRoute } from './modules/boards/boards.routes';

const PORT = Number(Bun.env.PORT) || 3000;

const app = new Hono()
  .use('/api/*', corsMiddleware)
  .get('/', (c) => {
    const lastSlug = getCookie(c, 'last_board');
    if (lastSlug && getCookie(c, `board_admin_${lastSlug}`)) {
      return c.redirect(getFrontendBoardUrl(lastSlug));
    }
    return c.json({ message: 'No active board found. POST /api/boards to create one.' });
  })
  .get('/health', (c) => {
    try {
      db.query('SELECT 1').get();
      return c.json({ status: 'ok' });
    } catch {
      return c.json({ status: 'error' }, 503);
    }
  })
  .route('/api/boards', boardsRoute);

export type AppType = typeof app;

const server = Bun.serve({
  port: PORT,
  fetch: (request) => app.fetch(request),
});

console.log(`Hono server running on http://localhost:${server.port}`);
