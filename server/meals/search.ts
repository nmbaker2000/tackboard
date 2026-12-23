// Recipe search: the AI (Claude, unless another is set up) searches the web for "quick chicken dinner, no mushrooms" and returns a few
// recipe links. It's passed in, so tests use a fake.
import type { RecipeOption } from '../../shared/mealSearch.ts';
import { ai, type AskJson } from '../ai/index.ts';
import type { Validator } from '../claude/index.ts';

export const MAX_OPTIONS = 5;

/** Claude's answer: an array of `{ name, url, why }`, or `{ options: [...] }`. Throws with a message Claude can act on. */
export const validateSearchOptions: Validator<RecipeOption[]> = (v) => {
  const list = Array.isArray(v) ? v : v && typeof v === 'object' && Array.isArray((v as { options?: unknown }).options) ? (v as { options: unknown[] }).options : null;
  if (!list) throw new Error('Expected a JSON array of { "name", "url", "why" } objects.');
  const seen = new Set<string>();
  const options: RecipeOption[] = [];
  list.forEach((item, n) => {
    const o = (item ?? {}) as Record<string, unknown>;
    const name = typeof o.name === 'string' ? o.name.trim() : '';
    const why = typeof o.why === 'string' ? o.why.trim() : '';
    if (!name) throw new Error(`Option ${n + 1} has no "name".`);
    if (!why) throw new Error(`Option ${n + 1} ("${name}") has no "why".`);
    let url: URL;
    try {
      url = new URL(typeof o.url === 'string' ? o.url.trim() : '');
    } catch {
      throw new Error(`Option ${n + 1} ("${name}") needs a full "url" to the recipe page.`);
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error(`Option ${n + 1} ("${name}") has a "url" that isn't a web page.`);
    if (seen.has(url.href)) return;
    seen.add(url.href);
    options.push({ name, url: url.href, why });
  });
  return options.slice(0, MAX_OPTIONS);
};

export function searchPrompt(query: string, existing: string[]): string {
  const known = existing.length
    ? `The family already has these recipes saved, so don't suggest them or close copies of them:\n${existing.map((name) => `- ${name}`).join('\n')}`
    : 'The family has no recipes saved yet.';
  return [
    'Find dinner recipes online for a family meal planner. Use web search, and open pages if you need to check them.',
    `What they asked for: ${JSON.stringify(query)}`,
    'Keep to every part of that request: ingredients to include or leave out, time limits, diet and style.',
    'Prefer real recipe pages from recipe sites and food blogs that carry schema.org Recipe data (JSON-LD), so the recipe can be imported. Avoid videos, forums, listicles, search pages and paywalled sites. Link to the recipe itself, not a collection.',
    known,
    `Return 3 to ${MAX_OPTIONS} different options as a JSON array of objects: {"name": the recipe's title, "url": the recipe page's full URL, "why": one short sentence on why it fits the request}.`,
    'If nothing fits, return an empty array.',
  ].join('\n\n');
}

export type SearchOptions = {
  /** Claude queue label, unique per search so its place in the queue can be found. */
  label?: string;
  /** Names of recipes already in the catalogue. */
  existing?: string[];
};

export type RecipeSearch = (query: string, options?: SearchOptions) => Promise<RecipeOption[]>;

const comparable = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function createRecipeSearch({ askJson = ai.askJson }: { askJson?: AskJson } = {}): RecipeSearch {
  return async (query, { label, existing = [] } = {}) => {
    const options = await askJson(searchPrompt(query, existing), validateSearchOptions, {
      label,
      // Checked against `claude --help` (2.1.307): --allowedTools takes built-in tool names.
      allowedTools: ['WebSearch', 'WebFetch'],
      maxTurns: 15,
      timeoutMs: 180_000,
    });
    // Claude was asked to skip these; drop any it suggested anyway.
    const known = new Set(existing.map(comparable));
    return options.filter((o) => !known.has(comparable(o.name)));
  };
}
