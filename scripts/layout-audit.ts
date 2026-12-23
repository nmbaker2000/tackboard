// Runs inside the page (Playwright `page.evaluate`), so it can only use the DOM: no imports, no closures.
// Looks for the layout problems that keep reaching the fridge and phones: things off the edge of the screen,
// controls squeezed to a sliver, text spilling out of its box, and controls drawn on top of each other.

export type LayoutIssue = { kind: string; detail: string };

export function auditLayout(): { problems: LayoutIssue[]; warnings: LayoutIssue[] } {
  const problems: LayoutIssue[] = [];
  const warnings: LayoutIssue[] = [];
  const vw = document.documentElement.clientWidth;
  const phone = vw < 761;

  const describe = (el: Element) => {
    const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).join('.')}` : '';
    const label = (el.getAttribute('aria-label') || (el as HTMLElement).innerText || (el as HTMLInputElement).placeholder || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `${el.tagName.toLowerCase()}${cls}${label ? ` "${label}"` : ''}`;
  };

  // What's actually on screen: not hidden or faded out (itself or by a parent), and not clipped away by a parent
  // that hides its overflow (like Calendar's Day/Week/Month buttons, folded away until the tab opens).
  const visibleRect = (el: Element) => {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
    const r = el.getBoundingClientRect();
    let left = r.left;
    let right = r.right;
    let top = r.top;
    let bottom = r.bottom;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const c = p.getBoundingClientRect();
      left = Math.max(left, c.left);
      right = Math.min(right, c.right);
      top = Math.max(top, c.top);
      bottom = Math.min(bottom, c.bottom);
    }
    return right - left > 1 && bottom - top > 1 ? { left, right, top, bottom, width: right - left, height: bottom - top } : null;
  };
  // Inert things are a picture (the faded widgets in Edit Widgets): nothing in them can be tapped.
  const visible = (el: Element) => !el.closest('[inert]') && visibleRect(el) != null;

  // Menus and popovers float over the page on purpose.
  const floating = (el: Element) => {
    for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) {
      const pos = getComputedStyle(p).position;
      if (pos === 'fixed' || pos === 'absolute') return p;
    }
    return null;
  };

  // Inside something that scrolls or clips sideways on purpose (a horizontal list, a truncated label).
  const clipped = (el: Element) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX;
      if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true;
    }
    return false;
  };

  // In a sheet, only the sheet matters: the page behind it is dimmed and can't be tapped.
  const sheets = [...document.querySelectorAll('.sheet')];
  const root: ParentNode = sheets.length ? sheets[sheets.length - 1] : document;

  if (document.documentElement.scrollWidth > vw + 1) {
    problems.push({ kind: 'page scrolls sideways', detail: `content is ${document.documentElement.scrollWidth}px wide on a ${vw}px screen` });
  }

  const all = [...root.querySelectorAll('*')].filter(visible);
  const controls = all.filter((el) => el.matches('button, a[href], input:not([type=hidden]), select, textarea, [role=button]'));

  for (const el of all) {
    const r = el.getBoundingClientRect();
    if ((r.right > vw + 1 || r.left < -1) && !clipped(el) && r.width < vw * 3) {
      // Report the outermost element only: its children are off-screen because it is.
      const parent = el.parentElement?.getBoundingClientRect();
      if (!parent || (parent.right <= vw + 1 && parent.left >= -1)) {
        problems.push({ kind: 'off the edge of the screen', detail: `${describe(el)} spans ${Math.round(r.left)}–${Math.round(r.right)}px of ${vw}px` });
      }
    }
  }

  for (const el of controls) {
    const r = el.getBoundingClientRect();
    if (el.matches('input, select, textarea') && r.width < 44 && !el.matches('[type=checkbox], [type=radio]')) {
      problems.push({ kind: 'squeezed control', detail: `${describe(el)} is only ${Math.round(r.width)}px wide` });
    }
    const min = phone ? 44 : 56;
    if (el.matches('button, [role=button]') && Math.min(r.width, r.height) < min - 12) {
      warnings.push({ kind: 'small tap target', detail: `${describe(el)} is ${Math.round(r.width)}×${Math.round(r.height)}px (aim for ${min}px)` });
    }
  }

  // Text that runs past its own box without being cut off on purpose (ellipsis or a scroller).
  for (const el of all) {
    if (!(el instanceof HTMLElement) || el.children.length > 0 || !el.innerText?.trim()) continue;
    const s = getComputedStyle(el);
    if (s.overflowX !== 'visible' || el.clientWidth === 0) continue;
    if (el.scrollWidth > el.clientWidth + 2 && !clipped(el)) {
      problems.push({ kind: 'text spills out', detail: `${describe(el)} needs ${el.scrollWidth}px but has ${el.clientWidth}px` });
    }
  }

  // Controls drawn over each other (neither inside the other), like a text box on top of a menu.
  for (let i = 0; i < controls.length; i++) {
    for (let j = i + 1; j < controls.length; j++) {
      const a = controls[i];
      const b = controls[j];
      if (a.contains(b) || b.contains(a)) continue;
      // The parts actually showing: a tab scrolled out of a scrolling bar can't be on top of anything.
      const ra = visibleRect(a);
      const rb = visibleRect(b);
      if (!ra || !rb) continue;
      const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (w > 4 && h > 4 && w * h > 0.15 * Math.min(ra.width * ra.height, rb.width * rb.height)) {
        // Something floating (the + button, a menu) over the page is by design; two things in one layer aren't.
        if (floating(a) !== floating(b)) continue;
        problems.push({ kind: 'controls overlap', detail: `${describe(a)} and ${describe(b)} overlap by ${Math.round(w)}×${Math.round(h)}px` });
      }
    }
  }

  // A control drawn over text, like a button sitting on top of the date.
  const texts = all.filter((el) => el instanceof HTMLElement && el.children.length === 0 && el.innerText?.trim() && !el.closest('button, a, [role=button], input, select, textarea, label'));
  for (const t of texts) {
    const rt = visibleRect(t);
    if (!rt) continue;
    for (const c of controls) {
      if (c.contains(t) || t.contains(c) || floating(c) !== floating(t)) continue;
      const rc = visibleRect(c);
      if (!rc) continue;
      const w = Math.min(rt.right, rc.right) - Math.max(rt.left, rc.left);
      const h = Math.min(rt.bottom, rc.bottom) - Math.max(rt.top, rc.top);
      if (w > 4 && h > 4) problems.push({ kind: 'control covers text', detail: `${describe(c)} sits on ${describe(t)} by ${Math.round(w)}×${Math.round(h)}px` });
    }
  }

  return { problems, warnings };
}
