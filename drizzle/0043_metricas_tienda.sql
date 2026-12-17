CREATE TABLE "store_metrics" (
	"id" text PRIMARY KEY NOT NULL,
	"visitor" text NOT NULL,
	"kind" text NOT NULL,
	"product_id" text NOT NULL,
	"source" text NOT NULL,
	"quantity" integer NOT NULL,
	"created_at" bigint NOT NULL,
	CONSTRAINT "store_metrics_kind" CHECK ("store_metrics"."kind" in ('page','impression','click','view','add','checkout','submit'))
);
--> statement-breakpoint
ALTER TABLE "store_metrics" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "store_metrics_created_idx" ON "store_metrics" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "store_metrics_product_idx" ON "store_metrics" USING btree ("product_id","created_at");
--> statement-breakpoint
REVOKE ALL ON TABLE public.store_metrics FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.store_metrics FROM %I', r);
    END IF;
  END LOOP;
END $$;
