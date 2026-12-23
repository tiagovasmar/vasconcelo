CREATE TABLE "assistant_questions" (
	"id" text PRIMARY KEY NOT NULL,
	"conversation" text NOT NULL,
	"question" text,
	"reply" text,
	"wanted" text,
	"handover" boolean DEFAULT false NOT NULL,
	"status" text NOT NULL,
	"test" boolean DEFAULT false NOT NULL,
	"cost_micro_usd" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	CONSTRAINT "assistant_questions_status" CHECK ("assistant_questions"."status" in ('pending','ok','failed'))
);
--> statement-breakpoint
ALTER TABLE "assistant_questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "assistant_questions_created_idx" ON "assistant_questions" USING btree ("created_at");
--> statement-breakpoint
REVOKE ALL ON TABLE public.assistant_questions FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.assistant_questions FROM %I', r);
    END IF;
  END LOOP;
END $$;
