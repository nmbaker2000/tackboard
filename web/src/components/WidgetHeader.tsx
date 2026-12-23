import type { ReactNode } from 'react';

/** The line at the top of a widget: its name, then either a quiet caption ("3 left today") or a button. */
export function WidgetHeader({ title, caption, action }: { title: ReactNode; caption?: ReactNode; action?: { label: string; run: () => void } }) {
  return (
    <header className="panel-header">
      <h2 className="title-2">{title}</h2>
      {caption && <span className="panel-caption">{caption}</span>}
      {action && (
        <button className="text-button" onClick={action.run}>
          {action.label}
        </button>
      )}
    </header>
  );
}
