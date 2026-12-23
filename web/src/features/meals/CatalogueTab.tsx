import { useState } from 'react';
import { Segmented } from '../../components/controls.tsx';
import { PlusIcon } from '../../components/icons.tsx';
import { badgeText, sortRecipes, useDeals, type RecipeSort } from './deals.ts';
import { RecipeFinder } from './RecipeFinder.tsx';
import { describeRecipe, filterRecipes, useRecipes } from './recipes.ts';
import { useCanSearch } from './searcher.ts';
import { useRecipeActions } from './sheets.tsx';

/** A searchable grid of recipe cards. Tap one to edit it. */
export function CatalogueTab() {
  const { recipes, loading, error } = useRecipes();
  const { edit, add, importUrl } = useRecipeActions();
  const [query, setQuery] = useState('');
  const canSearch = useCanSearch();
  const { deals, names } = useDeals();
  const [sort, setSort] = useState<RecipeSort>('name');
  const shown = sortRecipes(filterRecipes(recipes, query), sort, deals);

  return (
    <div className="catalogue">
      <div className="catalogue-search">
        <input
          // Not type="search": its small built-in × would sit next to the fridge-sized Clear button.
          enterKeyHint="search"
          className="search-input"
          placeholder={recipes.length > 1 ? `Search ${recipes.length} recipes` : 'Search recipes'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search recipes"
        />
        {query && (
          <button className="nav-button" onClick={() => setQuery('')}>
            Clear
          </button>
        )}
        <button className="nav-button strong catalogue-import" onClick={importUrl} aria-label="Import from URL">
          Import<span className="catalogue-import-more"> from URL</span>
        </button>
      </div>

      {canSearch && <RecipeFinder />}

      {deals && recipes.length > 1 && (
        <div className="catalogue-sort">
          <Segmented<RecipeSort>
            className="compact"
            value={sort}
            onChange={setSort}
            options={[
              { value: 'name', label: 'A–Z' },
              { value: 'deals', label: 'Good this week' },
            ]}
          />
        </div>
      )}

      {shown.length > 0 && (
        <div className="recipe-grid">
          {shown.map((r) => {
            const onSale = deals?.recipes[r.id];
            return (
              <button key={r.id} className="recipe-card" onClick={() => edit(r)}>
                <span className="recipe-card-name">{r.name}</span>
                <span className="recipe-card-sub">{describeRecipe(r)}</span>
                {onSale && (
                  <span className="recipe-card-deal">
                    <span className="deal-badge">On sale this week</span>
                    <span className="recipe-card-deal-items">{badgeText(onSale, names)}</span>
                  </span>
                )}
                {(r.videoUrl || r.sourceUrl) && (
                  <span className="recipe-card-badges">
                    {r.videoUrl && <span className="either-badge">Video</span>}
                    {r.sourceUrl && <span className="either-badge">Recipe link</span>}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {!loading && recipes.length === 0 && (
        <button className="empty-state" onClick={add}>
          <span className="empty-icon">
            <PlusIcon size={28} />
          </span>
          <span className="empty-title">No recipes yet</span>
          <span className="empty-sub">Tap to add your first dinner</span>
        </button>
      )}
      {recipes.length > 0 && shown.length === 0 && <p className="quiet center">No recipes match “{query.trim()}”</p>}
      {error && !recipes.length && <p className="sheet-error">{error}</p>}
    </div>
  );
}
