CREATE TABLE `letter_counter` (
	`id` integer PRIMARY KEY NOT NULL,
	`last_number` integer NOT NULL,
	CONSTRAINT "letter_counter_singleton" CHECK("letter_counter"."id" = 1 AND "letter_counter"."last_number" >= 0)
);
--> statement-breakpoint
ALTER TABLE `submissions` ADD `letter_sequence` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `submissions_letter_sequence_unique` ON `submissions` (`letter_sequence`);
--> statement-breakpoint
INSERT INTO letter_counter (id, last_number) VALUES (1, 0);
--> statement-breakpoint
CREATE TRIGGER assign_letter_sequence
AFTER UPDATE OF status ON submissions
WHEN OLD.status = 'submitted' AND NEW.status = 'approved_pending_google'
BEGIN
    UPDATE letter_counter SET last_number = last_number + 1 WHERE id = 1;
    UPDATE submissions SET letter_sequence = coalesce(
        (SELECT last_number FROM letter_counter WHERE id = 1),
        raise(ABORT, 'missing letter counter')
    ) WHERE id = NEW.id;
END;
