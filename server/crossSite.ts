// Keeps other websites out of the API. There's no login, so without this any page open in a browser that can
// reach the app could quietly send it changes: a form or `fetch` aimed at http://127.0.0.1:3000.
import type { MiddlewareHandler } from 'hono';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

const originHost = (origin: string) => {
  try {
    return new URL(origin).host;
  } catch {
    return null; // "null", from a sandboxed frame or a file
  }
};

/**
 * Refuses a change (anything but GET and HEAD) that a browser says another site sent. Browsers set these headers
 * themselves and a page can't fake them. Things that aren't browsers (an Apple Shortcut, curl) send neither, and pass.
 */
export const blockCrossSite: MiddlewareHandler = async (c, next) => {
  if (!SAFE.has(c.req.method) && isCrossSite(c.req.raw.headers, new URL(c.req.url).host)) {
    return c.json({ error: 'This change came from another website, so it was refused.' }, 403);
  }
  await next();
};

function isCrossSite(headers: Headers, urlHost: string) {
  // Sent for https and localhost pages, and right whatever proxy is in front.
  const site = headers.get('sec-fetch-site');
  if (site) return site !== 'same-origin' && site !== 'none';
  // Plain http on a home network: compare the page's address with the one it called.
  const origin = headers.get('origin');
  if (!origin) return false;
  const host = originHost(origin);
  return !host || (host !== (headers.get('host') ?? urlHost) && host !== headers.get('x-forwarded-host'));
}
