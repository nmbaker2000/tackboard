/** The part of /api/health a preview server adds. */
export type PreviewHealth = { preview?: boolean; previewRequestId?: string };

export function previewLabel(health: PreviewHealth): string | null {
  if (!health.preview) return null;
  return health.previewRequestId ? `Preview of request #${health.previewRequestId}` : 'Preview';
}
