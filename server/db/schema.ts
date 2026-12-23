import { sqliteTable, text, integer, primaryKey, real, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { Schedule } from '../../shared/chores.ts';
import type { DealFetchOutcome, DealSource, DealStoreId } from '../../shared/deals.ts';
import type { IngredientCategory, RecipeSource } from '../../shared/meals.ts';

// Small key/value store for app-wide settings (e.g. Google tokens in phase 1).
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
});

export const chores = sqliteTable('chores', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  title: text('title').notNull(),
  personId: text('person_id'),
  schedule: text('schedule', { mode: 'json' }).$type<Schedule>().notNull(),
  dueTime: text('due_time'),
  // Minutes before `dueTime` to send a push reminder (0 = at the due time). Null: no reminder.
  reminderMinutes: integer('reminder_minutes'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
});

// One row per finished occurrence; `date` is the occurrence's day, not when it was ticked off.
export const choreCompletions = sqliteTable(
  'chore_completions',
  {
    choreId: integer('chore_id')
      .notNull()
      .references(() => chores.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    personId: text('person_id'),
    completedAt: integer('completed_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.choreId, t.date] })],
);

// Reminders already sent, one per occurrence, so a restart (or the next minute's check) doesn't send it again.
export const choreReminders = sqliteTable(
  'chore_reminders',
  {
    choreId: integer('chore_id')
      .notNull()
      .references(() => chores.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    sentAt: integer('sent_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.choreId, t.date] })],
);

// A device (an installed web app on a phone) that asked for notifications, and who it belongs to.
// `endpoint`, `p256dh` and `auth` are the browser's PushSubscription.
export const pushSubscriptions = sqliteTable('push_subscriptions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  personId: text('person_id').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
});

// Meals (dinner only). Ingredients are parsed once, when a recipe is saved or imported, and stored.
export const recipes = sqliteTable('recipes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  sourceUrl: text('source_url'),
  // A link only (TikTok etc.), never a stored file.
  videoUrl: text('video_url'),
  imageUrl: text('image_url'),
  servings: integer('servings'),
  steps: text('steps', { mode: 'json' }).$type<string[]>().notNull(),
  notes: text('notes'),
  tags: text('tags', { mode: 'json' }).$type<string[]>().notNull(),
  parsedFrom: text('parsed_from').$type<RecipeSource>().notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
});

export const recipeIngredients = sqliteTable(
  'recipe_ingredients',
  {
    recipeId: integer('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    raw: text('raw').notNull(),
    quantity: real('quantity'),
    unit: text('unit'),
    item: text('item').notNull(),
    category: text('category').$type<IngredientCategory>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.recipeId, t.position] })],
);

// One dinner per day: a recipe or free text ("leftovers", "out").
export const mealPlan = sqliteTable('meal_plan', {
  date: text('date').primaryKey(),
  recipeId: integer('recipe_id').references(() => recipes.id, { onDelete: 'set null' }),
  freeText: text('free_text'),
  cookPersonId: text('cook_person_id'),
});

// Things to buy that aren't in a recipe, per shopping trip (`weekStart` is the trip's first day; a Monday for a plain week).
export const shoppingExtras = sqliteTable('shopping_extras', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  weekStart: text('week_start').notNull(),
  text: text('text').notNull(),
  checked: integer('checked', { mode: 'boolean' }).notNull().default(false),
  // The aisle it's grouped under. Null (added before extras had one): guessed from the text.
  category: text('category').$type<IngredientCategory>(),
});

// Generated shopping lines ticked off for a trip, by item key.
export const shoppingChecked = sqliteTable(
  'shopping_checked',
  {
    weekStart: text('week_start').notNull(),
    itemKey: text('item_key').notNull(),
  },
  (t) => [primaryKey({ columns: [t.weekStart, t.itemKey] })],
);

// Generated shopping lines taken off a trip's list because the house already has them, by item key.
export const shoppingHave = sqliteTable(
  'shopping_have',
  {
    weekStart: text('week_start').notNull(),
    itemKey: text('item_key').notNull(),
  },
  (t) => [primaryKey({ columns: [t.weekStart, t.itemKey] })],
);

// Generated shopping lines the family has changed for a trip, by item key: their own wording ("1 big bag of onions"),
// or removed from the list altogether. `text` null keeps the recipe's wording.
export const shoppingEdits = sqliteTable(
  'shopping_edits',
  {
    weekStart: text('week_start').notNull(),
    itemKey: text('item_key').notNull(),
    text: text('text'),
    removed: integer('removed', { mode: 'boolean' }).notNull().default(false),
    // Moves the line to another aisle for the trip. Null: the recipes' category.
    category: text('category').$type<IngredientCategory>(),
  },
  (t) => [primaryKey({ columns: [t.weekStart, t.itemKey] })],
);

// This week's grocery deals (server/meals/deals/). Re-fetching upserts on (store, sourceId, validFrom).
// Dates are ISO instants; `validTo` is exclusive.
export const groceryDeals = sqliteTable(
  'grocery_deals',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    store: text('store').$type<DealStoreId>().notNull(),
    // The source's own id for the deal.
    sourceId: text('source_id').notNull(),
    title: text('title').notNull(),
    priceText: text('price_text').notNull(),
    unitPrice: real('unit_price'),
    loyaltyPriceText: text('loyalty_price_text'),
    category: text('category'),
    imageUrl: text('image_url'),
    validFrom: text('valid_from').notNull(),
    validTo: text('valid_to').notNull(),
    source: text('source').$type<DealSource>().notNull(),
    fetchedAt: integer('fetched_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
    raw: text('raw', { mode: 'json' }).notNull(),
  },
  (t) => [uniqueIndex('grocery_deals_store_source_valid').on(t.store, t.sourceId, t.validFrom)],
);

// The last run per store, shown in Settings. `state` is whatever the store's adapter wants back next time.
export const groceryDealFetches = sqliteTable('grocery_deal_fetches', {
  store: text('store').$type<DealStoreId>().primaryKey(),
  lastRunAt: integer('last_run_at', { mode: 'timestamp' }),
  lastOkAt: integer('last_ok_at', { mode: 'timestamp' }),
  // The last full pull (a store can skip a refetch when its ad is unchanged and this is recent).
  lastFullAt: integer('last_full_at', { mode: 'timestamp' }),
  outcome: text('outcome').$type<DealFetchOutcome>(),
  error: text('error'),
  itemCount: integer('item_count').notNull().default(0),
  state: text('state', { mode: 'json' }).$type<Record<string, unknown>>(),
});

// Claude's answers for deals keyword matching didn't place, by normalised deal title, so nothing is asked twice.
// `item` is a canonical ingredient, or '' for "matches none of them" (re-asked only when `itemsKey`, the
// ingredient list it was asked about, changes).
export const dealMatches = sqliteTable(
  'deal_matches',
  {
    title: text('title').notNull(),
    item: text('item').notNull(),
    itemsKey: text('items_key').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.title, t.item] })],
);
