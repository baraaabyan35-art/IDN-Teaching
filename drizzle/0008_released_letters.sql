CREATE TABLE `released_letters` (
	`submission_id` text NOT NULL,
	`version` integer NOT NULL,
	`pdf_base64` text NOT NULL,
	`released_by` text NOT NULL,
	`released_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	PRIMARY KEY(`submission_id`, `version`),
	FOREIGN KEY (`submission_id`,`version`) REFERENCES `submission_versions`(`submission_id`,`version`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "released_letters_pdf_size" CHECK(length("released_letters"."pdf_base64") BETWEEN 12 AND 1398104)
);
