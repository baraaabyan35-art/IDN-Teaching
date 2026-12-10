DROP TRIGGER assign_letter_sequence ON public.submissions;
--> statement-breakpoint
CREATE TRIGGER assign_letter_sequence
BEFORE UPDATE OF status ON public.submissions
FOR EACH ROW
WHEN (
    OLD.status = 'submitted' AND NEW.status = 'approved_pending_google'
    AND NEW.owner_id <> 'dd6f4590-ba74-4aa9-b6c6-5ec1f4b666e1'
)
EXECUTE FUNCTION public.assign_letter_sequence();
