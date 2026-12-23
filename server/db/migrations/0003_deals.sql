CREATE TABLE `deal_matches` (
	`title` text NOT NULL,
	`item` text NOT NULL,
	`items_key` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`title`, `item`)
);
--> statement-breakpoint
CREATE TABLE `grocery_deal_fetches` (
	`store` text PRIMARY KEY NOT NULL,
	`last_run_at` integer,
	`last_ok_at` integer,
	`last_full_at` integer,
	`outcome` text,
	`error` text,
	`item_count` integer DEFAULT 0 NOT NULL,
	`state` text
);
--> statement-breakpoint
CREATE TABLE `grocery_deals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`store` text NOT NULL,
	`source_id` text NOT NULL,
	`title` text NOT NULL,
	`price_text` text NOT NULL,
	`unit_price` real,
	`loyalty_price_text` text,
	`category` text,
	`image_url` text,
	`valid_from` text NOT NULL,
	`valid_to` text NOT NULL,
	`source` text NOT NULL,
	`fetched_at` integer NOT NULL,
	`raw` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `grocery_deals_store_source_valid` ON `grocery_deals` (`store`,`source_id`,`valid_from`);