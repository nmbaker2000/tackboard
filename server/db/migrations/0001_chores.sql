CREATE TABLE `chore_completions` (
	`chore_id` integer NOT NULL,
	`date` text NOT NULL,
	`person_id` text,
	`completed_at` integer NOT NULL,
	PRIMARY KEY(`chore_id`, `date`),
	FOREIGN KEY (`chore_id`) REFERENCES `chores`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `chores` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`person_id` text,
	`schedule` text NOT NULL,
	`due_time` text,
	`created_at` integer NOT NULL
);
