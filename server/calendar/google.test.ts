import { describe, expect, it } from 'vitest';
import { fromGoogleEvent, GoogleAuth, GoogleAuthError, GoogleReconnectError, GoogleSource, toGoogleEvent } from './google.ts';

const config = { clientId: 'cid', clientSecret: 'secret', redirectUri: 'http://127.0.0.1:3000/api/google/callback' };

type Call = { url: string; init?: RequestInit };

/** A tiny fake of Google's token + Calendar endpoints. */
function fakeGoogle(handler: (url: URL, init?: RequestInit) => { status?: number; body?: unknown }) {
  const calls: Call[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url: url.toString(), init });
    const { status = 200, body } = handler(url, init);
    return new Response(status === 204 ? null : JSON.stringify(body), { status });
  }) as typeof fetch;
  return { fetchFn, calls };
}

const tokenOk = { access_token: 'at-1', expires_in: 3600 };

describe('GoogleAuth', () => {
  it('builds an offline-consent auth URL and rejects unknown state', async () => {
    const auth = new GoogleAuth(config, fakeGoogle(() => ({ body: tokenOk })).fetchFn);
    const url = new URL(auth.authUrl());
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('scope')).toContain('auth/calendar');
    await expect(auth.exchange('code', 'not-the-state')).rejects.toBeInstanceOf(GoogleAuthError);
  });

  it('exchanges a code for a refresh token and reads the email from the id token', async () => {
    const idToken = `x.${Buffer.from(JSON.stringify({ email: 'alex@example.com' })).toString('base64url')}.y`;
    const { fetchFn } = fakeGoogle(() => ({ body: { ...tokenOk, refresh_token: 'rt', id_token: idToken } }));
    const auth = new GoogleAuth(config, fetchFn);
    const state = new URL(auth.authUrl()).searchParams.get('state')!;
    expect(await auth.exchange('code', state)).toEqual({ refreshToken: 'rt', account: 'alex@example.com' });
    // The state is single-use.
    await expect(auth.exchange('code', state)).rejects.toThrow(/expired/);
  });

  it('rejects a sign-in where the calendar permission was unticked', async () => {
    const { fetchFn } = fakeGoogle(() => ({ body: { ...tokenOk, refresh_token: 'rt', scope: 'openid https://www.googleapis.com/auth/userinfo.email' } }));
    const auth = new GoogleAuth(config, fetchFn);
    const state = new URL(auth.authUrl()).searchParams.get('state')!;
    await expect(auth.exchange('code', state)).rejects.toThrow(/tick the box/);
  });

  it('accepts a sign-in that granted calendar access', async () => {
    const { fetchFn } = fakeGoogle(() => ({ body: { ...tokenOk, refresh_token: 'rt', scope: 'openid https://www.googleapis.com/auth/calendar' } }));
    const auth = new GoogleAuth(config, fetchFn);
    const state = new URL(auth.authUrl()).searchParams.get('state')!;
    expect((await auth.exchange('code', state)).refreshToken).toBe('rt');
  });

  it('explains a revoked refresh token', async () => {
    const { fetchFn } = fakeGoogle(() => ({ status: 400, body: { error: 'invalid_grant' } }));
    await expect(new GoogleAuth(config, fetchFn).accessToken('rt')).rejects.toThrow(/reconnect/);
  });
});

describe('sign-ins with an end date', () => {
  it('records when a Testing-mode sign-in will end', async () => {
    const { fetchFn } = fakeGoogle(() => ({ body: { ...tokenOk, refresh_token: 'rt', refresh_token_expires_in: 604_799 } }));
    const auth = new GoogleAuth(config, fetchFn);
    const { expiresAt } = await auth.exchange('code', new URL(auth.authUrl()).searchParams.get('state')!);
    const days = (Date.parse(expiresAt!) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThan(7.1);
  });

  it('only calls for a reconnect when Google rejects the token, not during an outage', async () => {
    const rejected = new GoogleAuth(config, fakeGoogle(() => ({ status: 400, body: { error: 'invalid_grant' } })).fetchFn);
    await expect(rejected.accessToken('rt')).rejects.toBeInstanceOf(GoogleReconnectError);
    const outage = new GoogleAuth(config, (async () => new Response('<html>Bad gateway</html>', { status: 502 })) as typeof fetch);
    const err = await outage.accessToken('rt').catch((e) => e);
    expect(err).toBeInstanceOf(GoogleAuthError);
    expect(err).not.toBeInstanceOf(GoogleReconnectError);
  });
});

describe('GoogleSource', () => {
  it('pages through events, drops cancelled ones and keeps the person marker', async () => {
    const { fetchFn, calls } = fakeGoogle((url) => {
      if (url.hostname === 'oauth2.googleapis.com') return { body: tokenOk };
      if (!url.searchParams.get('pageToken'))
        return {
          body: {
            items: [
              { id: 'a', summary: 'Dinner', start: { dateTime: '2026-10-14T18:00:00-05:00' }, end: { dateTime: '2026-10-14T19:00:00-05:00' }, extendedProperties: { shared: { skylightPerson: 'alex' } } },
              { id: 'b', status: 'cancelled', start: { date: '2026-10-14' }, end: { date: '2026-10-15' } },
            ],
            nextPageToken: 'p2',
          },
        };
      return { body: { items: [{ id: 'c', start: { date: '2026-10-15' }, end: { date: '2026-10-16' } }] } };
    });
    const source = new GoogleSource(new GoogleAuth(config, fetchFn), 'rt', fetchFn);
    const events = await source.listEvents(['fam@group'], new Date('2026-10-14'), new Date('2026-10-20'));
    expect(events.map((e) => e.id)).toEqual(['a', 'c']);
    expect(events[0].personId).toBe('alex');
    expect(events[1]).toMatchObject({ allDay: true, title: '(No title)', start: '2026-10-15' });
    const eventCalls = calls.filter((c) => c.url.includes('/events'));
    expect(eventCalls).toHaveLength(2);
    expect(eventCalls[0].url).toContain('singleEvents=true');
    expect(eventCalls[0].url).toContain('fam%40group');
  });

  it('refreshes the access token once on a 401', async () => {
    let tokens = 0;
    let first = true;
    const { fetchFn } = fakeGoogle((url) => {
      if (url.hostname === 'oauth2.googleapis.com') return { body: { access_token: `at-${++tokens}`, expires_in: 3600 } };
      if (first) {
        first = false;
        return { status: 401, body: {} };
      }
      return { body: { items: [] } };
    });
    const source = new GoogleSource(new GoogleAuth(config, fetchFn), 'rt', fetchFn);
    await source.listCalendars();
    expect(tokens).toBe(2);
  });

  it('maps calendar access roles to writable', async () => {
    const { fetchFn } = fakeGoogle((url) =>
      url.hostname === 'oauth2.googleapis.com'
        ? { body: tokenOk }
        : {
            body: {
              items: [
                { id: 'me', summary: 'Alex', accessRole: 'owner', primary: true, backgroundColor: '#111111' },
                { id: 'hol', summary: 'Holidays', accessRole: 'reader' },
              ],
            },
          },
    );
    const cals = await new GoogleSource(new GoogleAuth(config, fetchFn), 'rt', fetchFn).listCalendars();
    expect(cals).toEqual([
      { id: 'me', name: 'Alex', color: '#111111', writable: true, primary: true },
      { id: 'hol', name: 'Holidays', color: '#007AFF', writable: false, primary: undefined },
    ]);
  });
});

describe('event conversion', () => {
  it('round-trips an all-day event with a person', () => {
    const g = toGoogleEvent({ title: 'Trip', allDay: true, start: '2026-10-20', end: '2026-10-23', personId: 'sam' });
    expect(g).toEqual({
      summary: 'Trip',
      start: { date: '2026-10-20' },
      end: { date: '2026-10-23' },
      extendedProperties: { shared: { skylightPerson: 'sam' } },
    });
    expect(fromGoogleEvent('cal', { id: 'x', ...g })).toMatchObject({ allDay: true, personId: 'sam', start: '2026-10-20' });
  });
});
