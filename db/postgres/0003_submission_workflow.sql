CREATE FUNCTION public.send_submission(p_id text, p_owner text, p_version integer)
RETURNS boolean
LANGUAGE sql
SET search_path = pg_catalog
AS $body$
    WITH changed AS (
        UPDATE public.submissions
        SET status = 'submitted', revision_note = NULL
        WHERE id = p_id AND owner_id = p_owner AND draft_version = p_version AND status = 'draft'
        RETURNING id, owner_id, draft_version, applicant_name, program, members, institution, activity
    ), snapshot AS (
        INSERT INTO public.submission_versions (submission_id, version, data)
        SELECT id, draft_version, jsonb_build_object(
            'applicantName', applicant_name, 'program', program, 'members', members,
            'institution', institution, 'activity', activity
        )
        FROM changed
    ), events AS (
        INSERT INTO public.audit_events (submission_id, action, actor_id, review_version)
        SELECT id, 'submitted', owner_id, draft_version FROM changed
    )
    SELECT EXISTS (SELECT 1 FROM changed)
$body$;

CREATE FUNCTION public.decide_submission(p_id text, p_version integer, p_pic text, p_decision text, p_note text)
RETURNS boolean
LANGUAGE sql
SET search_path = pg_catalog
AS $body$
    WITH changed AS (
        UPDATE public.submissions AS s
        SET status = CASE WHEN p_decision = 'approve' THEN 'approved_pending_google' ELSE 'revision_requested' END,
            approved_by = CASE WHEN p_decision = 'approve' THEN p_pic END,
            approved_at = CASE WHEN p_decision = 'approve' THEN now() END,
            revision_note = CASE WHEN p_decision = 'revise' THEN btrim(p_note) END
        WHERE s.id = p_id AND s.owner_id IS NOT NULL AND s.draft_version = p_version
          AND s.status = 'submitted' AND nullif(p_pic, '') IS NOT NULL
          AND (p_decision = 'approve' OR (p_decision = 'revise' AND length(btrim(p_note)) BETWEEN 1 AND 500))
          AND EXISTS (
              SELECT 1 FROM public.submission_versions v
              WHERE v.submission_id = s.id AND v.version = s.draft_version
          )
        RETURNING s.id, s.draft_version, s.revision_note
    ), events AS (
        INSERT INTO public.audit_events (submission_id, action, actor_id, review_version, note)
        SELECT id, p_decision, p_pic, draft_version, revision_note FROM changed
    )
    SELECT EXISTS (SELECT 1 FROM changed)
$body$;

REVOKE EXECUTE ON FUNCTION public.send_submission(text, text, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.decide_submission(text, integer, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.send_submission(text, text, integer) TO idn_teaching_runtime;
GRANT EXECUTE ON FUNCTION public.decide_submission(text, integer, text, text, text) TO idn_teaching_runtime;
