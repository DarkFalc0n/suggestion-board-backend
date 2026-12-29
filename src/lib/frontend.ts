export const PRODUCTION_FRONTEND_URL = 'https://boards.pratyay.dev';
export const DEVELOPMENT_FRONTEND_URL = 'http://localhost:5173';

function normalizeOrigin(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`FRONTEND_URL must be an absolute URL, received "${value}".`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`FRONTEND_URL must use http:// or https://, received "${value}".`);
  }
  return url.origin;
}

export function getFrontendOrigin(): string {
  const configured = Bun.env.FRONTEND_URL?.trim();
  if (configured) return normalizeOrigin(configured);
  return Bun.env.NODE_ENV === 'production'
    ? PRODUCTION_FRONTEND_URL
    : DEVELOPMENT_FRONTEND_URL;
}

export function getFrontendBoardUrl(slug: string): string {
  return `${getFrontendOrigin()}/b/${encodeURIComponent(slug)}`;
}
