CREATE TABLE `submission_versions` (
	`submission_id` text NOT NULL,
	`version` integer NOT NULL,
	`data` text NOT NULL,
	`sent_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	PRIMARY KEY(`submission_id`, `version`),
	FOREIGN KEY (`submission_id`) REFERENCES `submissions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `audit_events` ADD `review_version` integer;--> statement-breakpoint
ALTER TABLE `audit_events` ADD `note` text;
--> statement-breakpoint
-- Before this migration a submission could enter the PIC queue only once.
INSERT INTO submission_versions (submission_id, version, data, sent_at)
SELECT s.id, s.draft_version,
       json_object('applicantName', s.applicant_name, 'program', s.program,
                   'members', json(s.members), 'institution', s.institution, 'activity', s.activity),
       COALESCE((SELECT MIN(a.created_at) FROM audit_events a
                 WHERE a.submission_id = s.id AND a.action = 'submitted'), s.created_at)
FROM submissions s WHERE s.owner_id IS NOT NULL AND s.status <> 'draft';
--> statement-breakpoint
UPDATE audit_events
SET review_version = (SELECT v.version FROM submission_versions v WHERE v.submission_id = audit_events.submission_id),
    note = CASE WHEN action = 'revise' THEN
      (SELECT s.revision_note FROM submissions s WHERE s.id = audit_events.submission_id) END
WHERE EXISTS (SELECT 1 FROM submission_versions v WHERE v.submission_id = audit_events.submission_id);
