CREATE TABLE public.google_letter_connection (
    id integer PRIMARY KEY CHECK (id = 1),
    account_id text NOT NULL REFERENCES public.student_accounts(id),
    email text NOT NULL,
    encrypted_refresh_token text NOT NULL,
    connected_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE ON public.google_letter_connection TO idn_teaching_runtime;
