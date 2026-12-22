CREATE TABLE "market_picks" (
  "expansion_id" text PRIMARY KEY NOT NULL,
  "updated" text NOT NULL,
  "cards" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "market_picks" ENABLE ROW LEVEL SECURITY;

--> statement-breakpoint
REVOKE ALL ON TABLE public.market_picks FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.market_picks FROM %I', r);
    END IF;
  END LOOP;
END $$;
