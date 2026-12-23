import { describe, expect, it } from 'vitest';
import { previewLabel } from './preview.ts';

describe('previewLabel', () => {
  it('names the request in a preview', () => {
    expect(previewLabel({ preview: true, previewRequestId: '42' })).toBe('Preview of request #42');
    expect(previewLabel({ preview: true })).toBe('Preview');
  });

  it('shows nothing on the live app', () => {
    expect(previewLabel({})).toBeNull();
  });
});
