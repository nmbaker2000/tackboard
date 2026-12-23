// Recipe import: fetch the page, map its JSON-LD Recipe if it has one, otherwise (and always for
// TikTok, Instagram and YouTube) ask the AI (Claude, unless another is set up). The fetch and the AI are passed in, so tests use fakes.
import { INGREDIENT_CATEGORIES, type Ingredient, type IngredientCategory, type Recipe } from '../../shared/meals.ts';
import type { ImportedRecipe } from '../../shared/mealImport.ts';
import { ai, type AskJson } from '../ai/index.ts';
import type { Validator } from '../claude/index.ts';
import { guessCategory, normaliseAmount, parseIngredientLine, singularize } from './ingredients.ts';
import { findJsonLdRecipe, isVideoUrl, mapJsonLdRecipe, pageText, type PageRecipe, type PageText } from './importPage.ts';

export type FetchedPage = { url: string; status: number; html: string };
export type FetchPage = (url: string) => Promise<FetchedPage>;

/** Shown in the waiting state: `claude` means it's in (or waiting for) the AI's queue. */
export type ImportPhase = 'fetching' | 'reading' | 'claude';

export type ImportOptions = {
  /** Claude queue label, unique per import so its place in the queue can be found. */
  label?: string;
  onPhase?: (phase: ImportPhase) => void;
};

/** Something the family should read ("That page has no recipe"), unlike a crash. */
export class ImportError extends Error {}

const MAX_HTML = 3_000_000;
// An honest user agent: bot walls (Cloudflare) block a request that claims to be a browser but doesn't
// act like one, while several recipe sites let a plainly named fetcher through.
const HEADERS = {
  'user-agent': 'Mozilla/5.0 (compatible; TackboardRecipeImport/1.0)',
  accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'accept-language': 'en-US,en;q=0.9',
};

export const fetchPageWithNode: FetchPage = async (url) => {
  const res = await fetch(url, { headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
  const html = (await res.text()).slice(0, MAX_HTML);
  return { url: res.url || url, status: res.status, html };
};

export function checkUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) throw new ImportError('Paste a link to a recipe.');
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ImportError('That isn’t a link. It should start with https://');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new ImportError('That isn’t a link. It should start with https://');
  return url.toString();
}

const CATEGORY_LIST = INGREDIENT_CATEGORIES.join(', ');
const UNIT_RULES = 'Convert volumes to ml and weights to g ("1 1/2 cups" → 355 ml, "1 lb" → 454 g). Whole things use unit "count"; units like clove, can, bunch, pinch stay as the singular word. A range takes the larger number. "To taste" lines have no quantity or unit.';
const ITEM_RULES = `"item" is what you'd buy, lowercase and singular, without prep words ("2 cups diced yellow onions" → "yellow onion"). "category" is one of: ${CATEGORY_LIST}.`;

type ClaudeIngredient = { raw: string; quantity?: number; unit?: string; item: string; category?: string };
type ClaudeRecipe = { name: string; servings?: number; ingredients: ClaudeIngredient[]; steps: string[]; tags: string[]; notes?: string; sourceUrl?: string };

const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const optNumber = (v: unknown, where: string) => {
  if (v == null) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${where} must be a number or null.`);
  return v;
};
const optString = (v: unknown, where: string) => {
  if (v == null || v === '') return undefined;
  if (typeof v !== 'string') throw new Error(`${where} must be a string or null.`);
  return v;
};
const stringList = (v: unknown, where: string) => {
  if (v == null) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new Error(`${where} must be a list of strings.`);
  return v as string[];
};

function claudeIngredient(v: unknown, n: number, rawFallback?: string): ClaudeIngredient {
  const where = `ingredients[${n}]`;
  if (!isObj(v)) throw new Error(`${where} must be an object.`);
  const item = optString(v.item, `${where}.item`);
  if (!item) throw new Error(`${where}.item is required.`);
  const raw = optString(v.raw, `${where}.raw`) ?? rawFallback ?? item;
  return { raw, item, quantity: optNumber(v.quantity, `${where}.quantity`), unit: optString(v.unit, `${where}.unit`), category: optString(v.category, `${where}.category`) };
}

/** Claude's answer for a whole recipe, or `{ error }` when the page has none. */
export const validateClaudeRecipe: Validator<ClaudeRecipe | { error: string }> = (v) => {
  if (!isObj(v)) throw new Error('Reply with a JSON object.');
  if (typeof v.error === 'string' && v.error.trim()) return { error: v.error.trim() };
  const name = optString(v.name, 'name');
  if (!name) throw new Error('"name" is required.');
  if (!Array.isArray(v.ingredients)) throw new Error('"ingredients" must be a list (it can be empty).');
  return {
    name,
    servings: optNumber(v.servings, 'servings'),
    ingredients: v.ingredients.map((x, n) => claudeIngredient(x, n)),
    steps: stringList(v.steps, 'steps'),
    tags: stringList(v.tags, 'tags'),
    notes: optString(v.notes, 'notes'),
    sourceUrl: optString(v.sourceUrl, 'sourceUrl'),
  };
};

/** Claude's answer for ingredient lines the parser couldn't read: one object per line, same order. */
export function validateClaudeLines(lines: string[]): Validator<ClaudeIngredient[]> {
  return (v) => {
    if (!Array.isArray(v)) throw new Error('Reply with a JSON array.');
    if (v.length !== lines.length) throw new Error(`Give exactly ${lines.length} objects, one per line, in order.`);
    return v.map((x, n) => claudeIngredient(x, n, lines[n]));
  };
}

const CATEGORIES = new Set<string>(INGREDIENT_CATEGORIES);
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** Claude's version of a line, made to fit the stored shape. */
function fromClaude(line: ClaudeIngredient): Ingredient | null {
  const item = clip(singularize(line.item.toLowerCase().replace(/\s+/g, ' ').trim()), 120);
  if (!item) return null;
  const quantity = line.quantity != null && line.quantity > 0 && line.quantity <= 100_000 ? line.quantity : undefined;
  const amount = normaliseAmount(quantity, line.unit);
  const category = CATEGORIES.has(line.category ?? '') ? (line.category as IngredientCategory) : guessCategory(item, amount.unit);
  return { raw: clip(line.raw.trim() || item, 300), ...amount, item, category };
}

/** Used when neither the parser nor Claude made sense of a line: keep it whole, so nothing is lost. */
const asWritten = (raw: string): Ingredient => {
  const item = clip(raw.toLowerCase().replace(/\s+/g, ' ').trim(), 120);
  return { raw: clip(raw, 300), item, category: guessCategory(item) };
};

function pagePrompt(url: string, video: boolean, text: PageText | null, canOpenPages: boolean) {
  const parts = [
    `Turn this ${video ? 'video post' : 'web page'} into a dinner recipe for a family's recipe catalogue.`,
    `Link: ${url}`,
  ];
  if (!text) parts.push("The page couldn't be downloaded. You may use WebFetch on that link (and only that link) to read it.");
  else {
    if (text.title) parts.push(`Title: ${text.title}`);
    if (text.description) parts.push(`Description: ${text.description}`);
    if (text.caption) parts.push(`${video ? 'Caption / video description' : 'Caption'}:\n${text.caption}`);
    if (text.body) parts.push(`Page text:\n${text.body.slice(0, video ? 4000 : 15_000)}`);
    if (canOpenPages) parts.push('If that text is cut short and the recipe must be on the page, you may use WebFetch on the link (and only that link).');
  }
  parts.push(
    `Reply with a JSON object: {"name": string, "servings": number or null, "ingredients": [{"raw": the line as written, "quantity": number or null, "unit": string or null, "item": string, "category": string}], "steps": [string], "tags": [string], "notes": string or null, "sourceUrl": string or null}.`,
    UNIT_RULES,
    ITEM_RULES,
    'Only use what the page says. Never invent ingredients or amounts. If a video names the dish but doesn’t list the ingredients, list the ones it mentions, and say in "notes" that the rest are in the video.',
    '"tags" are a few short words like "chicken", "pasta", "quick". "sourceUrl" is a separate recipe page the caption links to, or null.',
    'If there is no recipe here at all, reply {"error": "a short reason for the family"}.',
  );
  return parts.join('\n\n');
}

function linesPrompt(lines: string[]) {
  return [
    'Parse these recipe ingredient lines. Reply with a JSON array holding one object per line, in the same order:',
    '{"raw": the line, "quantity": number or null, "unit": string or null, "item": string, "category": string}.',
    UNIT_RULES,
    ITEM_RULES,
    'Lines:',
    ...lines.map((l, n) => `${n + 1}. ${l}`),
  ].join('\n');
}

function draft(base: { name: string; servings?: number; steps: string[]; tags: string[]; imageUrl?: string; notes?: string }, ingredients: Ingredient[], links: { sourceUrl?: string; videoUrl?: string }, parsedFrom: ImportedRecipe['parsedFrom']): ImportedRecipe {
  const servings = base.servings != null && Number.isInteger(base.servings) && base.servings >= 1 && base.servings <= 100 ? base.servings : undefined;
  const httpUrl = (u?: string) => (u && /^https?:\/\//i.test(u) && u.length <= 2000 ? u : undefined);
  const imageUrl = httpUrl(base.imageUrl);
  const sourceUrl = httpUrl(links.sourceUrl);
  const videoUrl = httpUrl(links.videoUrl);
  const notes = base.notes?.trim() ? clip(base.notes.trim(), 5000) : undefined;
  return {
    name: clip(base.name.trim() || 'Imported recipe', 120),
    ingredients: ingredients.slice(0, 100),
    steps: base.steps.map((s) => s.trim()).filter(Boolean).slice(0, 100).map((s) => clip(s, 2000)),
    tags: [...new Set(base.tags.map((t) => t.trim().toLowerCase()).filter((t) => t && t.length <= 40))].slice(0, 30),
    parsedFrom,
    ...(servings != null ? { servings } : {}),
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(videoUrl ? { videoUrl } : {}),
    ...(imageUrl ? { imageUrl } : {}),
    ...(notes ? { notes } : {}),
  };
}

/** A re-imported draft for a saved recipe: the family's notes, tags and other link stay. */
export function mergeReimport(saved: Recipe, imported: ImportedRecipe): ImportedRecipe {
  const imageUrl = imported.imageUrl ?? saved.imageUrl;
  const sourceUrl = imported.sourceUrl ?? saved.sourceUrl;
  const videoUrl = imported.videoUrl ?? saved.videoUrl;
  const notes = saved.notes ?? imported.notes;
  return {
    ...imported,
    tags: [...new Set([...saved.tags, ...imported.tags])].slice(0, 30),
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(videoUrl ? { videoUrl } : {}),
    ...(imageUrl ? { imageUrl } : {}),
    ...(notes ? { notes } : {}),
  };
}

export type RecipeImporter = (url: string, options?: ImportOptions) => Promise<ImportedRecipe>;

export function createRecipeImporter({ fetchPage = fetchPageWithNode, askJson = ai.askJson, canOpenPages = ai.canOpenPages }: { fetchPage?: FetchPage; askJson?: AskJson; canOpenPages?: boolean } = {}): RecipeImporter {
  /** Parser first; the lines it can't read go to Claude in one call, and stay as written if that fails. */
  async function parseLines(lines: string[], options: ImportOptions): Promise<Ingredient[]> {
    const parsed = lines.map((l) => parseIngredientLine(l));
    const missing = lines.filter((_, n) => !parsed[n]);
    if (!missing.length) return parsed as Ingredient[];
    let fromLines: (Ingredient | null)[] = [];
    try {
      options.onPhase?.('claude');
      const answer = await askJson(linesPrompt(missing), validateClaudeLines(missing), { label: options.label, timeoutMs: 90_000, maxTurns: 2 });
      fromLines = answer.map(fromClaude);
    } catch (error) {
      console.warn('[meals] the AI could not parse ingredient lines:', (error as Error).message);
    }
    let next = 0;
    return parsed.map((p, n) => {
      if (p) return p;
      const claude = fromLines[next++];
      return claude ?? asWritten(lines[n]);
    });
  }

  async function fetchOrNull(url: string): Promise<FetchedPage | null> {
    try {
      const page = await fetchPage(url);
      return page.status >= 200 && page.status < 300 && page.html ? page : null;
    } catch {
      return null;
    }
  }

  return async function importRecipe(rawUrl, options = {}) {
    const url = checkUrl(rawUrl);
    options.onPhase?.('fetching');
    const page = await fetchOrNull(url);
    const finalUrl = page?.url ?? url;
    const video = isVideoUrl(url) || isVideoUrl(finalUrl);

    options.onPhase?.('reading');
    const ld = page && !video ? findJsonLdRecipe(page.html) : null;
    if (ld) {
      const recipe: PageRecipe = mapJsonLdRecipe(ld);
      if (recipe.name || recipe.ingredientLines.length) {
        const ingredients = await parseLines(recipe.ingredientLines, options);
        return draft(recipe, ingredients, { sourceUrl: finalUrl }, 'jsonld');
      }
    }

    if (!page && !video && canOpenPages) {
      // Keep going: Claude can try the link itself, but a page that won't load usually means a typo.
      console.warn(`[meals] couldn't fetch ${url}; asking Claude to try`);
    }
    let text = page ? pageText(page.html, finalUrl) : null;
    if (video && /tiktok\.com$/i.test(new URL(finalUrl).hostname) && !text?.caption) {
      // TikTok's oEmbed gives the caption even when the page itself is a bot wall.
      const embed = await fetchOrNull(`https://www.tiktok.com/oembed?url=${encodeURIComponent(finalUrl)}`);
      try {
        const title = embed ? (JSON.parse(embed.html) as { title?: unknown }).title : undefined;
        if (typeof title === 'string' && title.trim()) text = { ...(text ?? { body: '' }), caption: title.trim() };
      } catch {
        /* no caption from oEmbed either */
      }
    }

    // Nothing to read, and an AI that can't open the link would only make a recipe up.
    if (!text && !canOpenPages) throw new ImportError('That page couldn’t be loaded. Check the link, or add the recipe by hand.');

    options.onPhase?.('claude');
    const answer = await askJson(pagePrompt(finalUrl, video, text, canOpenPages), validateClaudeRecipe, {
      label: options.label,
      allowedTools: ['WebFetch'],
      maxTurns: 6,
      timeoutMs: 180_000,
    });
    if ('error' in answer) throw new ImportError(`No recipe found: ${answer.error}`);
    const ingredients = answer.ingredients.map((line) => {
      // Our parser wins when it read an amount (or Claude didn't either); "juice from half a lemon" is Claude's.
      const parsed = parseIngredientLine(line.raw);
      if (parsed && (parsed.quantity != null || line.quantity == null)) {
        // The word lists only guess the aisle; Claude's category is better than "other".
        const category = parsed.category === 'other' && CATEGORIES.has(line.category ?? '') ? (line.category as IngredientCategory) : parsed.category;
        return { ...parsed, category };
      }
      return fromClaude(line) ?? parsed ?? asWritten(line.raw);
    });
    const links = video ? { videoUrl: url, sourceUrl: answer.sourceUrl } : { sourceUrl: finalUrl };
    return draft(answer, ingredients, links, 'claude');
  };
}
