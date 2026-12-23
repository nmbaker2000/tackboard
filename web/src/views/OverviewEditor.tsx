import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Boundary } from '../components/Boundary.tsx';
import { Segmented } from '../components/controls.tsx';
import { PlusIcon } from '../components/icons.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { addAt, cellsOf, dropAt, droppedOff, freeCells, gridArea, moveTo, replaceWith, reshape, shapeOf, SINGLE, switchOff, type Cell, type PlacedWidget } from '../features/layout.ts';
import type { Shape, WidgetDef } from '../features/types.ts';
import { useOverviewLayout } from '../features/useOverviewLayout.ts';
import { go, HOME } from '../nav.ts';
import { useShell } from '../shell.tsx';

const QUADRANT = ['top left', 'top right', 'bottom left', 'bottom right'];
const SIZES: { value: Shape; label: string }[] = [
  { value: 'single', label: 'Single' },
  { value: 'wide', label: 'Wide' },
  { value: 'tall', label: 'Tall' },
];
/** How far a finger moves before a tap becomes a drag. */
const DRAG_PX = 10;

type Drag = { id: string; x: number; y: number; dx: number; dy: number; moving: boolean };

/**
 * Arranging the Overview, on the Overview: drag a widget to move it, tap it to resize, replace or remove it, tap a
 * gap to fill it. Every change is saved as it's made and can be undone.
 */
export function OverviewEditor() {
  const { placed: list, ready, loading, error, save } = useOverviewLayout();
  const { openSheet, closeSheets } = useShell();
  const [selected, setSelected] = useState<string | null>(null);
  const [history, setHistory] = useState<PlacedWidget[][]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);
  // Leaving (Done, or the idle return to the Overview) takes the widget list with it.
  useEffect(() => closeSheets, [closeSheets]);

  if (loading) return null;
  if (!ready) {
    return (
      <button className="empty-state panel" onClick={() => go(HOME)}>
        <span className="empty-title">Can’t arrange widgets right now</span>
        <span className="empty-sub">Tackboard can’t reach its server. Tap to go back.</span>
      </button>
    );
  }

  const shown = list.filter((p) => p.place);
  const free = freeCells(list);
  const picked = shown.find((p) => p.widget.id === selected);

  /** Saves a change. `leaving` is the widget meant to go; any other that no longer fits gets a mention. */
  const change = (next: PlacedWidget[], leaving?: string) => {
    if (next === list) return;
    const squeezed = droppedOff(list, next).filter((w) => w.id !== leaving);
    setHistory((h) => [...h, list]);
    setNotice(squeezed.length ? `${squeezed.map((w) => w.title).join(' and ')} didn’t fit, so it came off.` : null);
    void save(next);
  };
  const undo = () => {
    const last = history.at(-1);
    if (!last) return;
    setHistory(history.slice(0, -1));
    setNotice(null);
    void save(last);
  };

  const pick = (title: string, choose: (widget: WidgetDef) => void) => {
    const hidden = list.filter((p) => !p.place).map((p) => p.widget);
    openSheet((close) => (
      <WidgetPicker
        title={title}
        widgets={hidden}
        onClose={close}
        onPick={(widget) => {
          close();
          choose(widget);
        }}
      />
    ));
  };
  const add = (cell: Cell) =>
    pick('Add a Widget', (w) => {
      change(addAt(list, w.id, cell));
      setSelected(w.id);
    });
  const replace = (id: string) =>
    pick('Replace With', (w) => {
      change(replaceWith(list, id, w.id), id);
      setSelected(w.id);
    });

  /** The quadrant under a finger, if it's over the grid. */
  const cellUnder = (x: number, y: number): Cell | null => {
    const r = grid.current?.getBoundingClientRect();
    if (!r || x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
    return ((y > r.top + r.height / 2 ? 2 : 0) + (x > r.left + r.width / 2 ? 1 : 0)) as Cell;
  };
  const over = drag?.moving ? cellUnder(drag.x + drag.dx, drag.y + drag.dy) : null;
  const landing = drag && over !== null ? dropAt(list, drag.id, over).find((p) => p.widget.id === drag.id)?.place : undefined;

  const dragHandlers = (id: string) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      dragged.current = false;
      if (!e.isPrimary || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ id, x: e.clientX, y: e.clientY, dx: 0, dy: 0, moving: false });
    },
    onPointerMove: (e: PointerEvent) => {
      if (!drag || drag.id !== id || !e.isPrimary) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      setDrag({ ...drag, dx, dy, moving: drag.moving || Math.hypot(dx, dy) > DRAG_PX });
    },
    onPointerUp: (e: PointerEvent) => {
      if (!drag || !e.isPrimary) return;
      setDrag(null);
      if (!drag.moving) return;
      dragged.current = true; // the click that follows isn't a tap
      const cell = cellUnder(e.clientX, e.clientY);
      if (cell !== null) change(dropAt(list, id, cell));
    },
    onPointerCancel: () => setDrag(null),
  });

  /** Arrow keys move the focused widget, for anyone not dragging. */
  const onKeyDown = (e: KeyboardEvent, p: PlacedWidget) => {
    const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (!step) return;
    e.preventDefault();
    const cells = cellsOf(p.place!);
    const at = step[0] + step[1] < 0 ? cells[0] : cells[cells.length - 1];
    const row = (at >> 1) + step[0];
    const column = (at & 1) + step[1];
    if (row >= 0 && row < 2 && column >= 0 && column < 2) change(dropAt(list, p.widget.id, (row * 2 + column) as Cell));
  };

  const hint = free.length
    ? 'Drag a widget to move it. Tap it to change its size or remove it.'
    : 'Drag a widget to move it. Tap it to change its size, swap it for another or remove it.';

  return (
    <div className="overview-editor">
      <header className="editor-bar">
        <h1 className="title-2">Edit Widgets</h1>
        <button className="text-button" onClick={undo} disabled={!history.length}>
          Undo
        </button>
        <button className="editor-done" onClick={() => go(HOME)}>
          Done
        </button>
      </header>

      <div className="editor-grid" ref={grid}>
        {landing && <div className="editor-landing" style={gridArea(landing)} aria-hidden="true" />}
        {free.map((cell) => (
          <button key={cell} className="editor-gap" style={gridArea(SINGLE[cell])} onClick={() => add(cell)} aria-label={`Add a widget to the ${QUADRANT[cell]}`}>
            <PlusIcon size={30} strokeWidth={2.2} />
            <span>Add Widget</span>
          </button>
        ))}
        {shown.map((p) => {
          const { id, title, description, component: Widget } = p.widget;
          const moving = drag?.id === id && drag.moving;
          return (
            <div
              key={id}
              className={`panel editor-widget${p === picked ? ' selected' : ''}${moving ? ' moving' : ''}`}
              style={{ ...gridArea(p.place!), transform: moving ? `translate(${drag.dx}px, ${drag.dy}px)` : undefined }}
            >
              {/* The real widget, faded, so it's clear what's being moved. On a phone there's only room for its name. */}
              <div className="today editor-preview" inert>
                <div className={`panel widget widget-${id}`}>
                  <Boundary name={`widget ${id}`} fallback={null}>
                    <Widget shape={shapeOf(p.place!)} />
                  </Boundary>
                </div>
              </div>
              <button
                className="editor-handle"
                aria-pressed={p === picked}
                aria-label={`${title}, ${QUADRANT[cellsOf(p.place!)[0]]}, ${shapeOf(p.place!)}`}
                title={description}
                onClick={() => !dragged.current && setSelected(p === picked ? null : id)}
                onKeyDown={(e) => onKeyDown(e, p)}
                {...dragHandlers(id)}
              >
                <span className="editor-name">{title}</span>
              </button>
            </div>
          );
        })}
      </div>

      <footer className="editor-tools">
        {error || notice ? (
          <p className={`editor-hint${error ? ' danger-text' : ''}`} role="status">
            {error ? `That wasn’t saved: ${error}` : `${notice} Undo brings it back.`}
          </p>
        ) : (
          !picked && <p className="editor-hint">{hint}</p>
        )}
        {picked && (
          <div className="editor-actions">
            <Segmented<Shape> className="editor-sizes" value={shapeOf(picked.place!)} onChange={(shape) => change(moveTo(list, picked.widget.id, reshape(picked.place!, shape)))} options={SIZES} />
            <button className="text-button" onClick={() => replace(picked.widget.id)}>
              Replace
            </button>
            <button className="text-button danger-text" onClick={() => change(switchOff(list, picked.widget.id), picked.widget.id)}>
              Remove
            </button>
          </div>
        )}
      </footer>
    </div>
  );
}

function WidgetPicker({ title, widgets, onPick, onClose }: { title: string; widgets: WidgetDef[]; onPick: (widget: WidgetDef) => void; onClose: () => void }) {
  return (
    <Sheet title={title} onClose={onClose}>
      {widgets.length ? (
        <div className="group-body">
          {widgets.map((w) => (
            <button key={w.id} className="row row-button widget-row" onClick={() => onPick(w)}>
              <span className="widget-row-text">
                <span>{w.title}</span>
                {w.description && <span className="widget-row-sub">{w.description}</span>}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className="quiet">Every widget is already on the Overview.</p>
      )}
    </Sheet>
  );
}
