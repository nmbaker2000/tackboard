import { defineFeature } from '../types.ts';
import { MealsSettings } from './MealsSettings.tsx';
import { MealsView } from './MealsView.tsx';
import { openRecipeSheet, openShoppingAddSheet } from './sheets.tsx';
import './meals.css';

export default defineFeature({
  id: 'meals',
  views: [{ id: 'meals', component: MealsView, fab: { label: 'Add recipe', run: (shell) => openRecipeSheet(shell) } }],
  nav: { order: 30, label: 'Meals', view: 'meals' },
  addActions: [
    { label: 'New Recipe', order: 30, run: (shell) => openRecipeSheet(shell) },
    { label: 'Add to Shopping List', order: 31, run: (shell) => openShoppingAddSheet(shell) },
  ],
  settings: { order: 30, component: MealsSettings },
});
