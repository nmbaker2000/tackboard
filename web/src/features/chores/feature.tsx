import { defineFeature } from '../types.ts';
import { ChoresView } from './ChoresView.tsx';
import { openChoreSheet } from './sheets.tsx';

export default defineFeature({
  id: 'chores',
  views: [{ id: 'chores', component: ChoresView, fab: { label: 'Add chore', run: (shell) => openChoreSheet(shell) } }],
  nav: { order: 20, label: 'Chores', view: 'chores' },
  addActions: [{ label: 'New Chore', order: 20, run: (shell) => openChoreSheet(shell) }],
});
