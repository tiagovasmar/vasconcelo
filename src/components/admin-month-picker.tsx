"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

const label = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" });
const nameOf = (month: string) => { const text = label.format(new Date(`${month}-01T00:00:00Z`)); return text[0].toUpperCase() + text.slice(1); };

/** Selector de mes con flechas. `months` va del más nuevo al más viejo; el primero es el mes actual y no lleva parámetro. */
export function AdminMonthPicker({ month, months, path }: { month: string; months: string[]; path: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const at = months.indexOf(month), url = (m: string) => m === months[0] ? path : `${path}?mes=${m}`;
  const arrow = (target: string | undefined, sign: string, text: string) => target
    ? <Link href={url(target)} prefetch={false} scroll={false} aria-label={`${text}: ${nameOf(target)}`} className="grid h-11 w-11 place-items-center text-xl font-bold text-emerald hover:bg-emerald/10">{sign}</Link>
    : <span aria-hidden="true" className="grid h-11 w-11 place-items-center text-xl text-ink/25">{sign}</span>;
  return <div className="inline-flex items-center overflow-hidden rounded-lg border border-ink/25 bg-white" aria-busy={busy}>
    {arrow(months[at + 1], "‹", "Mes anterior")}
    <select aria-label="Mes de facturación" value={month} disabled={busy} onChange={(e) => { const next = e.target.value; start(() => router.push(url(next), { scroll: false })); }}
      className="min-h-11 border-x border-ink/15 bg-white px-2 text-base font-semibold sm:text-sm">{months.map((m) => <option key={m} value={m}>{nameOf(m)}</option>)}</select>
    {arrow(months[at - 1], "›", "Mes siguiente")}
  </div>;
}
