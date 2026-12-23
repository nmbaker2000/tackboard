import { useEffect, useState } from 'react';
import type { Person } from '../../../shared/calendar.ts';
import type { SetupStatus } from '../../../shared/setup.ts';
import { invalidateAll, post, put } from '../api.ts';
import { Boundary } from '../components/Boundary.tsx';
import { Group } from '../components/controls.tsx';
import { PeopleEditor } from '../components/PeopleEditor.tsx';
import { registry } from '../features/index.ts';
import { addPerson, canSave, toDraft, toPayload, type DraftPerson } from '../people.ts';

// Which step this device is on, so coming back from Google's sign-in (a full page load) doesn't start over.
const STEP_KEY = 'skylight.setupStep';
function savedStep(max: number) {
  try {
    const n = Number(sessionStorage.getItem(STEP_KEY));
    return Number.isInteger(n) && n >= 0 && n <= max ? n : 0;
  } catch {
    return 0;
  }
}
function saveStep(step: number | null) {
  try {
    if (step == null) sessionStorage.removeItem(STEP_KEY);
    else sessionStorage.setItem(STEP_KEY, String(step));
  } catch {
    /* private mode: setup just starts from the top after a reload */
  }
}

/**
 * First-run setup, shown instead of the app on a new install (server/setup.ts): who lives here, then each
 * feature's optional step (weather, Google Calendar; see `setup` in features/types.ts). Everything here can be
 * changed later in Settings, so every step after the first can be skipped.
 */
export function SetupView({ status }: { status: SetupStatus }) {
  const steps = registry.setupSteps;
  // People already entered (on another device, or before a reload) mean step one is done.
  const [step, setStep] = useState(() => (status.people.length ? savedStep(steps.length) : 0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => saveStep(step), [step]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const finish = () =>
    run(async () => {
      await post('/setup/done', {});
      saveStep(null);
      location.hash = '#/';
      invalidateAll();
    });
  const next = () => (step < steps.length ? setStep(step + 1) : finish());

  const feature = step > 0 ? steps[step - 1] : null;
  const Step = feature?.component;
  return (
    <main className="app setup">
      <div className="setup-scroll">
        <div className="setup-body settings">
          <p className="setup-progress">
            Step {step + 1} of {steps.length + 1}
          </p>
          {feature && Step ? (
            <>
              <h1 className="large-title">{feature.title}</h1>
              <p className="setup-lead">{feature.description}</p>
              <Boundary key={step} name="setup">
                <Step />
              </Boundary>
            </>
          ) : (
            <PeopleStep
              saved={status.people}
              busy={busy}
              onSave={(people) =>
                run(async () => {
                  await put('/people', people);
                  invalidateAll();
                  setStep(1);
                })
              }
            />
          )}
          {error && <p className="setup-error danger-text">{error}</p>}
          {feature && (
            <div className="setup-actions">
              <button type="button" className="setup-button" onClick={() => setStep(step - 1)} disabled={busy}>
                Back
              </button>
              <button type="button" className="setup-button primary" onClick={next} disabled={busy}>
                {step < steps.length ? 'Continue' : 'Done'}
              </button>
            </div>
          )}
          {feature && <p className="setup-note">You can skip this and do it later in Settings.</p>}
        </div>
      </div>
    </main>
  );
}

function PeopleStep({ saved, busy, onSave }: { saved: Person[]; busy: boolean; onSave: (people: ReturnType<typeof toPayload>) => void }) {
  const [draft, setDraft] = useState<DraftPerson[]>(() => (saved.length ? toDraft(saved) : addPerson([])));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave(draft)) onSave(toPayload(draft));
      }}
    >
      <h1 className="large-title">Welcome to Tackboard</h1>
      <p className="setup-lead">Who lives here? Everyone gets a colour, used for their events, chores and dinners. You can change this later in Settings.</p>
      <Group header="People">
        <PeopleEditor draft={draft} onChange={setDraft} autoFocus />
      </Group>
      <div className="setup-actions">
        <button type="submit" className="setup-button primary" disabled={busy || !canSave(draft)}>
          Continue
        </button>
      </div>
    </form>
  );
}
