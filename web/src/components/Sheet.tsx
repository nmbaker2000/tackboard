import { useEffect, useRef, type ReactNode } from 'react';

/**
 * iOS-style modal sheet with a navigation bar: leading action (Cancel/Close), centred title,
 * trailing action. Tap outside or press Escape to close.
 */
export function Sheet({
  title,
  onClose,
  leading,
  trailing,
  children,
}: {
  title: ReactNode;
  onClose: () => void;
  leading?: ReactNode;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // iOS doesn't shrink the page when the keyboard opens; it slides the page up under you as you type. Fitting the
  // backdrop to the visible area keeps the sheet sitting just above the keyboard instead.
  const backdrop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    const el = backdrop.current;
    if (!vv || !el) return;
    const fit = () => {
      el.style.top = `${vv.offsetTop}px`;
      el.style.height = `${vv.height}px`;
      el.style.bottom = 'auto';
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => {
      vv.removeEventListener('resize', fit);
      vv.removeEventListener('scroll', fit);
    };
  }, []);

  return (
    <div ref={backdrop} className="sheet-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true">
        <header className="sheet-nav">
          <div className="sheet-nav-side">
            {leading ?? (
              <button className="nav-button" onClick={onClose}>
                Cancel
              </button>
            )}
          </div>
          <h2 className="sheet-title">{title}</h2>
          <div className="sheet-nav-side end">{trailing}</div>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}
