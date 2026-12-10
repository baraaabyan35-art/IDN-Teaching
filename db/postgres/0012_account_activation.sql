ALTER TABLE public.student_accounts ADD COLUMN activation_hash text CHECK (activation_hash IS NULL OR length(activation_hash) = 64);
