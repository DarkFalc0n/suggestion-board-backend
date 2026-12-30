# Boards Backend

A small Hono + TypeScript backend for anonymous suggestion boards with per-board admin controls. The server runs directly on Bun using `Bun.serve`, and boards and suggestions are stored in SQLite via Bun's built-in `bun:sqlite` driver.

## Requirements

- [Bun](https://bun.sh) **1.3.0 or newer**
- No separate Node.js installation is required. Bun executes the TypeScript source directly, and `bun:sqlite` is built into the runtime.

## Getting started

```bash
bun install
bun run dev
```

The server starts at [http://localhost:3000](http://localhost:3000). By default a `boards.db` SQLite file is created or opened in the current working directory, and pending migrations are applied automatically (see [Database and migrations](#database-and-migrations)). Set `DB_PATH` to store the database elsewhere.

For a production-style run:

```bash
NODE_ENV=production PORT=3000 bun run start
```

On PowerShell, set the environment variables first:

```powershell
$env:NODE_ENV = 'production'
$env:PORT = '3000'
bun run start
```

| Script | Purpose |
| --- | --- |
| `bun run dev` | Start with `bun --watch` and reload on source changes |
| `bun run start` | Run the server (`bun src/index.ts`) |
| `bun run typecheck` | Type-check with `tsc --noEmit` |

Bun runs the TypeScript source directly, so there is no build step. TypeScript is used for type checking through `bun run typecheck`. Dependencies are locked in `bun.lock`; use `bun install --frozen-lockfile` in CI or deployments.

### Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `NODE_ENV` | unset | When set to `production`, admin cookies include the `Secure` attribute. Serve over HTTPS and avoid this setting for plain-HTTP local development. |
| `DB_PATH` | `boards.db` | SQLite database file path. Relative paths resolve against the process working directory. |
| `FRONTEND_URL` | `https://boards.pratyay.dev` in production, `http://localhost:5173` otherwise | Frontend origin used for the `/` and admin-claim browser redirects. Must be an absolute `http://` or `https://` URL. |
| `CORS_ORIGINS` | `https://boards.pratyay.dev,http://localhost:5173` | Comma-separated list of frontend origins allowed to make credentialed requests to `/api/*`. Trailing slashes are ignored. |

Bun loads `.env` files automatically, so these variables can be placed in a local `.env` file. `DB_PATH` is resolved relative to the process working directory when it is not absolute; omit it to use `boards.db`.

### CORS

Cross-origin requests to `/api/*` are restricted to the exact origins in `CORS_ORIGINS`, which defaults to the hosted frontend (`https://boards.pratyay.dev`) and the local dev server (`http://localhost:5173`). For allowed origins, CORS responses echo the origin (`Access-Control-Allow-Origin: <origin>`) and send `Access-Control-Allow-Credentials: true` so the admin cookies work with the frontend's `credentials: 'include'` fetches. Wildcard origins are never used.

- Allowed methods: `GET`, `POST`, `PATCH`, `DELETE`, `OPTIONS`.
- Allowed request headers: `Content-Type`.
- Preflight cache time: `86400` seconds.
- Requests from origins not in the allowlist receive no `Access-Control-Allow-Origin` header, so browsers block them. Add another origin by setting `CORS_ORIGINS`, for example `CORS_ORIGINS=https://boards.pratyay.dev,http://localhost:5173,https://staging.pratyay.dev`.

`FRONTEND_URL` controls where the claim and root browser redirects land; it does not grant API access. If you change the frontend origin, update both `FRONTEND_URL` and `CORS_ORIGINS`.

## Database and migrations

The SQLite database is opened in `src/db.ts` with Bun's `bun:sqlite` driver and migrated eagerly by `runMigrations` when the module is imported, which happens at server startup. The file defaults to `boards.db` in the process working directory; set `DB_PATH` to use another location.

Migrations are ordered SQL blocks in the `migrations` array in `src/migrations.ts`. The schema version is stored in SQLite's `PRAGMA user_version`, not in an application table:

- Pending migrations run in order on startup; already-applied migrations are skipped.
- Each migration and its `PRAGMA user_version = N` update run inside one transaction, so a failed migration rolls back and the server fails to start.
- If the database schema version is newer than the newest migration available in the code, startup throws instead of running against an unknown schema.
- Each successfully applied migration logs `[db] Migrated database to version N`.

The initial (v1) migration creates the `boards` and `suggestions` tables, the foreign key from `suggestions.board_id` to `boards.id` with `ON DELETE CASCADE`, and the `idx_suggestions_board_id` index. Because the tables are created with `IF NOT EXISTS`, databases created before version tracking are adopted and stamped as version 1 on first startup.

Migration v2 adds the `edited` column (`INTEGER NOT NULL DEFAULT 0`) to `boards`. Existing and new boards start with `edited = 0`; it is set to `1` when an admin changes the board's title.

Migration v3 adds the required owner `name` column (`TEXT NOT NULL DEFAULT 'Anonymous'`). Existing boards are backfilled with `Anonymous`, while new boards must provide a name through the API. There are no down migrations; restore a backup or add a new compensating migration to roll back a schema change.

Each startup also configures connection pragmas: foreign keys are enabled, `journal_mode = WAL`, `synchronous = NORMAL`, and `busy_timeout = 5000` (5 seconds). WAL mode creates `boards.db-wal` and `boards.db-shm` sidecar files alongside the database. Include those files when backing up or copying an idle database, and make sure the database directory is writable. The Docker image runs from `/data` with a volume mounted there, so its default database is `/data/boards.db` with the sidecar files kept on the same volume; set `DB_PATH` to use a different path.

To add a schema change, append a new SQL string to the `migrations` array and deploy the code. Do not edit a migration that has already been released, because existing databases will never re-run it. There is no separate migration command: `bun run dev` and `bun run start` apply pending migrations on startup. You can inspect the current schema version with any SQLite client using `PRAGMA user_version;`.

## Project structure

```text
src/
├── index.ts                          # Entry point, root redirect, route mounting, Bun.serve start
├── db.ts                             # bun:sqlite connection and migration startup
├── migrations.ts                     # Ordered SQL migrations and connection pragmas
├── lib/
│   ├── auth.ts                       # Token hashing, timing-safe comparison, cookie helper
│   ├── cors.ts                       # Allowed origins and credentialed CORS middleware
│   └── frontend.ts                   # Frontend-origin config and browser redirect URLs
└── modules/
    └── boards/
        ├── boards.middleware.ts      # loadBoard and requireAdmin middleware
        ├── boards.routes.ts          # All /api/boards routes
        └── boards.service.ts         # bun:sqlite queries for boards and suggestions
```

The server uses `Bun.serve` instead of a Node HTTP adapter. The SQLite layer uses Bun's built-in driver, and relative imports are extensionless and resolved by Bun.

## Admin authentication

Creating a board generates a random 32-byte admin token (64 hex characters). The raw token is:

- sent to the creator as the `board_admin_<slug>` cookie,
- included in the returned `claimUrl`,
- never stored in the database. Only its SHA-256 hash is persisted.

`loadBoard` looks up the board and sets `isAdmin` by comparing the cookie with the stored hash using `crypto.timingSafeEqual`. `requireAdmin` then guards title updates and suggestion deletion. The token has 256 bits of entropy, so a fast hash without a salt is appropriate for storage.

Cookies are `HttpOnly`, `SameSite=Lax`, valid for one year, and scoped to `/`. They are `Secure` when `NODE_ENV=production`. Multiple boards can be administered from the same browser because each board has its own cookie. A `last_board` cookie lets `GET /` redirect back to the most recently created or claimed board.

The claim endpoint is a `GET` route that sets the admin cookie and redirects to `<FRONTEND_URL>/b/<slug>` (`https://boards.pratyay.dev/b/<slug>` in production and `http://localhost:5173/b/<slug>` in development by default). This works when the frontend and API are on different origins, because the admin cookie is set on the API origin and the browser is then sent back to the frontend. Treat a `claimUrl` as a bearer credential: anyone who has it can administer the board. It is returned only from board creation, so store it somewhere safe.

## API

Base path: `/api/boards`. Request and response bodies are JSON. Errors have the shape `{ "error": "..." }`.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/` | Public | Create a board from `title` and required `name`. Returns the board, its links, and sets admin cookies (201). |
| `GET` | `/:slug?page=1&limit=10` | Public | Get a board. `isAdmin` reflects the caller's cookie. Admins receive one page of suggestions plus `pagination` metadata; non-admins receive `suggestions: []` and zeroed pagination. |
| `POST` | `/:slug/suggestions` | Public | Add a suggestion (201). |
| `GET` | `/:slug/suggestions?page=1&limit=10` | Admin cookie | Get one page of suggestions, newest first, with `pagination` metadata. |
| `PATCH` | `/:slug` | Admin cookie | Rename the board; sets `edited` to `true` when the title changes. |
| `DELETE` | `/:slug/suggestions/:suggestionId` | Admin cookie | Delete a suggestion owned by the board. |
| `GET` | `/:slug/claim?token=<admin token>` | Claim token | Set the admin cookie and redirect (302) to `<FRONTEND_URL>/b/<slug>`. |

### Owner name

Creating a board requires a `name` (trimmed string, 1–50 characters) in addition to `title`. Board responses expose it as `name`; the frontend renders it above the title as `{name}'s board`.

Legacy boards created before v3 are backfilled with `Anonymous`, because the database never stored owner identity (only an admin-token hash). If you know the real owners of specific legacy boards, update those rows directly, for example:

```sql
UPDATE boards SET name = 'Alex' WHERE slug = 'Ab3dEf9h';
```

### Edited flag

Board responses include an `edited` boolean. It is `false` for a newly created board, becomes `true` the first time an admin changes the title through `PATCH /:slug`, and stays `true` on later renames. Saving the current title again does not set it. A successful rename returns the updated flag:

```json
{ "slug": "Ab3dEf9h", "title": "Updated Roadmap", "edited": true }
```

### Validation

- `title`: trimmed string, 1–100 characters.
- `name`: required owner name, trimmed string, 1–50 characters.
- `content`: trimmed string, 1–500 characters.
- `authorName`: optional string, trimmed and truncated to 50 characters; empty, missing, or non-string values become `Anonymous`.
- Malformed JSON, `null`, and non-string or missing `title`/`name`/`content` values produce a `400` validation error instead of a server error.

### Pagination

Admin suggestion responses from both `GET /:slug` and `GET /:slug/suggestions` are paginated:

- `page`: positive integer, default `1`.
- `limit`: positive integer between `1` and `100`, default `10`.
- Suggestions are ordered most recent first (`created_at DESC`, then insertion order for suggestions created within the same second), so page 1 contains the newest suggestions.
- Invalid `page` or `limit` values return `400`. A page past the last page returns `suggestions: []` with the requested `page`.

```json
{
  "suggestions": [
    {
      "id": "V1StGXR8_Z5jdHi6B-myT",
      "content": "Ship v1",
      "author_name": "Alex",
      "created_at": "2026-12-29 12:00:00"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 10,
    "total": 23,
    "totalPages": 3,
    "hasNextPage": true,
    "hasPreviousPage": false
  }
}
```

`GET /:slug/suggestions` is admin-only (403 without the board admin cookie) and returns only `suggestions` and `pagination`.

### Create board response

```json
{
  "slug": "Ab3dEf9h",
  "title": "Roadmap",
  "name": "Alex",
  "edited": false,
  "shareUrl": "/b/Ab3dEf9h",
  "claimUrl": "/api/boards/Ab3dEf9h/claim?token=<64-character token>"
}
```

### Quick example

```bash
# Create a board and save the admin cookies
curl -s -c cookies.txt -X POST http://localhost:3000/api/boards \
  -H 'Content-Type: application/json' \
  -d '{"title":"Roadmap","name":"Alex"}'

# Read the board (replace <slug> with the returned slug)
curl -s http://localhost:3000/api/boards/<slug>

# Add a suggestion
curl -s -X POST http://localhost:3000/api/boards/<slug>/suggestions \
  -H 'Content-Type: application/json' \
  -d '{"content":"Ship v1","authorName":"Alex"}'

# Admin: read the first page of suggestions (newest first)
curl -s -b cookies.txt "http://localhost:3000/api/boards/<slug>/suggestions?page=1&limit=10"

# Admin-only rename using the saved cookie
curl -s -b cookies.txt -X PATCH http://localhost:3000/api/boards/<slug> \
  -H 'Content-Type: application/json' \
  -d '{"title":"Updated Roadmap"}'
```

Suggestion lists are returned newest first; suggestions created within the same database timestamp second are ordered by insertion order. Existing suggestions are only returned to callers presenting the board's admin cookie; non-admin `GET /:slug` responses always contain an empty `suggestions` array. `POST /:slug/suggestions` still returns only the newly created suggestion.

### Root route

- `GET /` redirects (`302`) to `<FRONTEND_URL>/b/<last_board>` when both the `last_board` cookie and that board's admin cookie are present.
- Otherwise it returns:

```json
{ "message": "No active board found. POST /api/boards to create one." }
```

### Health check

`GET /health` verifies that the SQLite connection is usable and returns `200` with `{ "status": "ok" }`, or `503` with `{ "status": "error" }` if the database check fails. The Docker `HEALTHCHECK` uses this endpoint.

## Frontend note

This repository is the API backend only. `shareUrl` is a relative `/b/<slug>` frontend path. The root and claim redirects use `FRONTEND_URL` to send browsers to the frontend, which serves `/b/<slug>`. This backend does not serve that page itself. The frontend should call the API at its own origin (for example `https://sboardapi.pratyay.dev`) with credentials enabled, and that frontend origin must be listed in `CORS_ORIGINS`.

## Security notes and current limitations

- Run behind HTTPS when `NODE_ENV=production`, otherwise browsers will not store the `Secure` admin cookies.
- The claim URL contains the raw admin token and is sent as a query parameter; avoid logging URLs containing it and do not share it.
- There is no rate limiting, CSRF token layer, or account system. CORS is allowlisted to `CORS_ORIGINS` with credentials enabled, and `SameSite=Lax` cookies prevent most cross-site cookie-bearing requests, but add explicit protections before exposing the API to untrusted origins.
- Suggestion visibility is enforced server-side: only requests with the board's admin cookie receive existing suggestions. Do not treat client-side hiding as access control.
- Boards cannot be deleted and suggestions cannot be edited. Suggestions are paginated by the API (default 10 per page, newest first), and the frontend fetches one page at a time.
