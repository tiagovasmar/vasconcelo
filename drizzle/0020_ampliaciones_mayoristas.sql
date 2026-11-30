CREATE TABLE "wholesale_additions" (
	"id" text PRIMARY KEY NOT NULL,
	"inquiry_id" text NOT NULL,
	"content_hash" text NOT NULL,
	"items_json" text NOT NULL,
	"added_usd_minor" bigint NOT NULL,
	"added_ars_minor" bigint NOT NULL,
	"before_agreed_minor" bigint,
	"after_agreed_minor" bigint,
	"before_agreed_usd_minor" bigint,
	"after_agreed_usd_minor" bigint,
	"reason" text NOT NULL,
	"occurred_at" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	"created_by_email" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inquiry_lines" ADD COLUMN "addition_id" text;--> statement-breakpoint
ALTER TABLE "wholesale_additions" ADD CONSTRAINT "wholesale_additions_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wholesale_additions_inquiry_idx" ON "wholesale_additions" USING btree ("inquiry_id","created_at");--> statement-breakpoint
ALTER TABLE "inquiry_lines" ADD CONSTRAINT "inquiry_lines_addition_id_wholesale_additions_id_fk" FOREIGN KEY ("addition_id") REFERENCES "public"."wholesale_additions"("id") ON DELETE no action ON UPDATE no action;