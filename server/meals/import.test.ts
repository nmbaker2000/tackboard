import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Recipe } from '../../shared/meals.ts';
import type { AskJson } from '../ai/index.ts';
import { ClaudeError, type Validator } from '../claude/index.ts';
import { createRecipeImporter, ImportError, mergeReimport, type FetchPage, type ImportPhase } from './import.ts';
import { findJsonLdRecipe, isVideoUrl, mapJsonLdRecipe, pageText, servingsFrom, stepsFrom } from './importPage.ts';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const JSONLD = fixture('jsonld-recipe.html');
const NO_JSONLD = fixture('no-jsonld.html');
const TIKTOK = fixture('tiktok.html');

/** A fetch that serves fixtures by URL and never touches the network. */
function fakeFetch(pages: Record<string, { html: string; status?: number; url?: string }>) {
  return vi.fn<FetchPage>(async (url) => {
    const page = pages[url];
    if (!page) throw new Error(`no fixture for ${url}`);
    return { url: page.url ?? url, status: page.status ?? 200, html: page.html };
  });
}

/** A Claude that answers each call with the next reply, after running the real validator on it. */
function fakeClaude(...replies: unknown[]) {
  const calls: { prompt: string; options: unknown }[] = [];
  const ask = vi.fn(async (prompt: string, validate: Validator<unknown>, options?: unknown) => {
    calls.push({ prompt, options });
    if (!replies.length) throw new Error('Claude was not expected to be called');
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return validate(reply);
  }) as unknown as AskJson;
  return { ask, calls };
}

describe('JSON-LD pages', () => {
  it('finds the Recipe inside a @graph and maps it', () => {
    const ld = findJsonLdRecipe(JSONLD);
    expect(ld).not.toBeNull();
    const recipe = mapJsonLdRecipe(ld!);
    expect(recipe).toMatchObject({
      name: 'Weeknight Chicken Tikka Masala',
      servings: 4,
      imageUrl: 'https://example.com/img/tikka-1x1.jpg',
      tags: ['dinner', 'main course', 'indian'],
      steps: [
        'Mix the yogurt with 1 tablespoon garam masala and stir in the chicken.',
        'Brown the chicken in a large skillet & set it aside.',
        'Soften the onion and garlic, add the tomato sauce and the rest of the garam masala, then the cream and chicken.',
      ],
    });
    expect(recipe.ingredientLines).toHaveLength(10);
    expect(recipe.ingredientLines[6]).toBe('½ cup heavy cream');
  });

  it('finds a Recipe in a top-level array or with a list of types', () => {
    const html = `<script type="application/ld+json">[{"@type":"Organization"},{"@type":["Recipe","NewsArticle"],"name":"Soup","recipeIngredient":"1 cup stock"}]</script>`;
    expect(mapJsonLdRecipe(findJsonLdRecipe(html)!)).toMatchObject({ name: 'Soup', ingredientLines: ['1 cup stock'] });
  });

  it('skips pages whose JSON-LD has no Recipe, and broken blocks', () => {
    expect(findJsonLdRecipe(NO_JSONLD)).toBeNull();
    expect(findJsonLdRecipe('<script type="application/ld+json">{not json</script>')).toBeNull();
  });

  it('reads yields and instruction shapes', () => {
    expect(servingsFrom('Serves 6-8')).toBe(6);
    expect(servingsFrom(4)).toBe(4);
    expect(servingsFrom('a crowd')).toBeUndefined();
    expect(stepsFrom('1. Boil water.\n2. Add pasta.')).toEqual(['Boil water.', 'Add pasta.']);
    expect(stepsFrom(['Chop.', { '@type': 'HowToStep', name: 'Fry.' }])).toEqual(['Chop.', 'Fry.']);
  });
});

describe('page text for Claude', () => {
  it('keeps the title, description and body, and drops scripts, styles, nav and footer', () => {
    const text = pageText(NO_JSONLD, 'https://blog.example.com/sausage');
    expect(text.title).toBe("Grandma's Sheet Pan Sausage & Peppers | A Little Blog");
    expect(text.description).toBe('The easiest Sunday dinner. One pan, thirty minutes.');
    expect(text.body).toContain('1 lb Italian sausage links');
    expect(text.body).toContain('Heat the oven to 425°F.');
    expect(text.body).not.toMatch(/dataLayer|font-family|Subscribe|About/);
  });

  it('pulls the full TikTok caption out of the page data', () => {
    expect(pageText(TIKTOK, 'https://www.tiktok.com/@cook/video/7300000000000000000').caption).toBe(
      'Crispy gnocchi traybake 🍅 1 lb gnocchi, 1 pint cherry tomatoes, 2 tbsp olive oil, a ball of mozzarella. Roast 25 min at 425F. #dinner #easyrecipe',
    );
  });

  it('knows the video sites', () => {
    expect(isVideoUrl('https://www.tiktok.com/@cook/video/1')).toBe(true);
    expect(isVideoUrl('https://vm.tiktok.com/ZM123/')).toBe(true);
    expect(isVideoUrl('https://youtu.be/abc')).toBe(true);
    expect(isVideoUrl('https://www.instagram.com/reel/abc/')).toBe(true);
    expect(isVideoUrl('https://www.allrecipes.com/recipe/1')).toBe(false);
    expect(isVideoUrl('https://nottiktok.com/x')).toBe(false);
  });
});

describe('importing a recipe', () => {
  it('maps a JSON-LD page without asking Claude about the recipe, only about the line the parser could not read', async () => {
    const url = 'https://example.com/tikka-masala/';
    const fetchPage = fakeFetch({ [url]: { html: JSONLD } });
    const claude = fakeClaude([{ raw: 'Splash of hot sauce', quantity: 1, unit: 'splash', item: 'Hot Sauces', category: 'pantry' }]);
    const phases: ImportPhase[] = [];
    const draft = await createRecipeImporter({ fetchPage, askJson: claude.ask })(url, { onPhase: (p) => phases.push(p) });

    expect(draft).toMatchObject({ name: 'Weeknight Chicken Tikka Masala', servings: 4, sourceUrl: url, parsedFrom: 'jsonld', imageUrl: 'https://example.com/img/tikka-1x1.jpg' });
    expect(draft.videoUrl).toBeUndefined();
    expect(draft.ingredients.slice(0, 4)).toEqual([
      { raw: '1 1/2 lbs boneless skinless chicken thighs, cut into bite-size pieces', quantity: 680, unit: 'g', item: 'chicken thigh', category: 'meat' },
      { raw: '1 cup plain yogurt', quantity: 237, unit: 'ml', item: 'plain yogurt', category: 'dairy' },
      { raw: '2 tablespoons garam masala, divided', quantity: 30, unit: 'ml', item: 'garam masala', category: 'pantry' },
      { raw: '1 1/2 cups diced yellow onion', quantity: 355, unit: 'ml', item: 'yellow onion', category: 'produce' },
    ]);
    expect(draft.ingredients[7]).toEqual({ raw: 'Kosher salt to taste', item: 'kosher salt', category: 'pantry' });
    // The one line the parser gave up on came from Claude, in its own wording.
    expect(draft.ingredients[9]).toEqual({ raw: 'Splash of hot sauce', quantity: 1, unit: 'splash', item: 'hot sauce', category: 'pantry' });
    expect(claude.calls).toHaveLength(1);
    expect(claude.calls[0].prompt).toContain('1. Splash of whatever hot sauce');
    expect(phases).toEqual(['fetching', 'reading', 'claude']);
  });

  it('keeps a line as written when Claude fails on it', async () => {
    const url = 'https://example.com/tikka-masala/';
    const claude = fakeClaude(new ClaudeError('timeout', 'slow'));
    const draft = await createRecipeImporter({ fetchPage: fakeFetch({ [url]: { html: JSONLD } }), askJson: claude.ask })(url);
    expect(draft.parsedFrom).toBe('jsonld');
    expect(draft.ingredients[9].raw).toMatch(/^Splash of whatever hot sauce/);
    expect(draft.ingredients[9].quantity).toBeUndefined();
  });

  it('sends a page without JSON-LD to Claude with its text, and parses the lines Claude lists', async () => {
    const url = 'https://blog.example.com/sausage';
    const claude = fakeClaude({
      name: 'Sheet Pan Sausage & Peppers',
      servings: null,
      ingredients: [
        { raw: '1 lb Italian sausage links', quantity: 1, unit: 'lb', item: 'italian sausage', category: 'meat' },
        { raw: 'a good glug of the nice olive oil from the cupboard by the stove, the green bottle', quantity: 2, unit: 'tbsp', item: 'Olive Oils', category: 'pantry' },
      ],
      steps: ['Heat the oven to 425°F.', 'Roast for 25 minutes.'],
      tags: ['Sausage', 'sheet pan'],
      notes: null,
      sourceUrl: null,
    });
    const draft = await createRecipeImporter({ fetchPage: fakeFetch({ [url]: { html: NO_JSONLD } }), askJson: claude.ask })(url);

    expect(claude.calls).toHaveLength(1);
    expect(claude.calls[0].prompt).toContain(`Link: ${url}`);
    expect(claude.calls[0].prompt).toContain('2 bell peppers, sliced');
    expect(claude.calls[0].options).toMatchObject({ allowedTools: ['WebFetch'] });
    expect(draft).toEqual({
      name: 'Sheet Pan Sausage & Peppers',
      sourceUrl: url,
      parsedFrom: 'claude',
      tags: ['sausage', 'sheet pan'],
      steps: ['Heat the oven to 425°F.', 'Roast for 25 minutes.'],
      ingredients: [
        // Our parser read this line, so its result wins over Claude's.
        { raw: '1 lb Italian sausage links', quantity: 454, unit: 'g', item: 'italian sausage link', category: 'meat' },
        // It couldn't read this one: Claude's parse, normalised.
        { raw: 'a good glug of the nice olive oil from the cupboard by the stove, the green bottle', quantity: 30, unit: 'ml', item: 'olive oil', category: 'pantry' },
      ],
    });
  });

  it('saves a TikTok link as the video and gives Claude the caption', async () => {
    const url = 'https://www.tiktok.com/@cook/video/7300000000000000000';
    const claude = fakeClaude({
      name: 'Crispy Gnocchi Traybake',
      servings: 4,
      ingredients: [
        { raw: '1 lb gnocchi', quantity: 1, unit: 'lb', item: 'gnocchi', category: 'pantry' },
        { raw: 'juice from half a lemon', quantity: 0.5, unit: null, item: 'lemon', category: 'produce' },
      ],
      steps: ['Roast 25 min at 425F.'],
      tags: [],
      notes: null,
      sourceUrl: null,
    });
    const draft = await createRecipeImporter({ fetchPage: fakeFetch({ [url]: { html: TIKTOK } }), askJson: claude.ask })(url);
    expect(claude.calls[0].prompt).toContain('Caption / video description:\nCrispy gnocchi traybake 🍅 1 lb gnocchi');
    expect(draft).toMatchObject({ name: 'Crispy Gnocchi Traybake', videoUrl: url, parsedFrom: 'claude', servings: 4 });
    expect(draft.sourceUrl).toBeUndefined();
    // The parser found no amount in the second line, so Claude's reading is kept.
    expect(draft.ingredients).toEqual([
      { raw: '1 lb gnocchi', quantity: 454, unit: 'g', item: 'gnocchi', category: 'pantry' },
      { raw: 'juice from half a lemon', quantity: 0.5, unit: 'count', item: 'lemon', category: 'produce' },
    ]);
  });

  it('falls back to TikTok oEmbed when the page is a bot wall', async () => {
    const url = 'https://www.tiktok.com/@cook/video/1';
    const fetchPage = fakeFetch({
      [url]: { html: '', status: 403 },
      [`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`]: { html: JSON.stringify({ title: 'Garlic butter noodles, 8 oz spaghetti' }) },
    });
    const claude = fakeClaude({ name: 'Garlic Butter Noodles', ingredients: [], steps: [], tags: [] });
    const draft = await createRecipeImporter({ fetchPage, askJson: claude.ask })(url);
    expect(claude.calls[0].prompt).toContain('Garlic butter noodles, 8 oz spaghetti');
    expect(draft).toMatchObject({ name: 'Garlic Butter Noodles', videoUrl: url, ingredients: [] });
  });

  it('lets Claude try a page that will not download', async () => {
    const url = 'https://blocked.example.com/r';
    const claude = fakeClaude({ name: 'Soup', ingredients: [], steps: [], tags: [] });
    const draft = await createRecipeImporter({ fetchPage: fakeFetch({ [url]: { html: 'Forbidden', status: 403 } }), askJson: claude.ask })(url);
    expect(claude.calls[0].prompt).toContain("couldn't be downloaded");
    expect(draft).toMatchObject({ name: 'Soup', sourceUrl: url, parsedFrom: 'claude' });
  });

  it('never sends an AI that cannot open links to fetch one', async () => {
    const url = 'https://blocked.example.com/r';
    const blocked = fakeClaude();
    const run = createRecipeImporter({ fetchPage: fakeFetch({ [url]: { html: 'Forbidden', status: 403 } }), askJson: blocked.ask, canOpenPages: false })(url);
    await expect(run).rejects.toThrow(ImportError);
    expect(blocked.calls).toHaveLength(0);

    const claude = fakeClaude({ name: 'Soup', ingredients: [], steps: [], tags: [] });
    await createRecipeImporter({ fetchPage: fakeFetch({ [url]: { html: NO_JSONLD } }), askJson: claude.ask, canOpenPages: false })(url);
    expect(claude.calls[0].prompt).toContain('Page text:');
    expect(claude.calls[0].prompt).not.toContain('WebFetch');
  });

  it('reports a page with no recipe in words the family can read', async () => {
    const url = 'https://blog.example.com/sausage';
    const claude = fakeClaude({ error: 'That page is a story about a dog.' });
    const run = createRecipeImporter({ fetchPage: fakeFetch({ [url]: { html: NO_JSONLD } }), askJson: claude.ask })(url);
    await expect(run).rejects.toThrow(ImportError);
    await expect(run).rejects.toThrow('No recipe found: That page is a story about a dog.');
  });

  it('turns down things that are not links, before fetching', async () => {
    const fetchPage = fakeFetch({});
    const importer = createRecipeImporter({ fetchPage, askJson: fakeClaude().ask });
    await expect(importer('tacos')).rejects.toThrow(ImportError);
    await expect(importer('javascript:alert(1)')).rejects.toThrow(ImportError);
    expect(fetchPage).not.toHaveBeenCalled();
  });
});

describe('mergeReimport', () => {
  it('keeps the family notes, tags and the other link', () => {
    const saved: Recipe = {
      id: 1, name: 'Old', sourceUrl: 'https://example.com/r', videoUrl: 'https://www.tiktok.com/@a/video/1', ingredients: [], steps: [],
      notes: 'Double the garlic.', tags: ['favourite'], parsedFrom: 'jsonld', createdAt: '', updatedAt: '',
    };
    const merged = mergeReimport(saved, { name: 'New', sourceUrl: 'https://example.com/r', ingredients: [], steps: ['Cook.'], tags: ['dinner'], parsedFrom: 'jsonld', notes: 'From the page' });
    expect(merged).toEqual({
      name: 'New', sourceUrl: 'https://example.com/r', videoUrl: 'https://www.tiktok.com/@a/video/1', ingredients: [], steps: ['Cook.'],
      tags: ['favourite', 'dinner'], parsedFrom: 'jsonld', notes: 'Double the garlic.',
    });
  });
});
