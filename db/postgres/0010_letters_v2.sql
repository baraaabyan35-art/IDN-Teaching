CREATE TABLE public.letter_issuances (
  submission_id text NOT NULL,
  version integer NOT NULL,
  state text NOT NULL CHECK (state IN ('pending', 'failed', 'reconnect', 'signature-required', 'issued')),
  lease_token text,
  lease_until bigint NOT NULL DEFAULT 0,
  google_doc_id text,
  docx_base64 text,
  upload_started integer NOT NULL DEFAULT 0 CHECK (upload_started IN (0, 1)),
  PRIMARY KEY (submission_id, version),
  FOREIGN KEY (submission_id, version) REFERENCES public.submission_versions (submission_id, version)
);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.letter_issuances TO idn_teaching_runtime;



