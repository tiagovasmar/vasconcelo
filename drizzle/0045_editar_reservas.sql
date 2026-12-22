CREATE OR REPLACE FUNCTION "venta_solo_se_anula"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Una venta no se borra: anulala para devolver el stock.' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status = 'agendada' AND OLD.payment_method = 'pendiente'
     AND current_setting('vas.reserva', true) = OLD.id
     AND (to_jsonb(NEW) - ARRAY['scheduled_for','customer_contact','note','total_minor','total_usd_minor'])
       = (to_jsonb(OLD) - ARRAY['scheduled_for','customer_contact','note','total_minor','total_usd_minor']) THEN
    RETURN NEW;
  END IF;
  -- Asociar un perfil no altera el comprobante, sus importes ni sus productos.
  IF (to_jsonb(NEW) - 'customer_id') = (to_jsonb(OLD) - 'customer_id') THEN
    RETURN NEW;
  END IF;
  IF OLD.status = 'agendada' AND NEW.status = 'registrada' AND NEW.sold_on IS NOT NULL AND NEW.payment_method <> 'pendiente'
     AND (to_jsonb(NEW) - ARRAY['status', 'sold_on', 'payment_method', 'received_minor', 'received_usd_minor', 'installments'])
       = (to_jsonb(OLD) - ARRAY['status', 'sold_on', 'payment_method', 'received_minor', 'received_usd_minor', 'installments']) THEN
    RETURN NEW;
  END IF;
  IF OLD.status IN ('registrada', 'agendada') AND NEW.status = 'anulada'
     AND (to_jsonb(NEW) - ARRAY['status', 'voided_at', 'voided_by_email', 'void_reason'])
       = (to_jsonb(OLD) - ARRAY['status', 'voided_at', 'voided_by_email', 'void_reason']) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Una venta no se edita. Solo se permite asociar su cliente, confirmar una entrega agendada o anular una venta vigente.' USING ERRCODE = 'integrity_constraint_violation';
END
$$;

--> statement-breakpoint
CREATE FUNCTION linea_de_reserva() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('vas.reserva', true) = OLD.sale_id
     AND EXISTS (SELECT 1 FROM sales WHERE id=OLD.sale_id AND status='agendada' AND payment_method='pendiente' FOR UPDATE) THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    IF (to_jsonb(NEW) - ARRAY['quantity','unit_price_minor','unit_price_usd_minor','discount_minor','discount_usd_minor','discount_kind','line_total_minor'])
       = (to_jsonb(OLD) - ARRAY['quantity','unit_price_minor','unit_price_usd_minor','discount_minor','discount_usd_minor','discount_kind','line_total_minor'])
       THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'El historial no se edita ni se borra.' USING ERRCODE = 'integrity_constraint_violation';
END
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER sale_lines_inmutable BEFORE UPDATE OR DELETE ON sale_lines
FOR EACH ROW EXECUTE FUNCTION linea_de_reserva();
