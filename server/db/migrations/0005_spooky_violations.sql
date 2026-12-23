CREATE TABLE `shopping_edits` (
	`week_start` text NOT NULL,
	`item_key` text NOT NULL,
	`text` text,
	`removed` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`week_start`, `item_key`)
);
