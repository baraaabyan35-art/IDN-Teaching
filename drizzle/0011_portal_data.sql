ALTER TABLE submissions ADD COLUMN location TEXT;
--> statement-breakpoint
ALTER TABLE submissions ADD COLUMN member_ids TEXT NOT NULL DEFAULT '[]';
--> statement-breakpoint
CREATE TABLE student_directory (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  class_name TEXT NOT NULL,
  nis TEXT NOT NULL UNIQUE,
  nisn TEXT NOT NULL UNIQUE,
  account_id TEXT UNIQUE REFERENCES student_accounts(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'demo'))
);
--> statement-breakpoint
INSERT INTO student_directory (id, name, class_name, nis, nisn, status) VALUES
  ('demo-1', 'Rafi Demo', 'XI Demo', 'DEMO001', 'DEMO000001', 'demo'),
  ('demo-2', 'Nisa Demo', 'XI Demo', 'DEMO002', 'DEMO000002', 'demo'),
  ('demo-3', 'Farhan Demo', 'XI Demo', 'DEMO003', 'DEMO000003', 'demo'),
  ('demo-4', 'Hana Demo', 'XI Demo', 'DEMO004', 'DEMO000004', 'demo'),
  ('demo-5', 'Zaki Demo', 'XI Demo', 'DEMO005', 'DEMO000005', 'demo');
