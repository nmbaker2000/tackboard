CREATE TABLE `meal_plan` (
	`date` text PRIMARY KEY NOT NULL,
	`recipe_id` integer,
	`free_text` text,
	`cook_person_id` text,
	FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `recipe_ingredients` (
	`recipe_id` integer NOT NULL,
	`position` integer NOT NULL,
	`raw` text NOT NULL,
	`quantity` real,
	`unit` text,
	`item` text NOT NULL,
	`category` text NOT NULL,
	PRIMARY KEY(`recipe_id`, `position`),
	FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `recipes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`source_url` text,
	`video_url` text,
	`image_url` text,
	`servings` integer,
	`steps` text NOT NULL,
	`notes` text,
	`tags` text NOT NULL,
	`parsed_from` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `shopping_checked` (
	`week_start` text NOT NULL,
	`item_key` text NOT NULL,
	PRIMARY KEY(`week_start`, `item_key`)
);
--> statement-breakpoint
CREATE TABLE `shopping_extras` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`week_start` text NOT NULL,
	`text` text NOT NULL,
	`checked` integer DEFAULT false NOT NULL
);
