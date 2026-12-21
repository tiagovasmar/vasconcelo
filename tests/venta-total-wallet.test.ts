import { afterEach, expect, it, vi } from "vitest";
import { allocateSaleTotal } from "../src/features/sales/final-total";
import { walletCheckout } from "../src/features/inquiries/mercadopago";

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
it("excluye también medios nuevos y usa el total en ARS", async () => {
  const url = "https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=fake";
  const request = vi.fn().mockResolvedValueOnce(Response.json([{payment_type_id: "account_money"}, {payment_type_id: "new_type"}]))
    .mockImplementationOnce((_,init) => {
      const data = JSON.parse(init.body);
      expect(data.items[0].unit_price).toBe(123.45);
      const ids = data.payment_methods.excluded_payment_types.map((t: {id:string}) => t.id);
      expect(ids).toEqual(expect.arrayContaining(["credit_card","prepaid_card","debit_card","new_type"]));
      expect(ids).not.toContain("account_money");
      return Response.json({init_point:url, payment_methods:data.payment_methods});
    });
  vi.stubGlobal("fetch", request);
  expect(await walletCheckout("TT-TEST",12345,config)).toBe(url);
});
it("no redirige sin restricciones confirmadas o sin configuración", async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json([{payment_type_id:"credit_card"}])).mockResolvedValueOnce(Response.json({init_point:"https://www.mercadopago.com.ar/"}));
  vi.stubGlobal("fetch",request);
  expect(await walletCheckout("TT-TEST",100,null)).toBeNull();
  expect(request).not.toHaveBeenCalled();
  expect(await walletCheckout("TT-TEST",100,config)).toBeNull();
});
