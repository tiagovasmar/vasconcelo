import { z } from "zod";

const mm = z.number().int().positive().max(5000);
const cents = z.number().int().positive().max(1_000_000_000);
export const basisSchema = z.object({
  total: cents.nullable(),
  items: z.array(z.object({
    productId: z.string().min(1),
    units: z.number().int().positive(),
    dims: z.tuple([mm, mm, mm]).nullable(),
    declared: cents.nullable(),
  })).min(1),
});
export type Basis = z.infer<typeof basisSchema>;
export type Suggestion = Omit<Basis,"items"> & {items:Array<Basis["items"][number] & {via?:string;url?:string}>};
type Line = {productId:string; quantity:number};

export function groupedUnits(rows: Line[]) {
  const counts = new Map<string,number>();
  for (const r of rows) counts.set(r.productId,(counts.get(r.productId) ?? 0)+r.quantity);
  return counts;
}

// Milímetros cúbicos y centavos de USD. El divisor volumétrico común se cancela.
export function dispatchWeights(rows: Line[], basis: Basis) {
  const counts = groupedUnits(rows);
  const items = new Map(basis.items.map(i=>[i.productId,i]));
  if (items.size !== counts.size || items.size !== basis.items.length ||
      basis.items.some(i=>counts.get(i.productId)!==i.units)) return null;
  const volume = rows.map(r=>{
    const d = items.get(r.productId)!.dims;
    return d ? r.quantity*d[0]*d[1]*d[2] : 0;
  });
  const taxes = rows.map(r=>r.quantity*(items.get(r.productId)!.declared ?? 0));
  const valid = (v:number[])=>v.every(n=>n>0 && Number.isSafeInteger(n)) && Number.isSafeInteger(v.reduce((a,b)=>a+b,0));
  if (basis.items.some(i=>i.dims) && !valid(volume)) return null;
  if ((basis.total || basis.items.some(i=>i.declared)) &&
      (!valid(taxes) || taxes.reduce((a,b)=>a+b,0)!==basis.total)) return null;
  return {volume: valid(volume)?volume:null, taxes: basis.total?taxes:null};
}
