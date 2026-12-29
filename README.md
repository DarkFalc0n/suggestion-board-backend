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

The server starts at [http://localhost:3000](http://localhost:3000). A `boards.db` SQLite file is created in the current working directory on first start.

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

Bun loads `.env` files automatically, so these variables can be placed in a local `.env` file. The database path is fixed at `boards.db` relative to the process working directory.

## Project structure

```text
src/
├── index.ts                          # Entry point, root redirect, route mounting, Bun.serve start
├── db.ts                             # bun:sqlite connection and schema initialization
├── lib/
│   └── auth.ts                       # Token hashing, timing-safe comparison, cookie helper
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

The claim endpoint is a `GET` route that sets the admin cookie and redirects to `/b/<slug>`. Treat a `claimUrl` as a bearer credential: anyone who has it can administer the board. It is returned only from board creation, so store it somewhere safe.

## API

Base path: `/api/boards`. Request and response bodies are JSON. Errors have the shape `{ "error": "..." }`.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/` | Public | Create a board. Returns the board, its links, and sets admin cookies (201). |
| `GET` | `/:slug` | Public | Get a board. `isAdmin` reflects the caller's cookie; `suggestions` is populated only for admins and is `[]` for everyone else. |
| `POST` | `/:slug/suggestions` | Public | Add a suggestion (201). |
| `PATCH` | `/:slug` | Admin cookie | Rename the board. |
| `DELETE` | `/:slug/suggestions/:suggestionId` | Admin cookie | Delete a suggestion owned by the board. |
| `GET` | `/:slug/claim?token=<admin token>` | Claim token | Set the admin cookie and redirect (302) to `/b/<slug>`. |

### Validation

- `title`: trimmed string, 1–100 characters.
- `content`: trimmed string, 1–500 characters.
- `authorName`: optional string, trimmed and truncated to 50 characters; empty, missing, or non-string values become `Anonymous`.
- Malformed JSON, `null`, and non-string or missing `title`/`content` values produce a `400` validation error instead of a server error.

### Create board response

```json
{
  "slug": "Ab3dEf9h",
  "title": "Roadmap",
  "shareUrl": "/b/Ab3dEf9h",
  "claimUrl": "/api/boards/Ab3dEf9h/claim?token=<64-character token>"
}
```

### Quick example

```bash
# Create a board and save the admin cookies
curl -s -c cookies.txt -X POST http://localhost:3000/api/boards \
  -H 'Content-Type: application/json' \
  -d '{"title":"Roadmap"}'

# Read the board (replace <slug> with the returned slug)
curl -s http://localhost:3000/api/boards/<slug>

# Add a suggestion
curl -s -X POST http://localhost:3000/api/boards/<slug>/suggestions \
  -H 'Content-Type: application/json' \
  -d '{"content":"Ship v1","authorName":"Alex"}'

# Admin-only rename using the saved cookie
curl -s -b cookies.txt -X PATCH http://localhost:3000/api/boards/<slug> \
  -H 'Content-Type: application/json' \
  -d '{"title":"Updated Roadmap"}'
```

Suggestion lists are returned newest first; suggestions created within the same database timestamp second are ordered by insertion order. Existing suggestions are only returned to callers presenting the board's admin cookie; non-admin `GET /:slug` responses always contain an empty `suggestions` array. `POST /:slug/suggestions` still returns only the newly created suggestion.

### Root route

- `GET /` redirects (`302`) to `/b/<last_board>` when both the `last_board` cookie and that board's admin cookie are present.
- Otherwise it returns:

```json
{ "message": "No active board found. POST /api/boards to create one." }
```

### Health check

`GET /health` verifies that the SQLite connection is usable and returns `200` with `{ "status": "ok" }`, or `503` with `{ "status": "error" }` if the database check fails. The Docker `HEALTHCHECK` uses this endpoint.

## Frontend note

This repository is the API backend only. `shareUrl`, the root redirect, and the claim redirect all point to `/b/<slug>`, which is intended to be served by a separate frontend. This backend does not serve that page, so following those links returns `404` until a frontend is added. The API itself is fully functional.

## Security notes and current limitations

- Run behind HTTPS when `NODE_ENV=production`, otherwise browsers will not store the `Secure` admin cookies.
- The claim URL contains the raw admin token and is sent as a query parameter; avoid logging URLs containing it and do not share it.
- There is no rate limiting, CSRF token layer, CORS configuration, or account system. `SameSite=Lax` cookies prevent most cross-site cookie-bearing requests, but add explicit protections before exposing the API to untrusted origins.
- Suggestion visibility is enforced server-side: only requests with the board's admin cookie receive existing suggestions. Do not treat client-side hiding as access control.
- Boards cannot be deleted, suggestions cannot be edited, and the API returns all suggestions in a single response; the frontend paginates them client-side.
