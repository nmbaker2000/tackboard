import { useCallback, useEffect, useState } from 'react';
import type { DeviceInfo, DeviceSubscription, NotificationsConfig } from '../../../../shared/notifications.ts';
import { ApiError, post, useQuery } from '../../api.ts';
import { Group, Row } from '../../components/controls.tsx';
import { useAppData } from '../../data.tsx';
import { currentSubscription, PermissionDenied, pushSupported, subscribeDevice } from './device.ts';

/** `on` carries the subscription, so changing the person or sending a test doesn't have to look it up again. */
type State = { kind: 'loading' | 'unsupported' | 'blocked' | 'off' } | { kind: 'on'; subscription: DeviceSubscription; personId: string };

async function readState(): Promise<State> {
  if (!pushSupported()) return { kind: 'unsupported' };
  const subscription = (await currentSubscription())?.toJSON() as DeviceSubscription | undefined;
  if (subscription?.endpoint) {
    try {
      const { personId } = await post<DeviceInfo>('/notifications/subscriptions/lookup', { endpoint: subscription.endpoint });
      return { kind: 'on', subscription, personId };
    } catch (err) {
      if (!(err instanceof ApiError)) throw err; // offline: leave what's shown
    }
  }
  return { kind: Notification.permission === 'denied' ? 'blocked' : 'off' };
}

/** Settings → Notifications: turn push notifications on for this device and say whose it is. */
export function NotificationsSection() {
  const { people, personById } = useAppData();
  const { data: config } = useQuery<NotificationsConfig>('/notifications/config');
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(() => readState().then(setState, () => {}), []);
  useEffect(() => void refresh(), [refresh]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await action();
    } catch (err) {
      if (err instanceof PermissionDenied) setState({ kind: 'blocked' });
      else setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const save = async (subscription: DeviceSubscription, personId: string) => {
    await post<DeviceInfo>('/notifications/subscriptions', { subscription, personId });
    setState({ kind: 'on', subscription, personId });
  };
  // No await before subscribeDevice: iOS only asks for permission while it's handling the tap.
  const turnOn = (publicKey: string) => run(async () => save(await subscribeDevice(publicKey), choice));
  const turnOff = (subscription: DeviceSubscription) =>
    run(async () => {
      await post('/notifications/subscriptions/remove', { endpoint: subscription.endpoint });
      await (await currentSubscription())?.unsubscribe();
      setState({ kind: 'off' });
    });
  const test = (subscription: DeviceSubscription) =>
    run(async () => {
      try {
        await post('/notifications/test', { endpoint: subscription.endpoint });
        setNote('Sent. It should arrive within a few seconds.');
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) await refresh(); // the subscription has expired
        throw err;
      }
    });

  const on = state.kind === 'on' ? state : null;
  const personId = on?.personId ?? choice;
  const pick = (id: string) => (on ? run(() => save(on.subscription, id)) : setChoice(id));

  let footer: string;
  if (config && !config.enabled) footer = 'A preview never sends notifications. Turn them on in the real app.';
  else if (state.kind === 'unsupported') footer = 'On an iPhone or iPad, add Tackboard to the Home Screen first (Share → Add to Home Screen), then open it from there and come back here. Needs iOS 16.4 or later.';
  else if (state.kind === 'blocked') footer = 'Notifications are blocked for Tackboard on this device. Allow them in the Settings app → Notifications → Tackboard, then open Tackboard again.';
  else if (on) footer = `Reminders for ${personById(on.personId)?.name ?? 'this person'}’s chores and shared ones.`;
  else footer = 'Chore reminders. Pick whose device this is, then turn them on.';

  const available = config?.enabled && (state.kind === 'off' || state.kind === 'on');

  return (
    <Group header="Notifications" footer={error ? <span className="danger-text">{error}</span> : (note ?? footer)}>
      {available ? (
        <>
          <Row label="This device is">
            <div className="pill-choices">
              {people.map((p) => (
                <button key={p.id} className={`pill-choice${personId === p.id ? ' on' : ''}`} style={{ ['--choice-color' as string]: p.color }} onClick={() => pick(p.id)} disabled={busy} aria-pressed={personId === p.id}>
                  {p.name}
                </button>
              ))}
            </div>
          </Row>
          {on ? (
            <>
              <button className="row-button" onClick={() => test(on.subscription)} disabled={busy}>
                Send a Test Notification
              </button>
              <button className="row-button destructive" onClick={() => turnOff(on.subscription)} disabled={busy}>
                Turn Off Notifications
              </button>
            </>
          ) : (
            <button className="row-button" onClick={() => turnOn(config.publicKey!)} disabled={busy || !choice}>
              Turn On Notifications
            </button>
          )}
        </>
      ) : (
        <Row label="This device">
          <span className="row-value muted">{state.kind === 'loading' || !config ? '…' : state.kind === 'blocked' ? 'Blocked' : !config.enabled ? 'Off in a preview' : 'Not available here'}</span>
        </Row>
      )}
    </Group>
  );
}
