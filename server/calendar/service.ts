import type {
  CalendarInfo,
  CalendarListEntry,
  CalendarPref,
  CalendarStatus,
  CalEvent,
  EventsResponse,
  NewEvent,
} from '../../shared/calendar.ts';
import type { Db } from '../db/index.ts';
import { HttpError } from '../http.ts';
import { getPeople } from '../people.ts';
import { deleteSetting, getSetting, setSetting } from '../settings.ts';
import { DemoSource } from './demo.ts';
import { GoogleAuth, GoogleReconnectError, GoogleSource, type GoogleClientConfig, type GoogleTokens } from './google.ts';
import type { CalendarSource, SourceEvent } from './source.ts';

const CACHE_MS = 60_000;
const CALENDAR_LIST_MS = 5 * 60_000;
const TOKENS_KEY = 'google.tokens';

type CacheEntry = { at: number; events: SourceEvent[] };

export class CalendarError extends HttpError<400 | 403 | 404 | 502> {}

/**
 * Chooses the calendar source (Google once connected, demo data before that), applies our
 * per-calendar preferences, and caches event lists briefly so the fridge and phones polling
 * at once don't each hit Google. If Google is unreachable, the last good list is served as stale.
 */
export class CalendarService {
  private auth: GoogleAuth | null;
  private google: GoogleSource | null = null;
  private demo: DemoSource;
  private cache = new Map<string, CacheEntry>();
  private calendarList: { at: number; kind: string; list: CalendarInfo[] } | null = null;
  private lastError: string | undefined;
  private needsReconnect = false;

  constructor(
    private db: Db['db'],
    googleConfig: GoogleClientConfig | null,
    private fetchFn: typeof fetch = fetch,
    demo: DemoSource = new DemoSource(undefined, () => getPeople(db)),
    private options: { preview?: boolean } = {},
  ) {
    this.demo = demo;
    this.auth = googleConfig ? new GoogleAuth(googleConfig, fetchFn, (at) => this.saveExpiry(at)) : null;
    const tokens = this.tokens();
    if (this.auth && tokens) this.google = new GoogleSource(this.auth, tokens.refreshToken, fetchFn);
  }

  private tokens() {
    return getSetting<GoogleTokens | null>(this.db, TOKENS_KEY, null);
  }

  /** Connections made before we recorded the end date get it the next time their access is renewed. */
  private saveExpiry(expiresAt: string) {
    const tokens = this.tokens();
    if (tokens) setSetting(this.db, TOKENS_KEY, { ...tokens, expiresAt });
  }

  private get source(): CalendarSource {
    return this.google ?? this.demo;
  }

  private prefsKey() {
    return `calendar.prefs.${this.source.kind}`;
  }

  private defaultKey() {
    return `calendar.default.${this.source.kind}`;
  }

  status(): CalendarStatus {
    const tokens = this.google ? this.tokens() : null;
    return {
      source: this.source.kind,
      googleConfigured: Boolean(this.auth),
      account: tokens?.account,
      error: this.lastError,
      needsReconnect: this.needsReconnect || undefined,
      expiresAt: tokens?.expiresAt,
      defaultCalendarId: getSetting<string | undefined>(this.db, this.defaultKey(), undefined),
    };
  }

  connectUrl() {
    if (!this.auth) throw new CalendarError('Google client ID/secret are not configured on the server.');
    return this.auth.authUrl();
  }

  async completeConnect(code: string, state: string) {
    if (!this.auth) throw new CalendarError('Google is not configured.');
    const tokens = await this.auth.exchange(code, state);
    setSetting(this.db, TOKENS_KEY, tokens);
    this.google = new GoogleSource(this.auth, tokens.refreshToken, this.fetchFn);
    this.lastError = undefined;
    this.needsReconnect = false;
    this.clearCaches();
    return tokens.account;
  }

  disconnect() {
    deleteSetting(this.db, TOKENS_KEY);
    this.auth?.forget();
    this.google = null;
    this.lastError = undefined;
    this.needsReconnect = false;
    this.clearCaches();
  }

  async calendars(): Promise<CalendarListEntry[]> {
    const infos = await this.calendarInfos();
    const saved = getSetting<CalendarPref[] | null>(this.db, this.prefsKey(), null);
    const byId = new Map(saved?.map((p) => [p.id, p]));
    const entries = infos.map((info) => {
      // First run: show the primary calendar and anything called "Family"; everything for demo.
      const pref = byId.get(info.id) ?? {
        id: info.id,
        enabled: !saved && (this.source.kind === 'demo' || Boolean(info.primary) || /family/i.test(info.name)),
      };
      return { ...info, ...pref };
    });
    if (!getSetting<string | undefined>(this.db, this.defaultKey(), undefined)) {
      const writable = entries.filter((c) => c.writable);
      const pick = writable.find((c) => /family/i.test(c.name)) ?? writable.find((c) => c.primary) ?? writable[0];
      if (pick) setSetting(this.db, this.defaultKey(), pick.id);
    }
    return entries;
  }

  private async calendarInfos() {
    const kind = this.source.kind;
    const c = this.calendarList;
    if (c && c.kind === kind && Date.now() - c.at < CALENDAR_LIST_MS) return c.list;
    try {
      const list = await this.track(() => this.source.listCalendars());
      this.calendarList = { at: Date.now(), kind, list };
      return list;
    } catch (err) {
      if (c && c.kind === kind) return c.list; // stale is better than nothing
      throw err;
    }
  }

  private clearCaches() {
    this.cache.clear();
    this.calendarList = null;
  }

  async savePrefs(prefs: CalendarPref[], defaultCalendarId?: string) {
    const known = new Map((await this.calendars()).map((c) => [c.id, c]));
    const clean = prefs.filter((p) => known.has(p.id));
    setSetting(this.db, this.prefsKey(), clean);
    if (defaultCalendarId !== undefined) {
      if (!known.get(defaultCalendarId)?.writable) throw new CalendarError('Default calendar must be one we can write to.');
      setSetting(this.db, this.defaultKey(), defaultCalendarId);
    }
    this.cache.clear();
  }

  /** Someone was removed: calendars stop being theirs, for Google and the demo data alike. */
  forgetPerson(personId: string) {
    for (const kind of ['google', 'demo']) {
      const key = `calendar.prefs.${kind}`;
      const saved = getSetting<CalendarPref[] | null>(this.db, key, null);
      if (!saved?.some((p) => p.personId === personId)) continue;
      setSetting(this.db, key, saved.map(({ personId: owner, ...pref }) => (owner === personId ? pref : { ...pref, personId: owner })));
    }
    // The demo data has a calendar per person.
    this.clearCaches();
  }

  async events(start: Date, end: Date): Promise<EventsResponse> {
    const calendars = (await this.calendars()).filter((c) => c.enabled);
    const ids = calendars.map((c) => c.id);
    const key = `${this.source.kind}|${start.toISOString()}|${end.toISOString()}|${ids.join(',')}`;
    const cached = this.cache.get(key);
    let stale = false;
    let raw: SourceEvent[];
    if (cached && Date.now() - cached.at < CACHE_MS) {
      raw = cached.events;
    } else {
      try {
        raw = await this.track(() => this.source.listEvents(ids, start, end));
        this.cache.set(key, { at: Date.now(), events: raw });
      } catch (err) {
        if (!cached) throw err;
        raw = cached.events;
        stale = true;
      }
    }
    const byId = new Map(calendars.map((c) => [c.id, c]));
    const events = raw
      .map((e): CalEvent => {
        const cal = byId.get(e.calendarId)!;
        return {
          ...e,
          personId: e.personId ?? cal.personId,
          color: cal.color ?? e.color,
          writable: cal.writable,
        };
      })
      .sort(compareEvents);
    return { events, stale, source: this.source.kind };
  }

  /** A preview (PREVIEW=1) shares the live Google account through its DB copy, so it may read but never write. */
  private assertWritable() {
    if (this.options.preview && this.source.kind === 'google') {
      throw new CalendarError('This is a preview, so it can’t change Google Calendar. Try it in the live app.', 403);
    }
  }

  async create(input: NewEvent) {
    this.assertWritable();
    const calendars = await this.calendars(); // also picks a default on first use
    const calendarId = input.calendarId ?? this.status().defaultCalendarId;
    const cal = calendars.find((c) => c.id === calendarId);
    if (!cal) throw new CalendarError('Unknown calendar.', 404);
    if (!cal.writable) throw new CalendarError(`Can't add events to "${cal.name}".`);
    const created = await this.track(() => this.source.createEvent(cal.id, input));
    this.cache.clear();
    return created;
  }

  async remove(calendarId: string, eventId: string) {
    this.assertWritable();
    const cal = (await this.calendars()).find((c) => c.id === calendarId);
    if (!cal) throw new CalendarError('Unknown calendar.', 404);
    if (!cal.writable) throw new CalendarError(`Can't delete events from "${cal.name}".`);
    await this.track(() => this.source.deleteEvent(calendarId, eventId));
    this.cache.clear();
  }

  /** Remember the last Google failure so Settings can show it; clear it on success. */
  private async track<T>(fn: () => Promise<T>): Promise<T> {
    try {
      const out = await fn();
      this.lastError = undefined;
      this.needsReconnect = false;
      return out;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      if (err instanceof GoogleReconnectError) {
        if (!this.needsReconnect) console.error('[calendar] Google sign-in is no longer valid; reconnect in Settings.');
        this.needsReconnect = true;
      }
      throw err;
    }
  }
}

function sortKey(e: CalEvent) {
  // All-day events sort before timed events on the same day.
  return e.allDay ? `${e.start}T00:00:00.000Z-0` : `${new Date(e.start).toISOString()}-1`;
}

function compareEvents(a: CalEvent, b: CalEvent) {
  return sortKey(a).localeCompare(sortKey(b)) || a.title.localeCompare(b.title);
}
