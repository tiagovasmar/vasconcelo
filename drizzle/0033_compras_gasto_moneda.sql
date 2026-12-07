ALTER TABLE "cost_expenses" ADD COLUMN "currency" text DEFAULT 'ARS' NOT NULL;--> statement-breakpoint
ALTER TABLE "cost_expenses" ADD COLUMN "amount_original_minor" bigint;--> statement-breakpoint
ALTER TABLE "cost_expenses" ADD COLUMN "manual_original_json" text;