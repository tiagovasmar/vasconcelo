import { AdminForm } from "@/components/admin-form";
import { expenseMoneyFields } from "@/components/expense-money-fields";

export function ManualExpenseForm({accounts, cycleId, autoRate = false}:{cycleId?:string; autoRate?: boolean; accounts: {id:string;active:boolean;name:string;currency:string}[]}) {
  return <AdminForm endpoint="/api/admin/contabilidad/movimientos" fixed={{ action: "expense", cycleId }} submit="Registrar gasto" ok="Gasto registrado." testId="form-gasto-manual" fields={[
            { name: "spentAt", label: "Fecha", type: "date", required: true },
            ...expenseMoneyFields().filter(field => !autoRate || field.name !== "rateText"),
            { name: "description", label: "Concepto", required: true, maxLength: 300 },
            { name: "category", label: "Categoría", type: "select", required: true, options: [["general", "Gastos generales"], ["publicidad", "Publicidad"], ["mercaderia", "Mercadería"], ["envio", "Envíos"], ["impuestos", "Impuestos"]].map(([value, label]) => ({ value, label })) },
            { name: "accountId", label: "Cuenta", ...(cycleId ? { defaultValue:"tarjeta-credito-ars",help:"Solo los gastos pagados con tarjeta se agregan a este ciclo." } : {}), type: "select", required: true, options: accounts.filter((a) => a.active).map((a) => ({ value: a.id, label: a.name.includes(a.currency) ? a.name : `${a.name} (${a.currency})` })) },
            { name: "pending", label: "Todavía no está pagado (pendiente)", type: "checkbox" },
            { name: "note", label: "Observación (opcional)", type: "textarea", optional: true, maxLength: 300 },
          ]} />;
}
