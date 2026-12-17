CREATE TABLE "inventory_counts" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text NOT NULL,
	"location" text NOT NULL,
	"expected" integer,
	"counted" integer NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inventory_counts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "inventory_counts_latest" ON "inventory_counts" USING btree ("product_id","created_at");
--> statement-breakpoint
REVOKE ALL ON TABLE public.inventory_counts FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.inventory_counts FROM %I', r);
    END IF;
  END LOOP;
END $$;
