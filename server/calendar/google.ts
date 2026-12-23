import { randomBytes } from 'node:crypto';
import type { CalendarInfo, NewEvent } from '../../shared/calendar.ts';
import type { CalendarSource, SourceEvent } from './source.ts';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/calendar/v3';
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar';
const SCOPES = ['openid', 'email', CALENDAR_SCOPE];

/** Our private marker on events, so "who is this for" survives round trips through Google. Saved on people's events, so it keeps the app's first name. */
const PERSON_KEY = 'skylightPerson';

type Fetch = typeof fetch;

export type GoogleClientConfig = { clientId: string; clientSecret: string; redirectUri: string };
/** `expiresAt` is only there when Google put an end date on the sign-in (ISO); normally it lasts until it's revoked. */
export type GoogleTokens = { refreshToken: string; account?: string; expiresAt?: string };

/** Without a limit, one stalled connection would hold up every screen waiting for events. */
const TIMEOUT_MS = 15_000;

export class GoogleAuthError extends Error {}

/** The saved sign-in is dead. Retrying can't fix it: someone has to connect again. */
export class GoogleReconnectError extends GoogleAuthError {}

/**
 * OAuth for a Google "Desktop app" client. Desktop clients accept any loopback redirect,
 * so nothing has to be registered — but the sign-in must happen in a browser on the server PC.
 */
export class GoogleAuth {
  private pendingStates = new Map<string, number>();
  private access: { token: string; expires: number } | null = null;

  constructor(
    private config: GoogleClientConfig,
    private fetchFn: Fetch = fetch,
    /** Called when a refresh says the sign-in has an end date. */
    private onExpiry: (expiresAt: string) => void = () => {},
  ) {}

  authUrl() {
    const state = randomBytes(16).toString('hex');
    this.pendingStates.set(state, Date.now() + 10 * 60_000);
    const params = new URLSearchParams({
      client_id: this.config.clientId,
      redirect_uri: this.config.redirectUri,
      response_type: 'code',
      scope: SCOPES.join(' '),
      access_type: 'offline',
      prompt: 'consent', // always return a refresh token
      state,
    });
    return `${AUTH_URL}?${params}`;
  }

  /** Exchange the callback code for a refresh token (and the account email for display). */
  async exchange(code: string, state: string): Promise<GoogleTokens> {
    const expires = this.pendingStates.get(state);
    this.pendingStates.delete(state);
    if (!expires || expires < Date.now()) throw new GoogleAuthError('Sign-in link expired; try again.');
    const body = await this.tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: this.config.redirectUri });
    if (!body.refresh_token) throw new GoogleAuthError('Google did not return a refresh token.');
    // Google's consent screen lets people untick individual permissions; without this one every sync fails.
    if (body.scope !== undefined && !new Set(body.scope.split(' ')).has(CALENDAR_SCOPE)) {
      throw new GoogleAuthError('Calendar access wasn’t granted. Connect again and tick the box to see and edit your calendars.');
    }
    this.access = { token: body.access_token, expires: Date.now() + (body.expires_in - 60) * 1000 };
    const expiresAt = refreshExpiry(body.refresh_token_expires_in);
    return { refreshToken: body.refresh_token, account: emailFromIdToken(body.id_token), ...(expiresAt ? { expiresAt } : {}) };
  }

  async accessToken(refreshToken: string) {
    if (this.access && this.access.expires > Date.now()) return this.access.token;
    const body = await this.tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken });
    this.access = { token: body.access_token, expires: Date.now() + (body.expires_in - 60) * 1000 };
    const expiresAt = refreshExpiry(body.refresh_token_expires_in);
    if (expiresAt) this.onExpiry(expiresAt);
    return this.access.token;
  }

  forget() {
    this.access = null;
  }

  private async tokenRequest(params: Record<string, string>) {
    const res = await this.fetchFn(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: this.config.clientId, client_secret: this.config.clientSecret, ...params }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // An outage can answer with an HTML page; that's a failed request, not a dead sign-in.
    const body = (await res.json().catch(() => ({}))) as {
      access_token: string;
      expires_in: number;
      refresh_token?: string;
      /** Seconds left. Only sent for a sign-in with an end date: an app in Testing mode, or time-limited access. */
      refresh_token_expires_in?: number;
      id_token?: string;
      scope?: string;
      error?: string;
      error_description?: string;
    };
    if (!res.ok) {
      // invalid_grant = the refresh token was revoked or expired; the user must reconnect.
      if (body.error === 'invalid_grant' && params.grant_type === 'refresh_token') {
        throw new GoogleReconnectError('Google access was revoked or expired; reconnect in Settings.');
      }
      throw new GoogleAuthError(`Google sign-in failed: ${body.error_description ?? body.error ?? res.status}`);
    }
    if (!body.access_token) throw new GoogleAuthError('Google sent an unexpected answer.');
    return body;
  }
}

function refreshExpiry(seconds?: number) {
  return seconds && seconds > 0 ? new Date(Date.now() + seconds * 1000).toISOString() : undefined;
}

function emailFromIdToken(idToken?: string) {
  if (!idToken) return undefined;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8'));
    return typeof payload.email === 'string' ? payload.email : undefined;
  } catch {
    return undefined;
  }
}

type GDateTime = { date?: string; dateTime?: string; timeZone?: string };
type GEvent = {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  start: GDateTime;
  end: GDateTime;
  extendedProperties?: { shared?: Record<string, string> };
};

export function fromGoogleEvent(calendarId: string, e: GEvent): SourceEvent {
  const allDay = Boolean(e.start.date);
  return {
    id: e.id,
    calendarId,
    title: e.summary?.trim() || '(No title)',
    allDay,
    start: allDay ? e.start.date! : e.start.dateTime!,
    end: allDay ? e.end.date! : e.end.dateTime!,
    location: e.location || undefined,
    notes: e.description || undefined,
    personId: e.extendedProperties?.shared?.[PERSON_KEY] || undefined,
  };
}

export function toGoogleEvent(e: NewEvent) {
  const when = (v: string) => (e.allDay ? { date: v } : { dateTime: v });
  return {
    summary: e.title,
    start: when(e.start),
    end: when(e.end),
    ...(e.location ? { location: e.location } : {}),
    ...(e.notes ? { description: e.notes } : {}),
    ...(e.personId ? { extendedProperties: { shared: { [PERSON_KEY]: e.personId } } } : {}),
  };
}

export class GoogleSource implements CalendarSource {
  readonly kind = 'google' as const;

  constructor(
    private auth: GoogleAuth,
    private refreshToken: string,
    private fetchFn: Fetch = fetch,
  ) {}

  async listCalendars(): Promise<CalendarInfo[]> {
    const items: Array<{
      id: string;
      summary: string;
      summaryOverride?: string;
      backgroundColor?: string;
      accessRole: string;
      primary?: boolean;
    }> = await this.paged(`${API}/users/me/calendarList`, {});
    return items.map((c) => ({
      id: c.id,
      name: c.summaryOverride ?? c.summary,
      color: c.backgroundColor ?? '#007AFF',
      writable: c.accessRole === 'owner' || c.accessRole === 'writer',
      primary: c.primary || undefined,
    }));
  }

  async listEvents(calendarIds: string[], start: Date, end: Date) {
    const lists = await Promise.all(
      calendarIds.map(async (id) => {
        const items: GEvent[] = await this.paged(`${API}/calendars/${encodeURIComponent(id)}/events`, {
          timeMin: start.toISOString(),
          timeMax: end.toISOString(),
          singleEvents: 'true',
          orderBy: 'startTime',
          maxResults: '2500',
        });
        return items.filter((e) => e.status !== 'cancelled').map((e) => fromGoogleEvent(id, e));
      }),
    );
    return lists.flat();
  }

  async createEvent(calendarId: string, event: NewEvent) {
    const created = (await this.request(`${API}/calendars/${encodeURIComponent(calendarId)}/events`, {
      method: 'POST',
      body: JSON.stringify(toGoogleEvent(event)),
    })) as GEvent;
    return fromGoogleEvent(calendarId, created);
  }

  async deleteEvent(calendarId: string, eventId: string) {
    await this.request(`${API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`, {
      method: 'DELETE',
    });
  }

  private async paged<T>(url: string, params: Record<string, string>): Promise<T[]> {
    const out: T[] = [];
    let pageToken: string | undefined;
    do {
      const qs = new URLSearchParams({ ...params, ...(pageToken ? { pageToken } : {}) });
      const body = (await this.request(`${url}?${qs}`)) as { items?: T[]; nextPageToken?: string };
      out.push(...(body.items ?? []));
      pageToken = body.nextPageToken;
    } while (pageToken);
    return out;
  }

  private async request(url: string, init: RequestInit = {}, retried = false): Promise<unknown> {
    const token = await this.auth.accessToken(this.refreshToken);
    const res = await this.fetchFn(url, {
      ...init,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 401 && !retried) {
      this.auth.forget();
      return this.request(url, init, true);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Google Calendar ${init.method ?? 'GET'} failed (${res.status}): ${text.slice(0, 200)}`);
    }
    return res.status === 204 ? null : res.json();
  }
}
