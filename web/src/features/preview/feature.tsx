import { defineFeature } from '../types.ts';
import { PreviewBanner } from './PreviewBanner.tsx';

export default defineFeature({
  id: 'preview',
  // A pinned banner, so nobody mistakes a feature-request preview for the live app.
  header: { component: PreviewBanner },
});
