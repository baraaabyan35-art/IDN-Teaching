DROP TRIGGER assign_letter_sequence;
--> statement-breakpoint
CREATE TRIGGER assign_letter_sequence
AFTER UPDATE OF status ON submissions
WHEN OLD.status = 'submitted' AND NEW.status = 'approved_pending_google'
    AND NEW.owner_id <> 'dd6f4590-ba74-4aa9-b6c6-5ec1f4b666e1'
BEGIN
    UPDATE letter_counter SET last_number = last_number + 1 WHERE id = 1;
    UPDATE submissions SET letter_sequence = coalesce(
        (SELECT last_number FROM letter_counter WHERE id = 1),
        raise(ABORT, 'missing letter counter')
    ) WHERE id = NEW.id;
END;
