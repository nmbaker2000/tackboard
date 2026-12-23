import { format } from 'date-fns';
import { useState } from 'react';
import type { CalendarListEntry, CalendarPref, CalendarStatus } from '../../../../shared/calendar.ts';
import { invalidateAll, post, put } from '../../api.ts';
import { Group, Row, Switch } from '../../components/controls.tsx';
import { CheckIcon } from '../../components/icons.tsx';
import { useAppData } from '../../data.tsx';
import { useShell } from '../../shell.tsx';

/** Google sign-in only works on the server itself (the redirect goes to 127.0.0.1). */
const isServerPc = () => ['127.0.0.1', 'localhost'].includes(location.hostname);

/** Settings → Google Calendar and Calendars. Google's sign-in comes back to `#/settings?google=<result>`. */
export function CalendarSettings() {
  return (
    <>
      <GoogleSetup />
      <CalendarsSection />
    </>
  );
}

/** Connecting Google Calendar, with how the last sign-in went. Also the calendar's step in first-run setup. */
export function GoogleSetup() {
  const googleResult = useShell().params.get('google');
  return (
    <>
      {googleResult && (
        <div className={`notice ${googleResult === 'connected' ? 'ok' : 'bad'}`}>
          {googleResult === 'connected' ? 'Google Calendar connected.' : `Google sign-in failed: ${googleResult}`}
        </div>
      )}
      <GoogleSection />
    </>
  );
}

function GoogleSection() {
  const { status } = useAppData();
  const [busy, setBusy] = useState(false);
  if (!status) return null;

  const disconnect = async () => {
    setBusy(true);
    await post<CalendarStatus>('/google/disconnect', {});
    invalidateAll();
    setBusy(false);
  };

  if (status.source === 'google') {
    return (
      <Group header="Google Calendar" footer={<ConnectionHelp status={status} />}>
        <Row label="Account">
          <span className="row-value muted">{status.account ?? 'Connected'}</span>
        </Row>
        {isServerPc() && (
          <a className="row-button" href="/api/google/connect">
            Reconnect
          </a>
        )}
        <button className="row-button destructive" onClick={disconnect} disabled={busy}>
          Disconnect
        </button>
      </Group>
    );
  }

  if (!status.googleConfigured) {
    return (
      <Group header="Google Calendar" footer="Then restart the app. Step-by-step: docs/google-calendar.md.">
        <div className="row stacked">
          <span>
            Showing demo events. To use your real calendars, create your own Google sign-in client and add its ID and secret to the <strong>.env</strong> file in
            the server&rsquo;s data folder:
          </span>
          <pre className="code">
            GOOGLE_CLIENT_ID=…{'\n'}GOOGLE_CLIENT_SECRET=…
          </pre>
        </div>
      </Group>
    );
  }

  return (
    <Group header="Google Calendar" footer={isServerPc() ? 'Showing demo events until you connect.' : undefined}>
      {isServerPc() ? (
        <a className="row-button" href="/api/google/connect">
          Connect Google Calendar
        </a>
      ) : (
        <div className="row stacked">
          <span>
            Showing demo events. Google sign-in happens on the computer Tackboard runs on: open <strong>http://127.0.0.1:3000/#/settings</strong> there
            (or your port, if you changed it) and choose Connect.
          </span>
        </div>
      )}
    </Group>
  );
}

/** What's wrong with the connection, or about to be, and how to fix it. */
function ConnectionHelp({ status }: { status: CalendarStatus }) {
  if (!status.needsReconnect && !status.expiresAt) {
    return status.error ? <span className="danger-text">Last sync problem: {status.error}</span> : null;
  }
  return (
    <>
      <span className="danger-text">
        {status.needsReconnect
          ? 'Google no longer accepts this sign-in, so events have stopped updating. '
          : `Google will end this sign-in on ${format(new Date(status.expiresAt!), 'EEEE, MMMM d')}. `}
      </span>
      The usual reason is a Google Cloud app still in Testing mode, where every sign-in ends after 7 days. In Google Cloud, open Google Auth Platform → Audience and choose
      Publish app, then reconnect. If that button is greyed out, docs/google-calendar.md explains what Google needs first.{' '}
      {isServerPc() ? 'Reconnect with the button above.' : 'Reconnect from this page in a browser on the computer Tackboard runs on.'}
    </>
  );
}

function CalendarsSection() {
  const { calendars, people, status } = useAppData();
  const [busy, setBusy] = useState(false);

  const save = async (next: CalendarListEntry[], defaultCalendarId?: string) => {
    setBusy(true);
    const prefs: CalendarPref[] = next.map(({ id, enabled, personId, color }) => ({ id, enabled, personId, color }));
    try {
      await put('/calendar/calendars', { prefs, defaultCalendarId });
      invalidateAll();
    } finally {
      setBusy(false);
    }
  };
  const update = (id: string, patch: Partial<CalendarPref>) => save(calendars.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  return (
    <Group header="Calendars" footer="Choose what shows, who each calendar belongs to, and where new events go (✓).">
      {calendars.map((c) => (
        <div key={c.id} className={`row calendar-row${c.enabled ? '' : ' off'}`}>
          <span className="dot big" style={{ background: c.color }} />
          <span className="calendar-name">
            {c.name}
            {!c.writable && <span className="muted"> · read-only</span>}
          </span>
          <select className="row-select" value={c.personId ?? ''} onChange={(e) => update(c.id, { personId: e.target.value || undefined })} disabled={busy} aria-label="Belongs to">
            <option value="">Everyone</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {c.writable ? (
            <button
              className={`default-check${status?.defaultCalendarId === c.id ? ' on' : ''}`}
              onClick={() => save(calendars, c.id)}
              disabled={busy}
              aria-label="Use for new events"
              title="New events go here"
            >
              <CheckIcon size={20} strokeWidth={2.6} />
            </button>
          ) : (
            <span className="default-check placeholder" />
          )}
          <Switch on={c.enabled} onChange={(on) => update(c.id, { enabled: on })} label={`Show ${c.name}`} disabled={busy} />
        </div>
      ))}
    </Group>
  );
}
