ALTER TABLE public.submissions
  ADD COLUMN location TEXT,
  ADD COLUMN member_ids JSONB NOT NULL DEFAULT '[]';
--> statement-breakpoint
CREATE TABLE public.student_directory (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  class_name TEXT NOT NULL,
  nis TEXT NOT NULL UNIQUE,
  nisn TEXT NOT NULL UNIQUE,
  account_id TEXT UNIQUE REFERENCES public.student_accounts(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'demo'))
);
--> statement-breakpoint
INSERT INTO public.student_directory (id, name, class_name, nis, nisn, status) VALUES
  ('demo-1', 'Rafi Demo', 'XI Demo', 'DEMO001', 'DEMO000001', 'demo'),
  ('demo-2', 'Nisa Demo', 'XI Demo', 'DEMO002', 'DEMO000002', 'demo'),
  ('demo-3', 'Farhan Demo', 'XI Demo', 'DEMO003', 'DEMO000003', 'demo'),
  ('demo-4', 'Hana Demo', 'XI Demo', 'DEMO004', 'DEMO000004', 'demo'),
  ('demo-5', 'Zaki Demo', 'XI Demo', 'DEMO005', 'DEMO000005', 'demo');
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.student_directory TO idn_teaching_runtime;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.send_submission(p_id text, p_owner text, p_version integer)
RETURNS boolean
LANGUAGE sql
SET search_path = pg_catalog
AS $body$
    WITH changed AS (
        UPDATE public.submissions
        SET status = 'submitted', revision_note = NULL
        WHERE id = p_id AND owner_id = p_owner AND draft_version = p_version AND status = 'draft'
          AND (member_ids = '[]'::jsonb AND location IS NULL OR
            jsonb_array_length(member_ids) BETWEEN 1 AND CASE WHEN program = 'visit' THEN 2 ELSE 5 END
            AND jsonb_array_length(member_ids) = (
              SELECT count(*) FROM public.student_directory d WHERE member_ids ? d.id
                AND d.status = CASE WHEN p_owner = 'dd6f4590-ba74-4aa9-b6c6-5ec1f4b666e1' THEN 'demo' ELSE 'active' END
            ))
        RETURNING id, owner_id, draft_version, applicant_name, program, members, institution, activity, location, member_ids
    ), snapshot AS (
        INSERT INTO public.submission_versions (submission_id, version, data)
        SELECT id, draft_version, jsonb_build_object(
            'applicantName', applicant_name, 'program', program, 'members', members,
            'institution', institution, 'activity', activity,
            'location', location, 'memberIds', member_ids,
            'memberDetails', (
              SELECT jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'className', d.class_name,
                'nis', d.nis, 'nisn', d.nisn, 'status', d.status) ORDER BY selected.position)
              FROM jsonb_array_elements_text(member_ids) WITH ORDINALITY selected(student_id, position)
              JOIN public.student_directory d ON d.id = selected.student_id
            )
        )
        FROM changed
    ), events AS (
        INSERT INTO public.audit_events (submission_id, action, actor_id, review_version)
        SELECT id, 'submitted', owner_id, draft_version FROM changed
    )
    SELECT EXISTS (SELECT 1 FROM changed)
$body$;


