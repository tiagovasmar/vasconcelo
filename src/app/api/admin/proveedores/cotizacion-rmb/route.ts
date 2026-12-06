import { getDb } from "@/db/client";
import { currentRate } from "@/features/fx/service";
import { SaleError } from "@/features/sales/errors";
import { MAX_QUOTE_RATE, MIN_QUOTE_RATE } from "@/lib/taobao-quote";
import { adminAction } from "@/server/admin-api";

const source = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";

/** Unidades de `code` por USD × 10.000 según la referencia diaria del BCE (el euro hace de puente). */
async function ecbQuote(code: "CNY" | "JPY", min: number, max: number) {
  try {
    const response = await fetch(source, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(4500) });
    if (!response.ok) throw new Error();
    const xml = await response.text();
    const date = xml.match(/\btime=['"](\d{4}-\d{2}-\d{2})['"]/)?.[1];
    const rateOf = (c: string) => Number(xml.match(new RegExp(`\\bcurrency=['"]${c}['"]\\s+rate=['"]([\\d.]+)['"]`))?.[1]);
    const rate = Math.round(rateOf(code) * 10_000 / rateOf("USD"));
    if (!date || !Number.isFinite(rate) || rate < min || rate > max) throw new Error();
    return { date, rate };
  } catch {
    throw new SaleError(503, "not_configured", "No pudimos obtener la cotización de referencia. Podés ingresar la de tu agente.");
  }
}
const rmbQuote = () => ecbQuote("CNY", MIN_QUOTE_RATE, MAX_QUOTE_RATE);
const jpyQuote = () => ecbQuote("JPY", 50 * 10_000, 1_000 * 10_000);

export function POST(req: Request) {
  return adminAction(req, "proveedores-cotizacion-rmb", async () => {
    if (new URL(req.url).searchParams.get("compras") !== "1") return rmbQuote();
    const [rmb, jpy, ars] = await Promise.all([rmbQuote().catch(() => null), jpyQuote().catch(() => null), currentRate(getDb())]);
    return { rmb, jpy, usdToArs10k: ars.rate10k };
  }, { body: false, limit: 15 });
}
