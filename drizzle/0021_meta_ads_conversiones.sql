CREATE TABLE "meta_conversion_events" (
	"event_id" text PRIMARY KEY NOT NULL,
	"inquiry_id" text NOT NULL,
	"pixel_id" text NOT NULL,
	"currency" text NOT NULL,
	"value_minor" bigint NOT NULL,
	"product_ids_json" text NOT NULL,
	"occurred_at" bigint NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" bigint DEFAULT 0 NOT NULL,
	"sent_at" bigint,
	"last_error" text,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "meta_order_attributions" (
	"inquiry_id" text PRIMARY KEY NOT NULL,
	"browser_id" text NOT NULL,
	"pixel_id" text NOT NULL,
	"fbp" text,
	"fbc" text,
	"user_agent" text NOT NULL,
	"consented_at" bigint NOT NULL,
	"revoked_at" bigint
);
--> statement-breakpoint
ALTER TABLE "meta_conversion_events" ADD CONSTRAINT "meta_conversion_events_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meta_order_attributions" ADD CONSTRAINT "meta_order_attributions_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "meta_events_status_idx" ON "meta_conversion_events" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "meta_attribution_browser_idx" ON "meta_order_attributions" USING btree ("browser_id");