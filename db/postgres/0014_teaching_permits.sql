CREATE TABLE public.teaching_teachers (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  position TEXT NOT NULL,
  is_demo INTEGER NOT NULL CHECK (is_demo IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE public.teaching_class_teachers (
  class_name TEXT NOT NULL,
  teacher_id TEXT NOT NULL REFERENCES public.teaching_teachers (id),
  PRIMARY KEY (class_name, teacher_id)
);
--> statement-breakpoint
CREATE TABLE public.teaching_permits (
  submission_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  teacher_plan TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  status TEXT NOT NULL CHECK (status IN ('submitted', 'revision_required', 'approved')),
  scan_base64 TEXT NOT NULL,
  scan_type TEXT NOT NULL CHECK (scan_type IN ('application/pdf', 'image/png', 'image/jpeg')),
  note TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  PRIMARY KEY (submission_id, version),
  FOREIGN KEY (submission_id, version) REFERENCES public.activity_schedules (submission_id, version)
);
--> statement-breakpoint
INSERT INTO public.teaching_teachers (id, name, position, is_demo) VALUES
  ('demo-teacher-a', 'Mr A', 'Guru English', 1),
  ('demo-teacher-b', 'Mr B', 'Guru Diniyah', 1),
  ('demo-teacher-c', 'Mr C', 'Guru IT', 1),
  ('demo-teacher-d', 'Mr D', 'Guru English', 1),
  ('demo-teacher-k', 'Mr K', 'Guru IT', 1),
  ('demo-teacher-l', 'Mr L', 'Guru IT', 1),
  ('demo-teacher-m', 'Mr M', 'Guru Desain', 1),
  ('demo-teacher-n', 'Mr N', 'Guru Desain', 1),
  ('demo-teacher-p', 'Mr P', 'Guru English', 1);
--> statement-breakpoint
INSERT INTO public.teaching_class_teachers (class_name, teacher_id) VALUES
  ('10 RPL A', 'demo-teacher-a'), ('10 RPL A', 'demo-teacher-b'), ('10 RPL A', 'demo-teacher-l'),
  ('10 RPL B', 'demo-teacher-d'), ('10 RPL B', 'demo-teacher-b'), ('10 RPL B', 'demo-teacher-k'),
  ('10 RPL C', 'demo-teacher-a'), ('10 RPL C', 'demo-teacher-b'), ('10 RPL C', 'demo-teacher-c'),
  ('10 TKJ A', 'demo-teacher-p'), ('10 TKJ A', 'demo-teacher-b'), ('10 TKJ A', 'demo-teacher-l'),
  ('10 TKJ B', 'demo-teacher-d'), ('10 TKJ B', 'demo-teacher-b'), ('10 TKJ B', 'demo-teacher-k'),
  ('10 DKV A', 'demo-teacher-p'), ('10 DKV A', 'demo-teacher-b'), ('10 DKV A', 'demo-teacher-m'),
  ('10 DKV B', 'demo-teacher-a'), ('10 DKV B', 'demo-teacher-b'), ('10 DKV B', 'demo-teacher-n'),
  ('XI Demo', 'demo-teacher-a'), ('XI Demo', 'demo-teacher-b'), ('XI Demo', 'demo-teacher-c');
--> statement-breakpoint
INSERT INTO public.student_directory (id, name, class_name, nis, nisn, status) VALUES
  ('demo-rpl-a-1', 'Dimas Demo', '10 RPL A', 'UJI011', 'UJI0000011', 'demo'),
  ('demo-rpl-a-2', 'Salsa Demo', '10 RPL A', 'UJI012', 'UJI0000012', 'demo'),
  ('demo-rpl-b-1', 'Naufal Demo', '10 RPL B', 'UJI021', 'UJI0000021', 'demo'),
  ('demo-rpl-b-2', 'Mira Demo', '10 RPL B', 'UJI022', 'UJI0000022', 'demo'),
  ('demo-rpl-c-1', 'Arga Demo', '10 RPL C', 'UJI031', 'UJI0000031', 'demo'),
  ('demo-rpl-c-2', 'Putri Demo', '10 RPL C', 'UJI032', 'UJI0000032', 'demo'),
  ('demo-tkj-a-1', 'Ilham Demo', '10 TKJ A', 'UJI041', 'UJI0000041', 'demo'),
  ('demo-tkj-a-2', 'Dara Demo', '10 TKJ A', 'UJI042', 'UJI0000042', 'demo'),
  ('demo-tkj-b-1', 'Fikri Demo', '10 TKJ B', 'UJI051', 'UJI0000051', 'demo'),
  ('demo-tkj-b-2', 'Alya Demo', '10 TKJ B', 'UJI052', 'UJI0000052', 'demo'),
  ('demo-dkv-a-1', 'Reza Demo', '10 DKV A', 'UJI061', 'UJI0000061', 'demo'),
  ('demo-dkv-a-2', 'Nadia Demo', '10 DKV A', 'UJI062', 'UJI0000062', 'demo'),
  ('demo-dkv-b-1', 'Rizky Demo', '10 DKV B', 'UJI071', 'UJI0000071', 'demo'),
  ('demo-dkv-b-2', 'Intan Demo', '10 DKV B', 'UJI072', 'UJI0000072', 'demo');
--> statement-breakpoint
GRANT SELECT ON public.teaching_teachers, public.teaching_class_teachers TO idn_teaching_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.teaching_permits TO idn_teaching_runtime;
