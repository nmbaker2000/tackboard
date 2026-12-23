// The list of people while it's being edited, in Settings → People and in first-run setup.
import type { Person } from '../../shared/calendar.ts';

// Apple system colours.
export const PALETTE = ['#007AFF', '#AF52DE', '#34C759', '#FF9500', '#FF2D55', '#30B0C7', '#5856D6', '#FF3B30', '#FFCC00', '#8E8E93'];

/** Matches the server's limit (server/people.ts). */
export const MAX_PEOPLE = 12;

/** A row in the editor. Someone new has no `id` yet: the server gives them one when the list is saved. */
export type DraftPerson = { key: string; id?: string; name: string; color: string };

export const toDraft = (people: Person[]): DraftPerson[] => people.map((p) => ({ key: p.id, ...p }));

/** The first palette colour nobody has yet, or the next one round when they're all taken. */
export function nextColor(draft: Pick<DraftPerson, 'color'>[]) {
  const used = new Set(draft.map((p) => p.color.toUpperCase()));
  return PALETTE.find((c) => !used.has(c)) ?? PALETTE[draft.length % PALETTE.length];
}

let newKey = 0;
export function addPerson(draft: DraftPerson[]): DraftPerson[] {
  if (draft.length >= MAX_PEOPLE) return draft;
  return [...draft, { key: `new-${++newKey}`, name: '', color: nextColor(draft) }];
}

/** What `PUT /people` gets: rows without a name are dropped, so a spare empty row is harmless. */
export function toPayload(draft: DraftPerson[]) {
  return draft.filter((p) => p.name.trim()).map((p) => ({ ...(p.id ? { id: p.id } : {}), name: p.name.trim(), color: p.color }));
}

/** At least one person with a name, and nobody who's already saved left without one. */
export function canSave(draft: DraftPerson[]) {
  return toPayload(draft).length > 0 && draft.every((p) => !p.id || p.name.trim());
}

export function isDirty(draft: DraftPerson[], people: Person[]) {
  return JSON.stringify(toPayload(draft)) !== JSON.stringify(people) || draft.some((p) => !p.id && !p.name.trim());
}

/** The saved people a draft would remove. */
export function removedPeople(draft: DraftPerson[], people: Person[]) {
  const kept = new Set(draft.map((p) => p.id));
  return people.filter((p) => !kept.has(p.id));
}

/** "Sam", "Sam and Alex", "Sam, Alex and Jo". */
export function nameList(names: string[]) {
  return names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** What Settings says before a save that removes someone, so it isn't a surprise. */
export function removalWarning(removed: Person[]) {
  if (!removed.length) return null;
  const who = nameList(removed.map((p) => p.name));
  const their = removed.length > 1 ? 'Their' : `${removed[0].name}’s`;
  return `Saving removes ${who}. ${their} chores go to anyone and planned dinners lose their cook; what they’ve already done stays in the history.`;
}
