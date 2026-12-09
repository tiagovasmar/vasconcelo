-- 0034 (08/12/2026): número correlativo de compras, entrega del pedido mayorista al cliente y artículos internos. Solo aditiva: no borra ni cambia datos existentes.
CREATE TABLE "internal_articles" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"code" text,
	"note" text,
	"created_at" bigint NOT NULL,
	"created_by_email" text NOT NULL,
	CONSTRAINT "internal_articles_category" CHECK ("internal_articles"."category" in ('carta', 'accesorio', 'otro')),
	CONSTRAINT "internal_articles_id" CHECK ("internal_articles"."id" like 'interno-%')
);
--> statement-breakpoint
-- Número de compra: las históricas se numeran por orden de creación (empate: id, determinista); las nuevas toman el siguiente de la secuencia.
-- La secuencia nunca devuelve un número dos veces (ni con compras simultáneas ni después de eliminar una).
CREATE SEQUENCE IF NOT EXISTS "cost_purchase_number_seq" AS integer START WITH 1;--> statement-breakpoint
ALTER TABLE "cost_purchases" ADD COLUMN "number" integer;--> statement-breakpoint
WITH ordered AS (SELECT "id", row_number() OVER (ORDER BY "created_at", "id") AS n FROM "cost_purchases")
UPDATE "cost_purchases" p SET "number" = ordered.n FROM ordered WHERE ordered."id" = p."id";--> statement-breakpoint
SELECT setval('cost_purchase_number_seq', COALESCE((SELECT max("number") FROM "cost_purchases"), 0) + 1, false);--> statement-breakpoint
ALTER TABLE "cost_purchases" ALTER COLUMN "number" SET DEFAULT nextval('cost_purchase_number_seq');--> statement-breakpoint
ALTER TABLE "cost_purchases" ALTER COLUMN "number" SET NOT NULL;--> statement-breakpoint
ALTER SEQUENCE "cost_purchase_number_seq" OWNED BY "cost_purchases"."number";--> statement-breakpoint
CREATE UNIQUE INDEX "cost_purchases_number_unique" ON "cost_purchases" USING btree ("number");--> statement-breakpoint
-- Entrega al cliente: independiente del pago. Los pedidos que ya figuraban en la etapa «entregado» quedan marcados con la fecha de esa etapa.
ALTER TABLE "order_tracks" ADD COLUMN "customer_delivered_at" bigint;--> statement-breakpoint
ALTER TABLE "order_tracks" ADD COLUMN "customer_delivered_by_email" text;--> statement-breakpoint
UPDATE "order_tracks" t SET "customer_delivered_at" = COALESCE(
  (SELECT max(e."occurred_at") FROM "order_events" e WHERE e."inquiry_id" = t."inquiry_id" AND e."kind" = 'stage' AND e."stage" = 'entregado'),
  t."updated_at")
WHERE t."stage" = 'entregado' AND t."customer_delivered_at" IS NULL;--> statement-breakpoint
-- Solo el servidor (propietario) lee los artículos internos: la API pública de Supabase no los expone.
DO $$
DECLARE
  role_name text;
BEGIN
  ALTER TABLE public.internal_articles ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON TABLE public.internal_articles FROM PUBLIC;
  REVOKE ALL ON SEQUENCE public.cost_purchase_number_seq FROM PUBLIC;
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.internal_articles FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON SEQUENCE public.cost_purchase_number_seq FROM %I', role_name);
    END IF;
  END LOOP;
END $$;
