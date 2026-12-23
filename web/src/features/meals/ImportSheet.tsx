import { useState } from 'react';
import type { ImportedRecipe } from '../../../../shared/mealImport.ts';
import { Group } from '../../components/controls.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useImport } from './importer.ts';

// On a touch screen the keyboard opening by itself mid-animation made the sheet jump; there, a Paste button does
// the usual job (a link copied from TikTok or Safari) and tapping the field still opens the keyboard.
const canPaste = typeof navigator !== 'undefined' && Boolean(navigator.clipboard?.readText);
const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

/** Paste a link; the draft it makes opens in the recipe sheet (`onDraft`) to check before saving. */
export function ImportSheet({ onClose, onDraft }: { onClose: () => void; onDraft: (draft: ImportedRecipe) => void }) {
  const [url, setUrl] = useState('');
  const { status, error, run } = useImport();

  const [pasteError, setPasteError] = useState<string | null>(null);

  const start = async (link = url) => {
    if (!link.trim() || status) return;
    const draft = await run('/meals/import', { url: link.trim() });
    if (draft) onDraft(draft);
  };

  // Pasting a link starts the import straight away: that's the only thing anyone pastes here.
  const paste = async () => {
    setPasteError(null);
    try {
      // TikTok's "Copy link" can come with words around it; take the link out of whatever was copied.
      const link = /https?:\/\/\S+/i.exec(await navigator.clipboard.readText())?.[0];
      if (!link) return setPasteError('The clipboard doesn’t hold a link. Copy the recipe or video link first.');
      setUrl(link);
      await start(link);
    } catch {
      setPasteError('Couldn’t read the clipboard. Tap the box and paste instead.');
    }
  };

  return (
    <Sheet
      title="Import Recipe"
      onClose={onClose}
      trailing={
        <button className="nav-button strong" onClick={() => start()} disabled={!url.trim() || Boolean(status)}>
          Import
        </button>
      }
    >
      {(error || pasteError) && <p className="sheet-error meals-error">{error ?? pasteError}</p>}
      {status ? (
        <div className="import-waiting" role="status" aria-live="polite">
          <span className="import-spinner" aria-hidden="true" />
          <span className="import-status">{status}</span>
          <span className="quiet">You can close this. Nothing is saved until you check the recipe and tap Add.</span>
        </div>
      ) : (
        <Group footer="A recipe page, or a TikTok, Instagram or YouTube video. You’ll check it over before it’s saved.">
          <input
            type="url"
            className="row-input"
            placeholder="https://…"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && start()}
            enterKeyHint="go"
            autoFocus={!touch}
            aria-label="Recipe link"
          />
          {canPaste && (
            <button className="row-button import-paste" onClick={paste}>
              Paste Link
            </button>
          )}
        </Group>
      )}
    </Sheet>
  );
}
