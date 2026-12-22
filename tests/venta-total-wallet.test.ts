import { afterEach, expect, it, vi } from "vitest";
import { allocateSaleTotal } from "../src/features/sales/final-total";
import { walletCheckout, releaseWalletOrders } from "../src/features/inquiries/mercadopago";

it("tres cajas con descuento global en pesos", () => {
  expect(allocateSaleTotal([{ quantity: 3, listMinor: 10000000 }], 28000000, 100)).toEqual([{unit: 10000000, off: 2000000}]);
});
it("prorratea varios productos en USD y conserva cada centavo", () => {
  const rows = [{ quantity: 2, listMinor: 8000 }, { quantity: 1, listMinor: 16000 }];
  const out = allocateSaleTotal(rows, 30001, 1)!;
  expect(out.map((l,i) => l.unit * rows[i].quantity - l.off)).toEqual([15001,15000]);
});
it("sin lista reparte por unidad y rechaza fracciones de pesos", () => {
  const rows = [{ quantity: 3, listMinor: 0 }];
  expect(allocateSaleTotal(rows, 10001, 100)).toBeNull();
  expect(allocateSaleTotal(rows, 10000, 100)).toEqual([{ unit: 3400, off: 200 }]);
  expect(allocateSaleTotal(rows, 0, 1)).toBeNull();
});
afterEach(() => vi.unstubAllGlobals());
const config = { origin: "https://example.org", token: "test" };
it("crea la order por el total en ARS y excluye también medios nuevos y billeteras", async () => {
  const url = "https://www.mercadopago.com.ar/checkout/v1/redirect?order_id=ORDFICTICIA";
  const request = vi.fn().mockResolvedValueOnce(Response.json([{ payment_type_id: "account_money" }, { payment_type_id: "new_type" }, { payment_type_id: "digital_wallet" }]))
    .mockImplementationOnce((to, init) => {
      expect(to).toBe("https://api.mercadopago.com/v1/orders");
      expect(init.headers["X-Idempotency-Key"]).toMatch(/^[0-9a-f-]{36}$/);
      const data = JSON.parse(init.body);
      expect(data).toMatchObject({ type: "online", processing_mode: "manual", total_amount: "123.45", external_reference: "TT-TEST", expiration_time: "PT30M", items: [{ unit_price: "123.45", quantity: 1 }] });
      const types = data.config.payment_method.not_allowed_types;
      expect(types).toEqual(expect.arrayContaining(["credit_card", "prepaid_card", "debit_card", "consumer_credits", "new_type", "wallet"]));
      expect(types).not.toContain("account_money");
      return Response.json({ checkout_url: url, config: data.config }, { status: 201 });
    });
  vi.stubGlobal("fetch", request);
  expect(await walletCheckout("TT-TEST", 12345, config)).toBe(url);
});
it("no redirige sin restricciones confirmadas, a otro sitio o sin configuración", async () => {
  const methods = () => Response.json([{ payment_type_id: "credit_card" }]);
  const request = vi.fn().mockResolvedValueOnce(methods()).mockResolvedValueOnce(Response.json({ checkout_url: "https://www.mercadopago.com.ar/" }))
    .mockResolvedValueOnce(methods()).mockImplementationOnce((_, init) => Response.json({ checkout_url: "https://otro.example/", config: JSON.parse(init.body).config }));
  vi.stubGlobal("fetch", request);
  expect(await walletCheckout("TT-TEST", 100, null)).toBeNull();
  expect(request).not.toHaveBeenCalled();
  expect(await walletCheckout("TT-TEST", 100, config)).toBeNull();
  expect(await walletCheckout("TT-TEST", 100, config)).toBeNull();
});
it("antes de dar otro enlace cancela los que quedaron sin pagar y respeta un pago acreditado o en curso", async () => {
  const order = (status: string, status_detail = status) => ({ id: "ORD000001", status, status_detail, external_reference: "TT-TEST" });
  const answer = (data: unknown, status = 200, cancel = 200) => {
    const f = vi.fn().mockImplementation(async (url: string) => url.endsWith("/cancel") ? Response.json({}, { status: cancel }) : Response.json(data, { status }));
    vi.stubGlobal("fetch", f);
    return () => f.mock.calls.filter(([url]) => url.endsWith("/cancel")).length;
  };
  const state = () => releaseWalletOrders("TT-TEST", config);
  let cancels = answer({ data: [] });
  expect(await state()).toBe("none");
  cancels = answer({ data: [order("canceled"), order("failed")] });
  expect(await state()).toBe("none");
  expect(cancels()).toBe(0);
  cancels = answer({ data: [order("created"), order("action_required", "waiting_payment")] });
  expect(await state()).toBe("none");
  expect(cancels()).toBe(2);
  for (const o of [order("processed", "accredited"), order("processing"), order("action_required", "waiting_transfer"), order("refunded")]) {
    cancels = answer({ data: [order("created"), o] });
    expect(await state(), o.status).toBe("exists");
    expect(cancels()).toBe(0);
  }
  answer({ data: [order("created")] }, 200, 409);
  expect(await state()).toBe("unknown");
  answer({}, 401);
  expect(await state()).toBe("unknown");
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("sin red")));
  expect(await state()).toBe("unknown");
  expect(await releaseWalletOrders("TT-TEST", null)).toBe("unknown");
});
