import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";
import { transferencia } from "@/content/transferencia";

export type QuoteLine = { title:string; quantity:number; unit:number };
export function quote(lines:QuoteLine[], currency:"ARS"|"USD", name:string, discount:number, shipping:number) {
  if (!lines.length || !Number.isInteger(discount) || discount<0 || discount>10000 || !Number.isSafeInteger(shipping) || shipping<0 ||
    lines.some(l=>!l.title.trim() || !Number.isSafeInteger(l.unit) || l.unit<=0 || !Number.isInteger(l.quantity) || l.quantity<1 || l.quantity>9999)) return null;
  const subtotal=lines.reduce((n,l)=>n+l.quantity*l.unit,0);
  const reduction=Math.round(subtotal*discount/10000);
  const total=subtotal-reduction+shipping;
  if (!Number.isSafeInteger(subtotal*10000) || !Number.isSafeInteger(total)) return null;
  const money=currency==="USD"?formatUSD:formatARS;
  const text=[name.trim()?"¡Hola, "+name.trim()+"!":"¡Hola!", "Presupuesto · Vasconcelo TCG", "",
    ...lines.map(l=>l.quantity+" × "+l.title.trim()+" · "+money(l.unit)+" c/u = "+money(l.quantity*l.unit)),
    ...(reduction?["Descuento ("+discount/100+" %) −"+money(reduction)]:[]),
    ...(shipping?["Envío "+money(shipping)]:[]),
    "Total en "+currency+" · "+money(total),"","Transferencia","Alias en pesos · "+transferencia.alias,
    "Alias en dólares · "+transferencia.aliasUsd,"Titular · "+transferencia.titular,"",
    "Antes de transferir, escribime para confirmar disponibilidad y forma de pago. Este presupuesto no reserva stock."].join("\n");
  return {text,subtotal,reduction,total};
}
