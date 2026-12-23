// What every feature's routes need: an error the API can answer with, the `{ error }` handler,
// and the checks for ids, days and JSON bodies. See docs/features.md.
import type { Context, ErrorHandler } from 'hono';
import { YMD } from '../shared/dates.ts';

type ErrorStatus = 400 | 403 | 404 | 409 | 429 | 502;

/**
 * An error whose message is safe to show the family, with the HTTP status to send. Features extend
 * it (`ChoreError`, `MealError`, …) to narrow the statuses their store and routes use.
 */
export class HttpError<S extends ErrorStatus = ErrorStatus> extends Error {
  readonly status: S;
  constructor(message: string, status?: S) {
    super(message);
    this.status = status ?? (400 as S);
  }
}

/**
 * A routes file's `app.onError`: an `HttpError` goes out as `{ error }` with its status; anything
 * else is logged under `[tag]` and answered with `fallback` (500, or 502 when the feature fronts another service).
 */
export function errorHandler(tag: string, fallback: string, status: 500 | 502 = 500): ErrorHandler {
  return (err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status);
    console.error(`[${tag}]`, err);
    return c.json({ error: fallback }, status);
  };
}

/** A positive whole-number id from the URL, or a 404 with `message` ("Unknown chore."). */
export function idParam(raw: string, message: string) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(message, 404);
  return id;
}

/** A 'YYYY-MM-DD' day from the URL, query or body. `valid` defaults to the shape alone. */
export function dateParam(raw: unknown, name: string, valid: (s: string) => boolean = (s) => YMD.test(s)) {
  if (typeof raw !== 'string' || !raw || !valid(raw)) throw new HttpError(`${name} must be a date (YYYY-MM-DD).`);
  return raw;
}

/** The request's JSON body as an object; `{}` when it's missing, unreadable or null. */
export async function jsonObject(c: Context): Promise<Record<string, unknown>> {
  return ((await c.req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
}
