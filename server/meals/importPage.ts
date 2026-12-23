// Reading a fetched recipe page: the schema.org Recipe in its JSON-LD when there is one, and
// otherwise the text (title, description, caption, body) to hand to Claude. Pure, no network.

const VIDEO_HOSTS = ['tiktok.com', 'instagram.com', 'youtube.com', 'youtu.be'];

/** TikTok, Instagram and YouTube: the link is saved as the video, and Claude reads the caption. */
export function isVideoUrl(url: string) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return VIDEO_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', frac12: '½', frac14: '¼', frac34: '¾', deg: '°', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };

export function decodeEntities(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/** Plain text from an HTML fragment (JSON-LD strings often hold `<p>` or `&amp;`). */
export function cleanText(html: string) {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t ]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

const oneLine = (text: string) => cleanText(text).replace(/\s+/g, ' ');

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function hasType(node: Json, type: string) {
  const t = node['@type'];
  return t === type || (Array.isArray(t) && t.includes(type));
}

/** Every JSON-LD block's parsed value. Broken blocks are skipped. */
export function jsonLdBlocks(html: string): unknown[] {
  const blocks: unknown[] = [];
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    const text = m[1].trim().replace(/^<!\[CDATA\[|\]\]>$/g, '');
    try {
      blocks.push(JSON.parse(text));
    } catch {
      // Some sites leave raw newlines inside strings; one more try with them flattened.
      try {
        blocks.push(JSON.parse(text.replace(/[\r\n\t]+/g, ' ')));
      } catch {
        /* not readable: ignore it */
      }
    }
  }
  return blocks;
}

/** The first schema.org Recipe in the page's JSON-LD, looking inside arrays, `@graph` and `mainEntity`. */
export function findJsonLdRecipe(html: string): Json | null {
  const search = (node: unknown, depth: number): Json | null => {
    if (depth > 6) return null;
    if (Array.isArray(node)) {
      for (const child of node) {
        const found = search(child, depth + 1);
        if (found) return found;
      }
      return null;
    }
    if (!isObject(node)) return null;
    if (hasType(node, 'Recipe')) return node;
    for (const key of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item']) {
      const found = search(node[key], depth + 1);
      if (found) return found;
    }
    return null;
  };
  for (const block of jsonLdBlocks(html)) {
    const found = search(block, 0);
    if (found) return found;
  }
  return null;
}

/** What a JSON-LD Recipe gives us, before the ingredient lines are parsed. */
export type PageRecipe = {
  name: string;
  servings?: number;
  ingredientLines: string[];
  steps: string[];
  imageUrl?: string;
  tags: string[];
};

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(strings) : typeof v === 'string' ? [v] : typeof v === 'number' ? [String(v)] : []);

function firstUrl(v: unknown): string | undefined {
  if (typeof v === 'string') return /^https?:\/\//i.test(v) ? v : undefined;
  if (Array.isArray(v)) {
    for (const x of v) {
      const url = firstUrl(x);
      if (url) return url;
    }
    return undefined;
  }
  if (isObject(v)) return firstUrl(v.url ?? v.contentUrl ?? v['@id']);
  return undefined;
}

/** "4", "4 servings", "Serves 4-6", ["4", "4 servings"] → 4. */
export function servingsFrom(v: unknown): number | undefined {
  for (const text of strings(v)) {
    const m = /(\d+)/.exec(text);
    const n = m ? Number(m[1]) : NaN;
    if (Number.isInteger(n) && n >= 1 && n <= 100) return n;
  }
  return undefined;
}

/** recipeInstructions: a string, a list of strings, HowToSteps, or HowToSections of steps. */
export function stepsFrom(v: unknown): string[] {
  if (typeof v === 'string') {
    const text = cleanText(v);
    const lines = text.split(/\n+/).map((s) => s.replace(/^\d+[.)]\s*/, '').trim()).filter(Boolean);
    return lines.length > 1 ? lines : text ? [text] : [];
  }
  if (Array.isArray(v)) return v.flatMap(stepsFrom);
  if (isObject(v)) {
    if (hasType(v, 'HowToSection') || Array.isArray(v.itemListElement)) return stepsFrom(v.itemListElement);
    return stepsFrom(v.text ?? v.name ?? v.description);
  }
  return [];
}

function tagsFrom(recipe: Json): string[] {
  const tags = [...strings(recipe.recipeCategory), ...strings(recipe.recipeCuisine)]
    .flatMap((t) => t.split(','))
    .map((t) => oneLine(t).toLowerCase())
    .filter((t) => t && t.length <= 40);
  return [...new Set(tags)].slice(0, 10);
}

export function mapJsonLdRecipe(recipe: Json): PageRecipe {
  const servings = servingsFrom(recipe.recipeYield ?? recipe.yield);
  const imageUrl = firstUrl(recipe.image ?? recipe.thumbnailUrl);
  return {
    name: oneLine(strings(recipe.name)[0] ?? '') || oneLine(strings(recipe.headline)[0] ?? ''),
    ingredientLines: strings(recipe.recipeIngredient ?? recipe.ingredients).map(oneLine).filter(Boolean),
    steps: stepsFrom(recipe.recipeInstructions),
    tags: tagsFrom(recipe),
    ...(servings != null ? { servings } : {}),
    ...(imageUrl ? { imageUrl } : {}),
  };
}

function metaContent(html: string, name: string): string | undefined {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = /\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (key?.toLowerCase() !== name) continue;
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const value = content && oneLine(content[1] ?? content[2] ?? '');
    if (value) return value;
  }
  return undefined;
}

/** A JSON string value embedded in the page's scripts (`"shortDescription":"…"`), decoded. */
function embeddedString(html: string, key: string): string | undefined {
  const m = new RegExp(`"${key}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")`).exec(html);
  if (!m) return undefined;
  try {
    const value = JSON.parse(m[1]) as string;
    return value.trim() || undefined;
  } catch {
    return undefined;
  }
}

/** What a page says, for Claude: title, description, the video caption, then the body text. */
export type PageText = { title?: string; description?: string; caption?: string; body: string };

const MAX_BODY = 15_000;

export function pageText(html: string, url: string): PageText {
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const title = metaContent(html, 'og:title') ?? (titleTag ? oneLine(titleTag) || undefined : undefined);
  const description = metaContent(html, 'og:description') ?? metaContent(html, 'description');
  let caption: string | undefined;
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    /* keep going without it */
  }
  // The full caption lives in the page's data, not its meta tags (those are cut short).
  if (/youtube\.com$|youtu\.be$/.test(host)) caption = embeddedString(html, 'shortDescription');
  else if (/tiktok\.com$/.test(host)) caption = embeddedString(html, 'desc');
  else if (/instagram\.com$/.test(host)) caption = embeddedString(html, 'caption') ?? embeddedString(html, 'text');

  const body = cleanText(
    html
      .replace(/<(script|style|noscript|svg|nav|header|footer|form|iframe|template)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, '\n'),
  ).slice(0, MAX_BODY);
  return { ...(title ? { title } : {}), ...(description ? { description } : {}), ...(caption ? { caption } : {}), body };
}
