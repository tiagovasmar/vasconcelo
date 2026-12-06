import { getDb } from "@/db/client";
import { accountingAccounts } from "@/db/schema";
import { allMovements, filterMovements, movementsCsv, registerManualExpense, registerTransfer, setOpeningBalance, voidTransfer } from "@/features/contabilidad/ledger";
import { parseAccountingPeriod } from "@/features/contabilidad/period";
import { deleteTemplate, loadTemplate, saveTemplate } from "@/features/contabilidad/plantillas";
import { SaleError } from "@/features/sales/errors";
import { adminAction } from "@/server/admin-api";
import { adminFromRequest } from "@/server/admin";

export const runtime = "nodejs";

/** Gastos manuales con cuenta, transferencias entre cuentas propias y saldos iniciales. */
export function POST(req: Request) {
  return adminAction(req, "contabilidad-movimientos", async ({ body, user }) => {
    const b = (body ?? {}) as Record<string, unknown>;
    const db = getDb();
    switch (b.action) {
      case "expense": return registerManualExpense(db, b, user.email);
      case "transfer": return registerTransfer(db, b, user.email);
      case "void_transfer": return voidTransfer(db, b, user.email);
      case "opening": return setOpeningBalance(db, b);
      case "template_save": return saveTemplate(db, b, user.email);
      case "template_delete": return deleteTemplate(db, b, user.email);
      case "template_load": return loadTemplate(db, b, user.email);
      default: throw new SaleError(400, "invalid_input", "Acción desconocida.");
    }
  }, { limit: 60 });
}

/** CSV de los movimientos filtrados: misma función y mismos filtros que la pantalla, así los totales coinciden. */
export async function GET(req: Request) {
  const auth = await adminFromRequest(req);
  if (!("user" in auth)) return new Response("No autorizado", { status: auth.status });
  const url = new URL(req.url);
  const p = url.searchParams;
  const mes = p.get("mes");
  const range = mes && /^\d{4}-\d{2}$/.test(mes) ? { from: `${mes}-01`, to: new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10) } : null;
  const { period } = range ? parseAccountingPeriod(range.from, range.to) : parseAccountingPeriod(p.get("desde") ?? undefined, p.get("hasta") ?? undefined);
  const db = getDb();
  const [all, accounts] = await Promise.all([allMovements(db), db.select().from(accountingAccounts)]);
  const list = filterMovements(all, { ...period, account: p.get("cuenta") ?? "", currency: p.get("moneda") ?? "", category: p.get("categoria") ?? "", origin: p.get("origen") ?? "", q: p.get("q") ?? "" });
  const csv = movementsCsv(list, new Map(accounts.map((a) => [a.id, a.name])));
  const name = `movimientos-${period.from ?? "inicio"}-${period.to ?? "hoy"}.csv`;
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
}
