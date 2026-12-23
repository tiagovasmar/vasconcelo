import { AdminAssistantSettings } from "@/components/admin-assistant-settings";
import { AssistantChat } from "@/components/assistant-chat";
import { getDb } from "@/db/client";
import { assistantPanel } from "@/features/asistente/servicio";
import { getWhatsappNumber } from "@/features/inquiries/config";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
const usd = (n: number) => `USD ${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (t: number) => new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Buenos_Aires" }).format(t);

export default async function AssistantPage() {
  await requireAdmin("/admin/marketing/asistente");
  const p = await assistantPanel(getDb());
  const whatsapp = await getWhatsappNumber();
  const { enabled, capUsdMinor } = p.settings;
  const state = !enabled ? "Apagado" : p.full ? "Llegó al tope: solo WhatsApp" : p.ready ? "Activo en la tienda" : "Sin clave de IA: solo WhatsApp";
  const box = "rounded-xl border border-ink/15 bg-white p-4";
  return <div className="mx-auto max-w-[1680px] px-4 py-6 sm:px-6">
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Asistente de la tienda</h1>
    <p className="text-sm text-ink/75">Responde a los clientes con tu catálogo y tus condiciones. Si no sabe, los manda a tu WhatsApp.</p>
    {p.simulated && <p className="mt-3 rounded-lg bg-gold/25 p-3 text-sm font-semibold">Vista de prueba: las respuestas son simuladas, sin IA ni gasto real.</p>}
    {!p.ready && <p className="mt-3 rounded-lg bg-gold/25 p-3 text-sm">Falta la clave de la IA en Netlify (ANTHROPIC_API_KEY). Es la misma que usa la lectura de la tarjeta.</p>}
    <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
      <div className="space-y-4">
        <section className={`${box} flex flex-wrap items-end justify-between gap-4`}>
          <div><h2 className="text-xs font-semibold text-ink/75">Estado</h2><p className={`text-xl font-bold ${enabled && !p.full && p.ready ? "text-emerald" : ""}`} data-testid="asistente-estado">{state}</p>
            <p className="text-sm text-ink/75">Gastó {usd(p.spentUsd)}{capUsdMinor !== null && ` de ${usd(capUsdMinor / 100)}`} este mes</p></div>
          <AdminAssistantSettings key={`${enabled}-${capUsdMinor}`} initial={p.settings} ready={p.ready} />
        </section>
        <section className={box}><h2 className="font-semibold">Buscaron y no lo tenés</h2><p className="text-xs text-ink/75">Últimos 90 días, por cantidad de personas</p>
          {p.wanted.length ? <ol className="mt-2 divide-y divide-ink/10 text-sm" data-testid="asistente-buscados">{p.wanted.map((w) => <li key={w.name} className="flex justify-between gap-3 py-2"><span className="min-w-0 break-words">{w.name}</span><b>{w.people}</b></li>)}</ol> : <p className="mt-2 text-sm">Todavía no hay búsquedas sin resultado.</p>}</section>
        <section className={box}><h2 className="font-semibold">Qué preguntan</h2><p className="text-xs text-ink/75">Este mes: {p.people} {p.people === 1 ? "persona" : "personas"}, {p.questions} {p.questions === 1 ? "pregunta" : "preguntas"}. A {p.handover} le ofreció seguir por WhatsApp.</p>
          {p.recent.length ? <ul className="mt-2 max-h-[420px] divide-y divide-ink/10 overflow-y-auto">{p.recent.map((q) => <li key={q.id}><details className="py-1"><summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm"><span className="min-w-0 break-words font-medium">{q.question}</span><span className="shrink-0 text-xs text-ink/70">{when(q.createdAt)}</span></summary><p className="pb-2 text-sm text-ink/80">{q.reply ?? "Sin respuesta"}</p></details></li>)}</ul> : <p className="mt-2 text-sm">Todavía no hay preguntas.</p>}</section>
      </div>
      <section aria-labelledby="probar" className="flex h-[560px] flex-col overflow-hidden rounded-xl border border-ink/15 bg-paper">
        <div className="bg-ink px-4 py-2.5 text-paper"><h2 id="probar" className="text-sm font-bold">Probalo acá</h2><p className="text-xs text-paper/80">Funciona aunque esté apagado. Gasta del mismo tope.</p></div>
        {capUsdMinor === null ? <p className="p-4 text-sm">Guardá primero un tope de gasto.</p> : <AssistantChat whatsapp={whatsapp} />}
      </section>
    </div>
  </div>;
}
