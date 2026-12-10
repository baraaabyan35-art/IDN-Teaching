ALTER TABLE public.submissions ADD COLUMN student_note TEXT CHECK (length(student_note) <= 500);
--> statement-breakpoint
ALTER TABLE public.submissions ADD COLUMN approval_note TEXT CHECK (length(approval_note) <= 500);
--> statement-breakpoint
ALTER TABLE public.activity_schedules ADD COLUMN student_note TEXT CHECK (length(student_note) <= 500);
--> statement-breakpoint
ALTER TABLE public.activity_schedules ADD COLUMN pic_note TEXT CHECK (length(pic_note) <= 500);
--> statement-breakpoint
ALTER TABLE public.teaching_permits ADD COLUMN student_note TEXT CHECK (length(student_note) <= 500);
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
        RETURNING id, owner_id, draft_version, applicant_name, program, members, institution, activity, location, member_ids, student_note
    ), snapshot AS (
        INSERT INTO public.submission_versions (submission_id, version, data)
        SELECT id, draft_version, jsonb_build_object(
            'applicantName', applicant_name, 'program', program, 'members', members,
            'institution', institution, 'activity', activity, 'studentNote', student_note,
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
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.decide_submission(p_id text, p_version integer, p_pic text, p_decision text, p_note text)
RETURNS boolean
LANGUAGE sql
SET search_path = pg_catalog
AS $body$
    WITH changed AS (
        UPDATE public.submissions AS s
        SET status = CASE WHEN p_decision = 'approve' THEN 'approved_pending_google' ELSE 'revision_requested' END,
            approved_by = CASE WHEN p_decision = 'approve' THEN p_pic END,
            approved_at = CASE WHEN p_decision = 'approve' THEN now() END,
            approval_note = CASE WHEN p_decision = 'approve' THEN nullif(btrim(p_note), '') END,
            revision_note = CASE WHEN p_decision = 'revise' THEN btrim(p_note) END
        WHERE s.id = p_id AND s.owner_id IS NOT NULL AND s.draft_version = p_version
          AND s.status = 'submitted' AND nullif(p_pic, '') IS NOT NULL
          AND ((p_decision = 'approve' AND (p_note IS NULL OR length(btrim(p_note)) <= 500)) OR (p_decision = 'revise' AND length(btrim(p_note)) BETWEEN 1 AND 500))
          AND EXISTS (
              SELECT 1 FROM public.submission_versions v
              WHERE v.submission_id = s.id AND v.version = s.draft_version
          )
        RETURNING s.id, s.draft_version, coalesce(s.approval_note, s.revision_note) AS note
    ), events AS (
        INSERT INTO public.audit_events (submission_id, action, actor_id, review_version, note)
        SELECT id, p_decision, p_pic, draft_version, note FROM changed
    )
    SELECT EXISTS (SELECT 1 FROM changed)
$body$;
