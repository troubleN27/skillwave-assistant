ALTER TABLE "conversations" ADD COLUMN "is_guest_seed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "is_guest_seed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "unanswered_questions" ADD COLUMN "is_guest_seed" boolean DEFAULT false NOT NULL;