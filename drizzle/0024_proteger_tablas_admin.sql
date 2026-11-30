-- Las funciones del servidor acceden como propietario; la API pública de
-- Supabase no debe exponer perfiles, saldos, atribuciones ni reglas internas.
DO $$
DECLARE
  table_name text;
  role_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'promotion_campaigns', 'promotion_uses', 'wholesale_additions',
    'meta_order_attributions', 'meta_conversion_events', 'customers',
    'customer_credit_entries', 'order_losses', 'order_loss_lines'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', table_name);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', table_name, role_name);
      END IF;
    END LOOP;
  END LOOP;
  REVOKE ALL ON SEQUENCE public.order_loss_lines_id_seq FROM PUBLIC;
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON SEQUENCE public.order_loss_lines_id_seq FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;
