-- Run on the pilot development branch after applying the Postgres migrations.
-- The inner transaction is rolled back after the assertions.
DO $check$
<<postgres_check>>
DECLARE
    account_id text := gen_random_uuid()::text;
    submission_id text := gen_random_uuid()::text;
    token text := gen_random_uuid()::text;
BEGIN
    BEGIN
        INSERT INTO public.student_accounts (id, username, name, password_hash, temporary_until, changed_by)
        VALUES (account_id, 'test.' || left(account_id, 20), 'Santri Fiktif', 'fixture only', 1800000000000, 'pic-test');

        INSERT INTO public.student_sessions (token_hash, account_id, version, expires_at)
        VALUES (token, account_id, 1, 1800000000000);

        UPDATE public.student_accounts SET version = version + 1 WHERE id = account_id;
        IF EXISTS (
            SELECT 1 FROM public.student_sessions s
            JOIN public.student_accounts a ON a.id = s.account_id AND a.version = s.version
            WHERE s.token_hash = token
        ) THEN
            RAISE EXCEPTION 'Old session survived account version change';
        END IF;

        INSERT INTO public.submissions (id, owner_id, applicant_name, applicant_email, institution, activity, status, members)
        VALUES (submission_id, account_id, 'Kelompok Fiktif', 'pilot@example.invalid', 'Sekolah Fiktif',
                'Literasi digital', 'draft', '["Santri Fiktif"]');

        IF public.send_submission(submission_id, 'another-student', 1) OR
            public.send_submission(submission_id, account_id, 2) THEN
            RAISE EXCEPTION 'Draft accepted for a different owner or version';
        END IF;
        IF NOT public.send_submission(submission_id, account_id, 1) THEN
            RAISE EXCEPTION 'Owner could not submit draft';
        END IF;
        IF public.send_submission(submission_id, account_id, 1) OR
           public.decide_submission(submission_id, 2, 'pic-test', 'approve', NULL) OR
           public.decide_submission(submission_id, 1, 'pic-test', 'revise', ' ') THEN
            RAISE EXCEPTION 'Duplicate submission or invalid decision accepted';
        END IF;
        IF NOT public.decide_submission(submission_id, 1, 'pic-test', 'revise', 'Perbarui jadwal') THEN
            RAISE EXCEPTION 'PIC could not request a revision';
        END IF;

        UPDATE public.submissions SET status = 'draft', draft_version = 2, activity = 'Jadwal diperbarui'
        WHERE id = submission_id;
        IF NOT public.send_submission(submission_id, account_id, 2) OR
           NOT public.decide_submission(submission_id, 2, 'pic-test', 'approve', NULL) THEN
            RAISE EXCEPTION 'Revised submission could not be approved';
        END IF;

        IF public.decide_submission(submission_id, 2, 'pic-test', 'approve', NULL)
           OR (SELECT count(*) FROM public.audit_events a WHERE a.submission_id = postgres_check.submission_id) <> 4
           OR (SELECT v.data->>'activity' FROM public.submission_versions v
               WHERE v.submission_id = postgres_check.submission_id AND v.version = 1) IS DISTINCT FROM 'Literasi digital'
           OR (SELECT v.data->>'activity' FROM public.submission_versions v
               WHERE v.submission_id = postgres_check.submission_id AND v.version = 2) IS DISTINCT FROM 'Jadwal diperbarui' THEN
            RAISE EXCEPTION 'Duplicate decision, missing audit entry or incorrect snapshot';
        END IF;

        IF has_table_privilege('idn_teaching_runtime', 'public.submission_versions', 'UPDATE')
           OR has_table_privilege('idn_teaching_runtime', 'public.audit_events', 'DELETE')
           OR NOT has_table_privilege('idn_teaching_runtime', 'public.student_sessions', 'DELETE')
           OR NOT has_function_privilege('idn_teaching_runtime', 'public.send_submission(text,text,integer)', 'EXECUTE') THEN
            RAISE EXCEPTION 'Unexpected runtime privileges';
        END IF;

        RAISE SQLSTATE 'ZX001';
    EXCEPTION WHEN SQLSTATE 'ZX001' THEN
        NULL;
    END;
END
$check$;
