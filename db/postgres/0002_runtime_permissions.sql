CREATE ROLE idn_teaching_runtime NOLOGIN;

GRANT USAGE ON SCHEMA public TO idn_teaching_runtime;

GRANT SELECT, INSERT, UPDATE ON
    public.submissions, public.pilot_students, public.student_accounts
TO idn_teaching_runtime;

GRANT SELECT, INSERT ON
    public.submission_versions, public.audit_events
TO idn_teaching_runtime;

GRANT SELECT, INSERT, DELETE ON public.student_sessions TO idn_teaching_runtime;
GRANT USAGE ON SEQUENCE public.audit_events_id_seq TO idn_teaching_runtime;
