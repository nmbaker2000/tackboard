// Test helpers: a fake fetch and a clock. Nothing here touches the network.
import type { FetchFn } from './http.ts';

export type Route = [test: (url: string, body: string) => boolean, answer: unknown | ((url: string, body: string) => unknown)];

/** A fetch that answers from `routes` (first match wins) and records every call. Unknown URLs throw. */
export function fakeFetch(routes: Route[]) {
  const calls: { url: string; body: string; headers: Record<string, string> }[] = [];
  const fn: FetchFn = async (url, init = {}) => {
    const body = typeof init.body === 'string' ? init.body : '';
    calls.push({ url, body, headers: (init.headers ?? {}) as Record<string, string> });
    const route = routes.find(([test]) => test(url, body));
    if (!route) throw new Error(`unexpected request: ${url}`);
    const answer = typeof route[1] === 'function' ? (route[1] as (u: string, b: string) => unknown)(url, body) : route[1];
    if (answer instanceof Response) return answer;
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { fetch: fn, calls };
}

/** Wednesday 2026-10-21 at `hour`:30 Central (CDT, UTC-5). */
export const wednesdayAt = (hour: number, day = 21) => new Date(Date.UTC(2026, 9, day, hour + 5, 30));
