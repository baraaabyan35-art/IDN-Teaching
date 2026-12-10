ALTER TABLE public.submissions ADD COLUMN letter_sequence integer UNIQUE;
--> statement-breakpoint
CREATE TABLE public.letter_counter (
    id integer PRIMARY KEY CHECK (id = 1),
    last_number integer NOT NULL CHECK (last_number >= 0)
);
--> statement-breakpoint
INSERT INTO public.letter_counter (id, last_number) VALUES (1, 0);
--> statement-breakpoint
CREATE FUNCTION public.assign_letter_sequence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $body$
BEGIN
    UPDATE public.letter_counter
    SET last_number = last_number + 1
    WHERE id = 1
    RETURNING last_number INTO STRICT NEW.letter_sequence;
    RETURN NEW;
END;
$body$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.assign_letter_sequence() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER assign_letter_sequence
BEFORE UPDATE OF status ON public.submissions
FOR EACH ROW
WHEN (OLD.status = 'submitted' AND NEW.status = 'approved_pending_google')
EXECUTE FUNCTION public.assign_letter_sequence();
