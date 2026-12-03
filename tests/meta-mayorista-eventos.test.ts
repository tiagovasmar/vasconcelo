import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wholesaleMetaData } from "@/features/meta/model";

/** Navegador mínimo: solo lo que lee el cliente de Meta. */
function fakeBrowser(choice: "granted" | "denied" | null) {
  const storage = new Map<string, string>(choice ? [["vas-meta-choice-v1", choice]] : []);
  const calls: unknown[][] = [];
  const fbq = Object.assign((...args: unknown[]) => { calls.push(args); }, { queue: [], loaded: true, version: "2.0" });
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("localStorage", { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v) });
  vi.stubGlobal("location", { pathname: "/mayoristas/catalogo", search: "", protocol: "http:", hostname: "localhost" });
  vi.stubGlobal("document", { cookie: "", head: { appendChild: () => {} }, createElement: () => ({}) });
  vi.stubGlobal("window", { fbq, _fbq: fbq, dispatchEvent: () => true });
  return { calls, storage };
}

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe("eventos mayoristas de Meta", () => {
  it("solo manda canal, cantidad e IDs de producto", () => {
    expect(wholesaleMetaData("directo", [{ productId: "a", quantity: 4 }, { productId: "b", quantity: 2 }, { productId: "a", quantity: 1 }, { productId: "c", quantity: 0 }]))
      .toEqual({ channel: "directo", num_items: 7, content_ids: ["a", "b"] });
  });

  it("usa trackSingleCustom, deduplica por ID y por pedido aunque se recargue", async () => {
    const { calls } = fakeBrowser("granted");
    const meta = await import("@/features/meta/client");
    meta.configureMeta({ enabled: true, pixelId: "123456789012345" });
    expect(meta.startMeta()).toBe(true);
    const data = wholesaleMetaData("cuenta", [{ productId: "p1", quantity: 6 }]);
    meta.trackMeta("WholesaleOrderSubmitClick", data, "wholesale-click:k1");
    meta.trackMeta("WholesaleOrderSubmitClick", data, "wholesale-click:k1"); // doble toque con el mismo intento
    meta.trackMeta("WholesaleOrderSubmitted", data, "wholesale-submitted:MY-AAAA", true);
    meta.trackMeta("Lead", {}, "lead:MY-AAAA", true);
    vi.resetModules(); // recarga de la página: el Set en memoria se pierde, localStorage no
    const again = await import("@/features/meta/client");
    again.configureMeta({ enabled: true, pixelId: "123456789012345" });
    again.startMeta();
    again.trackMeta("WholesaleOrderSubmitted", data, "wholesale-submitted:MY-AAAA", true);
    const sent = calls.filter((c) => String(c[0]).startsWith("trackSingle"));
    expect(sent.map((c) => [c[0], c[2]])).toEqual([["trackSingleCustom", "WholesaleOrderSubmitClick"], ["trackSingleCustom", "WholesaleOrderSubmitted"], ["trackSingle", "Lead"]]);
    expect(sent[0][3]).toEqual({ channel: "cuenta", num_items: 6, content_ids: ["p1"] });
    expect(sent[0][4]).toEqual({ eventID: "wholesale-click:k1" });
  });

  it("sin consentimiento no manda nada", async () => {
    const { calls } = fakeBrowser("denied");
    const meta = await import("@/features/meta/client");
    meta.configureMeta({ enabled: true, pixelId: "123456789012345" });
    expect(meta.startMeta()).toBe(false);
    meta.trackMeta("WholesaleOrderSubmitClick", wholesaleMetaData("directo", [{ productId: "p1", quantity: 6 }]), "wholesale-click:k2");
    meta.trackMeta("WholesaleWhatsAppClick", wholesaleMetaData("directo", [{ productId: "p1", quantity: 6 }]), "opaque-whatsapp-order-id", true);
    expect(calls.filter((c) => String(c[0]).startsWith("trackSingle"))).toEqual([]);
  });

  it("mide el clic de WhatsApp como conversión separada y lo deduplica por pedido", async () => {
    const { calls } = fakeBrowser("granted");
    const meta = await import("@/features/meta/client");
    meta.configureMeta({ enabled: true, pixelId: "123456789012345" });
    expect(meta.startMeta()).toBe(true);
    const data = wholesaleMetaData("directo", [{ productId: "p1", quantity: 3 }]);
    meta.trackMeta("WholesaleWhatsAppClick", data, "opaque-whatsapp-order-id", true);
    meta.trackMeta("WholesaleWhatsAppClick", data, "opaque-whatsapp-order-id", true);
    expect(calls.filter((call) => call[2] === "WholesaleWhatsAppClick")).toEqual([
      ["trackSingleCustom", "123456789012345", "WholesaleWhatsAppClick", data, { eventID: "opaque-whatsapp-order-id" }],
    ]);
  });

  it("un píxel que falla no lanza", async () => {
    fakeBrowser("granted");
    const meta = await import("@/features/meta/client");
    meta.configureMeta({ enabled: true, pixelId: "123456789012345" });
    meta.startMeta();
    (window as unknown as { fbq: unknown }).fbq = () => { throw new Error("bloqueado"); };
    expect(() => meta.trackMeta("WholesaleOrderSubmitClick", {}, "wholesale-click:k3")).not.toThrow();
  });
});
