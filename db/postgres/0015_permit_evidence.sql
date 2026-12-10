ALTER TABLE public.teaching_permits ADD COLUMN reply_photo_base64 TEXT;
--> statement-breakpoint
ALTER TABLE public.teaching_permits ADD COLUMN reply_photo_type TEXT CHECK (reply_photo_type IN ('application/pdf', 'image/png', 'image/jpeg'));
