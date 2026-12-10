CREATE TABLE public.activity_schedules (
  submission_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  school_reply TEXT NOT NULL,
  attachment_base64 TEXT,
  attachment_type TEXT,
  member_ids TEXT NOT NULL,
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
  start_date TEXT,
  end_date TEXT,
  confirmed_at TEXT,
  PRIMARY KEY (submission_id, version),
  FOREIGN KEY (submission_id, version) REFERENCES public.released_letters (submission_id, version),
  CHECK ((start_date IS NULL) = (end_date IS NULL)),
  CHECK (start_date <= end_date),
  CHECK (confirmed_at IS NULL OR start_date IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX activity_schedules_dates ON public.activity_schedules (is_demo, start_date, end_date);
--> statement-breakpoint
CREATE TABLE public.activity_blocks (
  id TEXT PRIMARY KEY,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  CHECK (start_date <= end_date)
);
--> statement-breakpoint
CREATE INDEX activity_blocks_dates ON public.activity_blocks (start_date, end_date);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.activity_schedules TO idn_teaching_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.activity_blocks TO idn_teaching_runtime;
