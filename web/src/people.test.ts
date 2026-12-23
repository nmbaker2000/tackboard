import { describe, expect, it } from 'vitest';
import type { Person } from '../../shared/calendar.ts';
import { addPerson, canSave, isDirty, MAX_PEOPLE, nextColor, PALETTE, removalWarning, removedPeople, toDraft, toPayload } from './people.ts';

const robin: Person = { id: 'p1', name: 'Robin', color: PALETTE[0] };
const kit: Person = { id: 'p2', name: 'Kit', color: PALETTE[1] };
const jo: Person = { id: 'p3', name: 'Jo', color: PALETTE[2] };

describe('editing people', () => {
  it('a new person gets a colour nobody has, and no id', () => {
    const draft = addPerson(toDraft([robin, kit]));
    expect(draft).toHaveLength(3);
    expect(draft[2]).toMatchObject({ name: '', color: PALETTE[2] });
    expect(draft[2].id).toBeUndefined();
    expect(draft[2].key).not.toBe(addPerson(draft)[3].key);
    // Every colour taken: go round again rather than run out.
    expect(PALETTE).toContain(nextColor(PALETTE.map((color) => ({ color }))));
  });

  it('stops at the most people the server allows', () => {
    let draft = toDraft([robin]);
    for (let i = 0; i < 20; i++) draft = addPerson(draft);
    expect(draft).toHaveLength(MAX_PEOPLE);
  });

  it('sends ids only for people who have one, and drops empty rows', () => {
    const draft = [...toDraft([robin]), { key: 'new-1', name: '  Sam ', color: '#34C759' }, { key: 'new-2', name: '  ', color: '#FF9500' }];
    expect(toPayload(draft)).toEqual([
      { id: 'p1', name: 'Robin', color: PALETTE[0] },
      { name: 'Sam', color: '#34C759' },
    ]);
  });

  it('can save once someone has a name, but not with a saved person’s name wiped', () => {
    expect(canSave([{ key: 'new-1', name: '', color: PALETTE[0] }])).toBe(false);
    expect(canSave([{ key: 'new-1', name: 'Sam', color: PALETTE[0] }])).toBe(true);
    expect(canSave([{ key: 'new-1', name: 'Sam', color: PALETTE[0] }, { key: 'new-2', name: '', color: PALETTE[1] }])).toBe(true);
    expect(canSave([{ ...toDraft([robin])[0], name: ' ' }, ...toDraft([kit])])).toBe(false);
  });

  it('knows when there is something to save', () => {
    expect(isDirty(toDraft([robin, kit]), [robin, kit])).toBe(false);
    expect(isDirty(toDraft([robin]), [robin, kit])).toBe(true);
    expect(isDirty([{ ...toDraft([robin])[0], color: PALETTE[5] }, ...toDraft([kit])], [robin, kit])).toBe(true);
    // A new empty row shows Save (disabled or not is canSave's call), so it's clear the row isn't saved.
    expect(isDirty(addPerson(toDraft([robin, kit])), [robin, kit])).toBe(true);
  });

  it('warns about who a save removes and what happens to their things', () => {
    expect(removedPeople(toDraft([robin]), [robin, kit, jo])).toEqual([kit, jo]);
    expect(removalWarning([])).toBeNull();
    expect(removalWarning([kit])).toBe('Saving removes Kit. Kit’s chores go to anyone and planned dinners lose their cook; what they’ve already done stays in the history.');
    expect(removalWarning([robin, kit, jo])).toMatch(/^Saving removes Robin, Kit and Jo\. Their chores/);
  });
});
