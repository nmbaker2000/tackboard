import { useEffect, useState } from 'react';
import { invalidateAll, put } from '../api.ts';
import { Boundary } from '../components/Boundary.tsx';
import { Group, Row, Segmented } from '../components/controls.tsx';
import { PeopleEditor } from '../components/PeopleEditor.tsx';
import { useAppData } from '../data.tsx';
import { registry } from '../features/index.ts';
import { canSave, isDirty, removalWarning, removedPeople, toDraft, toPayload } from '../people.ts';
import { useTheme, type ThemeChoice } from '../theme.ts';
import { OverviewSection } from './OverviewSettings.tsx';

/** People first, then each feature's settings (Google, Calendars, Weather, …), then the Overview, Appearance and About. */
export function SettingsView({ version }: { version?: string }) {
  return (
    <div className="settings">
      <h1 className="large-title">Settings</h1>
      <PeopleSection />
      {registry.settings.map(({ component: Section }, i) => (
        <Boundary key={i} name="settings">
          <Section />
        </Boundary>
      ))}
      <OverviewSection />
      <AppearanceSection />
      <Group header="About">
        <Row label="Version">
          <span className="row-value muted">{version ?? '…'}</span>
        </Row>
      </Group>
    </div>
  );
}

/** Names and colours, adding someone and removing someone. Nothing changes until Save. */
function PeopleSection() {
  const { people } = useAppData();
  const [draft, setDraft] = useState(() => toDraft(people));
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Start again from the saved list when it really changes (another device saved), not on every poll.
  const savedKey = JSON.stringify(people);
  useEffect(() => setDraft(toDraft(people)), [savedKey]);
  const dirty = isDirty(draft, people);
  const warning = removalWarning(removedPeople(draft, people));

  const save = async () => {
    setError(null);
    try {
      await put('/people', toPayload(draft));
      invalidateAll();
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Group
      header="People"
      footer={
        dirty ? (
          <>
            {warning && <span className="people-warning">{warning} </span>}
            {error && <span className="danger-text">{error} </span>}
            <button className="text-button people-save" onClick={save} disabled={!canSave(draft)}>
              Save Changes
            </button>
            <button className="text-button people-cancel" onClick={() => setDraft(toDraft(people))}>
              Cancel
            </button>
          </>
        ) : saved ? (
          'Saved.'
        ) : (
          'Names and colours used for event and chore owners.'
        )
      }
    >
      <PeopleEditor draft={draft} onChange={setDraft} />
    </Group>
  );
}

function AppearanceSection() {
  const [theme, setTheme] = useTheme();
  return (
    <Group header="Appearance" footer="Automatic follows this device's Light/Dark setting — on the iPad, Settings → Display & Brightness → Automatic gives you dark mode at night.">
      <Row label="This device">
        <Segmented<ThemeChoice>
          className="compact"
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'auto', label: 'Automatic' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
      </Row>
    </Group>
  );
}
