CREATE TABLE "inquiry_attributions" (
	"inquiry_id" text PRIMARY KEY NOT NULL,
	"channel" text NOT NULL,
	"intent" text NOT NULL,
	"utm_source" text,
	"utm_medium" text,
	"utm_campaign" text,
	"utm_content" text,
	"utm_term" text,
	"created_at" bigint NOT NULL,
	CONSTRAINT "inquiry_attributions_intent_check" CHECK ("inquiry_attributions"."intent" in ('consulta', 'pedido'))
);
--> statement-breakpoint
ALTER TABLE "inquiry_attributions" ADD CONSTRAINT "inquiry_attributions_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inquiry_attributions_channel_idx" ON "inquiry_attributions" USING btree ("channel","created_at");--> statement-breakpoint
-- Igual que las demás tablas internas: la API pública de Supabase no expone el origen de las consultas.
DO $$
DECLARE
  role_name text;
BEGIN
  ALTER TABLE public.inquiry_attributions ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON TABLE public.inquiry_attributions FROM PUBLIC;
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.inquiry_attributions FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;
