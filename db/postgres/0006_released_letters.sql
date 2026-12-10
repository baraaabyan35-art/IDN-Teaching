CREATE TABLE public.released_letters (
    submission_id text NOT NULL,
    version integer NOT NULL,
    pdf_base64 text NOT NULL CHECK (length(pdf_base64) BETWEEN 12 AND 1398104),
    released_by text NOT NULL,
    released_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (submission_id, version),
    FOREIGN KEY (submission_id, version) REFERENCES public.submission_versions (submission_id, version)
);
--> statement-breakpoint
GRANT SELECT, INSERT ON public.released_letters TO idn_teaching_runtime;
