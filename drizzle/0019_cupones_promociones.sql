CREATE TABLE "promotion_campaigns" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"code" text,
	"enabled" boolean DEFAULT false NOT NULL,
	"config_json" text NOT NULL,
	"deleted_at" bigint,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	"updated_by_email" text NOT NULL,
	CONSTRAINT "promotion_campaigns_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "promotion_uses" (
	"promotion_id" text NOT NULL,
	"inquiry_id" text NOT NULL,
	"discount_minor" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	CONSTRAINT "promotion_uses_promotion_id_inquiry_id_pk" PRIMARY KEY("promotion_id","inquiry_id"),
	CONSTRAINT "promotion_uses_positive" CHECK ("promotion_uses"."discount_minor" > 0)
);
--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "promotion_discount_minor" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "promotions_json" text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "inquiry_lines" ADD COLUMN "promotion_discount_minor" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "promotion_uses" ADD CONSTRAINT "promotion_uses_promotion_id_promotion_campaigns_id_fk" FOREIGN KEY ("promotion_id") REFERENCES "public"."promotion_campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_uses" ADD CONSTRAINT "promotion_uses_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;