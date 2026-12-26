import { Sheet } from "@/components/admin-sheet";
import { AdminSheetRow } from "@/components/admin-sheet-row";
import { AdminForm, type FormField } from "@/components/admin-form";
import type { accountingOverview } from "@/features/contabilidad/service";
import { formatARS } from "@/lib/format";
import { expenseMoneyFields } from "@/components/expense-money-fields";

const endpoint = "/api/admin/contabilidad/gastos";
const date = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires" });
const expenseFields: FormField[] = [
  { name: "spentAt", label: "Fecha del gasto", type: "date", required: true },
  ...expenseMoneyFields(),
  { name: "description", label: "Concepto", maxLength: 300, required: true },
];
const payment: FormField = {
  name: "paymentMethod", label: "Medio de pago", type: "select", required: true, options: [
    { value: "efectivo", label: "Efectivo" }, { value: "transferencia", label: "Transferencia" },
    { value: "tarjeta", label: "Tarjeta" }, { value: "otro", label: "Otro" },
  ],
};
const category: FormField = {
  name: "category", label: "Categoría", type: "select", required: true, options: [
    { value: "mercaderia", label: "Producto" }, { value: "envio", label: "Envío" },
    { value: "impuestos", label: "Impuestos" }, { value: "general", label: "Otros" },
    { value: "publicidad", label: "Otros · Publicidad" },
  ],
};
export const paidExpenseFields: FormField[] = [
  { ...expenseFields[0], label: "Fecha de pago" }, ...expenseFields.slice(1), payment,
];

type Expenses = Pick<Awaited<ReturnType<typeof accountingOverview>>, "expenses" | "pendingExpenses" | "pendingSpent">;

export function AdminExpenses({ expenses, pendingExpenses, pendingSpent, filtered }: Expenses & { filtered: boolean }) {
  return (
    <section id="gastos" className="mt-10 grid scroll-mt-4 gap-6 border-t border-ink/20 pt-6 lg:grid-cols-2" aria-labelledby="gastos-title">
      <div id="por-pagar" className="min-w-0 scroll-mt-4 rounded-lg border border-ink/15 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="gastos-title" className="text-lg font-semibold">Gastos por pagar</h2>
          <b data-testid="gastos-por-pagar-total">{formatARS(pendingSpent)}</b>
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold underline">Anotar un gasto pendiente</summary>
          <div className="mt-3">
            <AdminForm endpoint={endpoint} fixed={{ pending: true }} submit="Guardar gasto pendiente" ok="Gasto pendiente registrado." fields={[...expenseFields, category]} testId="gasto-pendiente" />
          </div>
        </details>
        {pendingExpenses.length ? <Sheet label="Gastos por pagar" head={["Gasto", "Categoría", "Importe"]}>
          {pendingExpenses.map((expense) => <tbody key={expense.id} data-testid={`gasto-por-pagar-${expense.id}`}><AdminSheetRow name={expense.description} columns={3} openLabel="Marcar como pagado"
            head={<span className="font-semibold">{expense.description}</span>}
            cells={<><td data-label="Categoría" data-text="">{category.options?.find((option) => option.value === expense.category)?.label}</td><td data-label="Importe"><strong>{formatARS(expense.amountMinor)}</strong></td></>}
            detail={<div className="sheet-form"><AdminForm endpoint={endpoint} method="PATCH" idempotent={false} fixed={{ expenseId: expense.id }}
              fields={[{ name: "paidAt", label: "Fecha de pago", type: "date", required: true }, payment]} submit="Confirmar pago" ok="Gasto pagado." /></div>} /></tbody>)}
        </Sheet> : <p className="mt-3 text-sm text-ink/75">No hay gastos pendientes.</p>}
      </div>

      <div className="min-w-0 rounded-lg border border-ink/15 bg-white p-4">
        <h2 className="text-lg font-semibold">{filtered ? "Gastos pagados del período" : "Últimos gastos pagados"}</h2>
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold underline">Registrar un gasto ya pagado</summary>
          <div className="mt-3">
            <AdminForm endpoint={endpoint} submit="Guardar gasto" ok="Gasto registrado."
              fields={[...paidExpenseFields, category]} />
          </div>
        </details>
        {expenses.length ? <Sheet label="Gastos pagados" head={["Gasto", "Categoría", "Fecha", "Medio", "Importe"]}><tbody>
          {expenses.map((expense) => <tr key={expense.id}>
            <th scope="row" className="font-semibold">{expense.description}</th>
            <td data-label="Categoría" data-text="">{category.options?.find((option) => option.value === expense.category)?.label}</td>
            <td data-label="Fecha">{date.format(expense.paidAt ?? expense.spentAt)}</td>
            <td data-label="Medio" data-text="">{payment.options?.find((option) => option.value === expense.paymentMethod)?.label ?? expense.paymentMethod}</td>
            <td data-label="Importe"><strong>{formatARS(expense.amountMinor)}</strong></td>
          </tr>)}
        </tbody></Sheet> : <p className="mt-3 text-sm text-ink/75">No hay gastos pagados en esta vista.</p>}
      </div>
    </section>
  );
}
