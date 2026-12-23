import { useQuery } from '../../api.ts';
import { previewLabel, type PreviewHealth } from './preview.ts';
import './preview.css';

/** "Preview of request #id" when the server runs with PREVIEW=1; nothing on the live app. */
export function PreviewBanner() {
  const { data } = useQuery<PreviewHealth>('/health', 60_000);
  const label = data && previewLabel(data);
  if (!label) return null;
  return (
    <div className="preview-banner" role="status">
      {label}
    </div>
  );
}
