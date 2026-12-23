import { useState } from 'react';
import type { RecipeOption } from '../../../../shared/mealSearch.ts';
import { useShell } from '../../shell.tsx';
import { hostOf, useImport } from './importer.ts';
import { useRecipeSearch } from './searcher.ts';
import { openRecipeSheet } from './sheets.tsx';
import './finder.css';

/** "Find recipes…": Claude searches the web, and Add on an option imports it into the recipe sheet as a draft. */
export function RecipeFinder() {
  const shell = useShell();
  const { query, setQuery, status, error, options, search, clear } = useRecipeSearch();
  const importer = useImport();
  const [adding, setAdding] = useState<string | null>(null);

  const add = async (option: RecipeOption) => {
    if (adding) return;
    setAdding(option.url);
    const draft = await importer.run('/meals/import', { url: option.url });
    setAdding(null);
    if (draft) openRecipeSheet(shell, undefined, draft);
  };

  const busy = Boolean(status);
  const open = busy || error || options;

  return (
    <section className={`recipe-finder${open ? ' open' : ''}`}>
      <form
        className="catalogue-search finder-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) search(query);
        }}
      >
        <input
          enterKeyHint="search"
          className="search-input"
          placeholder="Find recipes… (quick chicken dinner, no mushrooms, under 30 min)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Find recipes online"
          maxLength={300}
        />
        {open && !busy && (
          <button type="button" className="nav-button" onClick={clear}>
            Clear
          </button>
        )}
        <button type="submit" className="nav-button strong catalogue-import" disabled={busy || !query.trim()}>
          Find
        </button>
      </form>

      {busy && (
        <div className="finder-waiting" role="status" aria-live="polite">
          <span className="import-spinner small" aria-hidden="true" />
          <span>
            <span className="import-status">{status}</span>
            <span className="quiet"> Searching the web takes up to a minute. You can keep using the app.</span>
          </span>
        </div>
      )}
      {error && <p className="sheet-error meals-error">{error}</p>}
      {importer.error && <p className="sheet-error meals-error">{importer.error}</p>}
      {options && options.length === 0 && <p className="quiet center">Claude didn’t find anything for “{query.trim()}”. Try asking another way.</p>}

      {options && options.length > 0 && (
        <div className="finder-results">
          {options.map((o) => (
            <div key={o.url} className="recipe-card finder-card">
              <span className="recipe-card-name">{o.name}</span>
              <a className="recipe-card-sub finder-site" href={o.url} target="_blank" rel="noreferrer">
                {hostOf(o.url)}
              </a>
              <span className="finder-why">{o.why}</span>
              <div className="finder-actions">
                {adding === o.url ? (
                  <span className="finder-adding" role="status">
                    <span className="import-spinner small" aria-hidden="true" />
                    {importer.status}
                  </span>
                ) : (
                  <button className="nav-button strong catalogue-import" onClick={() => add(o)} disabled={Boolean(adding)}>
                    Add
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
