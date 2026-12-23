// Sends chore reminders: every minute, each occurrence whose reminder time has come gets one push, to
// the assignee's devices (everyone's when the chore is for either of us). What was sent is saved, so a
// restart doesn't send it again.
import { ymd } from '../../shared/dates.ts';
import type { PushMessage } from '../../shared/notifications.ts';
import { addDaysYmd } from './recurrence.ts';
import { dueReminders, reminderMessage } from './reminders.ts';
import type { ChoreStore } from './store.ts';

/** `PushService.notify`. `null` people means every device. */
export type Notify = (personIds: string[] | null, message: PushMessage) => Promise<unknown>;

/** One check. Resolves with how many reminders went out. */
export async function sendDueReminders(store: ChoreStore, notify: Notify, now = new Date()): Promise<number> {
  const today = ymd(now);
  // Yesterday: a chore due late last night is still within its grace. Tomorrow: a reminder can be up to a day ahead.
  const from = addDaysYmd(today, -1);
  const due = dueReminders(store.occurrences(from, addDaysYmd(today, 2)), now, store.reminded(from));
  let sent = 0;
  for (const occurrence of due) {
    // Marked first: a reminder that fails to send is better lost than repeated every minute.
    if (!store.markReminded(occurrence.choreId, occurrence.date)) continue;
    await notify(occurrence.personId ? [occurrence.personId] : null, reminderMessage(occurrence, now));
    sent++;
  }
  return sent;
}

/** The every-minute check for the live app. A preview (PREVIEW=1) runs on a copy of the chores and never reminds anyone. */
export function startChoreReminders(store: ChoreStore, notify: Notify, { preview, intervalMs = 60_000 }: { preview: boolean; intervalMs?: number }) {
  if (preview) {
    console.log('[chores] preview: reminders are off');
    return null;
  }
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await sendDueReminders(store, notify);
    } catch (err) {
      console.error('[chores] reminders failed', err);
    } finally {
      running = false;
    }
  };
  void tick();
  return setInterval(tick, intervalMs);
}
