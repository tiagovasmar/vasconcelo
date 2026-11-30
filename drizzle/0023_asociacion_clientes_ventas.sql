CREATE OR REPLACE FUNCTION "venta_solo_se_anula"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Una venta no se borra: anulala para devolver el stock.' USING ERRCODE = 'integrity_constraint_violation';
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
