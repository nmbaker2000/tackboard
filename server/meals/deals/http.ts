// The one way the deal fetchers talk to the network, keeping to a few rules: no login, no keys,
// an honest User-Agent, and a hard stop on 401/403/429 or a bot-check page. Nothing here retries.

export const USER_AGENT = 'Tackboard/1.0 (family dashboard; personal use)';

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * `blocked`: 401/403/429 or a challenge page. Stop, and don't touch that site again until the next scheduled run.
 * `shape`: the response isn't what the adapter expects (the site changed). `http`/`network`: anything else.
 */
export type DealErrorKind = 'blocked' | 'shape' | 'http' | 'network';

export class DealFetchError extends Error {
  constructor(
    readonly kind: DealErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'DealFetchError';
  }
}

const CHALLENGE = /cf-chl|challenge-platform|cf_chl_opt|just a moment\.\.\.|attention required|captcha|verify you are human/i;

/** True for a Cloudflare (or similar) bot-check page. */
export function isChallengePage(body: string) {
  return CHALLENGE.test(body.slice(0, 20_000));
}

async function request(fetchFn: FetchFn, url: string, init: RequestInit = {}): Promise<string> {
  const host = new URL(url).host;
  let res: Response;
  try {
    res = await fetchFn(url, {
      ...init,
      headers: { 'user-agent': USER_AGENT, accept: 'application/json, text/html;q=0.8', ...(init.headers as Record<string, string> | undefined) },
      redirect: 'follow',
      signal: init.signal ?? AbortSignal.timeout(30_000),
    });
  } catch (err) {
    throw new DealFetchError('network', `${host}: ${(err as Error).message}`);
  }
  if (res.status === 401 || res.status === 403 || res.status === 429) {
    throw new DealFetchError('blocked', `${host} answered ${res.status}; stopped until the next scheduled run`);
  }
  const body = await res.text().catch(() => '');
  if (res.headers.get('cf-mitigated') === 'challenge' || isChallengePage(body)) {
    throw new DealFetchError('blocked', `${host} showed a bot-check page; stopped until the next scheduled run`);
  }
  if (!res.ok) throw new DealFetchError('http', `${host} answered ${res.status}`);
  return body;
}

/** GET or POST JSON. A non-JSON answer is a shape error. */
export async function fetchJson(fetchFn: FetchFn, url: string, init: RequestInit = {}): Promise<unknown> {
  const body = await request(fetchFn, url, init);
  try {
    return JSON.parse(body);
  } catch {
    throw new DealFetchError('shape', `${new URL(url).host} didn't return JSON`);
  }
}

/** GET a page's HTML for a store with no JSON to read. */
export function fetchText(fetchFn: FetchFn, url: string): Promise<string> {
  return request(fetchFn, url, { headers: { accept: 'text/html' } });
}

// Small readers for validating JSON shapes.
export type Json = Record<string, unknown>;
export const isObject = (v: unknown): v is Json => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
export const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined);
export const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined);

/** "$4", "$1.67". */
export const money = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

/** A valid ISO instant, or undefined. */
export function isoDate(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = Date.parse(v);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
}
