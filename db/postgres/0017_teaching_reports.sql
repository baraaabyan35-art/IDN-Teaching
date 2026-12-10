CREATE TABLE public.teaching_reports (
  submission_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  material_url TEXT,
  material_pdf TEXT,
  documentation_url TEXT NOT NULL,
  student_note TEXT CHECK (length(student_note) <= 500),
  sent_at TEXT NOT NULL,
  PRIMARY KEY (submission_id, version),
  FOREIGN KEY (submission_id, version) REFERENCES public.teaching_permits (submission_id, version),
  CHECK (material_url IS NOT NULL OR material_pdf IS NOT NULL)
);
--> statement-breakpoint
GRANT SELECT, INSERT ON public.teaching_reports TO idn_teaching_runtime;
