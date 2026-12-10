ALTER TABLE submissions ADD COLUMN student_note TEXT CHECK (length(student_note) <= 500);
--> statement-breakpoint
ALTER TABLE submissions ADD COLUMN approval_note TEXT CHECK (length(approval_note) <= 500);
--> statement-breakpoint
ALTER TABLE activity_schedules ADD COLUMN student_note TEXT CHECK (length(student_note) <= 500);
--> statement-breakpoint
ALTER TABLE activity_schedules ADD COLUMN pic_note TEXT CHECK (length(pic_note) <= 500);
--> statement-breakpoint
ALTER TABLE teaching_permits ADD COLUMN student_note TEXT CHECK (length(student_note) <= 500);
