"use client";

import { MoneyField } from "@/components/money-field";
import { normalizeRotation } from "@/lib/crop-geometry";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatUSD, parseUsdInput, usdInputText } from "@/features/fx/convert";
import { CropEditor } from "@/components/crop-editor";
import { CARD_FIELDS, FIELD_LABEL, GRADERS, GRADER_LABEL, SINGLE_LANGUAGES, SINGLE_LANGUAGE_LABEL, isDoubtful, type CardField, type FieldMeta } from "@/features/singles/modelo";

type Photo = { id: number; view: string; origin: string; photoSource: string; authorized: boolean; lowResolution: boolean; crop: { x: number; y: number; w: number; h: number } | null; rotation: number; published: boolean };
type Msg = { ok: boolean; text: string } | null;

async function post(body: unknown) {
  const res = await fetch("/api/admin/singles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data?.error?.message ?? "No se pudo completar.") as Error & { code?: string }; e.code = data?.error?.code; throw e; }
  return data;
}

const CONF_TONE = { alta: "bg-emerald/15 text-emerald", media: "bg-amber-100 text-amber-900", baja: "bg-red-100 text-red-800" } as const;
const btn = "min-h-11 rounded-lg px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50";
const input = "mt-1 block min-h-11 w-full rounded-md border bg-white px-3 text-base focus:border-emerald focus:outline-none focus:ring-2 focus:ring-emerald/30";
const PAYMENTS: Array<[string, string]> = [["transferencia", "Transferencia"], ["efectivo", "Efectivo"], ["tarjeta", "Tarjeta · un pago"], ["tarjeta-cuotas", "Tarjeta · cuotas"]];

export function AdminSingleEditor(p: {
  id: string; title: string; display: string; displayLabel: string; status: string; source: string; aiStatus: string; aiNotes: string | null; aiConfigured: boolean;
  values: Record<string, string>; graderOther: string; meta: Record<string, FieldMeta | undefined>; customTitle: string; customDescription: string;
  priceUsdMinor: number | null; suggestedPriceUsdMinor?: number | null; suggestedProvisional?: boolean; manualCostUsdMinor: number | null; reservedFor: string | null; received: boolean; arrived: boolean;
  errors: string[]; warnings: string[]; photos: Photo[]; slug: string; sold: boolean;
}) {
  const router = useRouter();
  const [values, setValues] = useState(p.values);
  const [graderOther, setGraderOther] = useState(p.graderOther);
  const [customTitle, setCustomTitle] = useState(p.customTitle);
  const [customDescription, setCustomDescription] = useState(p.customDescription);
  const [price, setPrice] = useState(usdInputText(p.priceUsdMinor));
  const [cost, setCost] = useState(usdInputText(p.manualCostUsdMinor));
  const [reservedFor, setReservedFor] = useState(p.reservedFor ?? "");
  const [sale, setSale] = useState({ price: usdInputText(p.priceUsdMinor), payment: "transferencia", name: p.reservedFor ?? "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [dupConfirm, setDupConfirm] = useState<string | null>(null);
  const [cropping, setCropping] = useState<Photo | null>(null);

  async function run(fn: () => Promise<string>) {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await fn() });
      router.refresh();
    } catch (e) {
      const err = e as Error & { code?: string };
      if (err.code === "duplicate") setDupConfirm(err.message);
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  }

  function patch(confirmDuplicateCert = false) {
    const out: Record<string, unknown> = {};
    for (const f of CARD_FIELDS) {
      const v = values[f]?.trim() ?? "";
      if (v === (p.values[f] ?? "")) continue;
      out[f] = f === "year" ? (v ? Number(v) : null) : v || null;
    }
    if (graderOther !== p.graderOther) out.graderOther = graderOther || null;
    if (customTitle !== p.customTitle) out.customTitle = customTitle || null;
    if (customDescription !== p.customDescription) out.customDescription = customDescription || null;
    const pr = price.trim() ? parseUsdInput(price) : null;
    if (price.trim() && pr === null) throw new Error("El precio no es válido: escribí dólares, por ejemplo 65 o 65,50.");
    if (pr !== p.priceUsdMinor) out.priceUsdMinor = pr;
    if (p.source === "fotos") {
      const c = cost.trim() ? parseUsdInput(cost) : null;
      if (cost.trim() && c === null) throw new Error("El costo no es válido.");
      if (c !== p.manualCostUsdMinor) out.manualCostUsdMinor = c;
    }
    if (confirmDuplicateCert) out.confirmDuplicateCert = true;
    return out;
  }

  const save = (dup = false) => run(async () => { await post({ op: "editar", id: p.id, patch: patch(dup) }); setDupConfirm(null); return "Guardado."; });
  const confirmField = (f: CardField) => run(async () => { await post({ op: "editar", id: p.id, patch: { confirm: [f] } }); return `Confirmaste «${FIELD_LABEL[f]}».`; });
  const confirmAll = () => run(async () => { await post({ op: "editar", id: p.id, patch: { confirm: CARD_FIELDS.filter((f) => p.meta[f] && !p.meta[f]!.confirmed) } }); return "Confirmaste todos los datos leídos."; });
  const action = (a: string, text: string, extra: Record<string, unknown> = {}) => run(async () => {
    const r = await post({ op: "accion", ids: [p.id], action: a, ...extra });
    if (r.failed.length) throw new Error(r.failed[0].message);
    return text;
  });
  const analyze = (force: boolean) => run(async () => {
    const r = await post({ op: "analizar", id: p.id, force });
    return `${r.cached ? "Se usó la lectura guardada (sin costo)." : "Analizada."}${r.flags.length ? ` ${r.flags.join(" ")}` : ""}`;
  });
  const photoPatch = (photoId: number, body: Record<string, unknown>, text: string) => run(async () => { await post({ op: "foto", photoId, patch: body }); return text; });
  const autoCrop = (photoId: number) => run(async () => {
    const r = await post({ op: "recortar_ia", photoId });
    return r.applied ? `Recortada con IA${r.cached ? " (lectura guardada, sin costo)" : ""}. Revisá la vista previa; si no quedó bien, usá «Recortar a mano».` : r.note ?? "La IA no encontró el producto: recortala a mano.";
  });
  const photoDelete = (photoId: number) => run(async () => { await post({ op: "foto_borrar", photoId }); return "Foto quitada."; });
  const sell = () => run(async () => {
    const pr = parseUsdInput(sale.price);
    if (!pr) throw new Error("Escribí el precio de la venta en dólares.");
    const r = await post({ op: "vender", id: p.id, priceUsdMinor: pr, paymentMethod: sale.payment, customerName: sale.name, idempotencyKey: `single-${p.id}-${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}` });
    return `Venta registrada (${r.sale.id}). Se descontó la unidad.`;
  });

  async function upload(file: File, view: string, own: boolean) {
    await run(async () => {
      const form = new FormData();
      form.set("file", file);
      form.set("singleId", p.id);
      form.set("vista", view);
      form.set("propia", own ? "1" : "0");
      const res = await fetch("/api/admin/singles/fotos", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message ?? "No se pudo subir la foto.");
      return "Foto subida.";
    });
  }

  const doubtful = CARD_FIELDS.filter((f) => isDoubtful(p.meta, f));
  const active = p.status === "publicado" || p.status === "reservado";

  return (
    <div data-testid="single-editor">
      <div className="mt-2 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{p.title}</h1>
          <p className="mt-1 text-sm"><span className="rounded-full bg-ink/10 px-2 py-0.5 font-semibold" data-testid="single-estado">{p.displayLabel}</span>{p.reservedFor ? ` · reservada para ${p.reservedFor}` : ""}{!p.arrived && active ? " · todavía no llegó (se muestra como Próximamente)" : ""}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {p.display !== "borrador" && p.display !== "excluido" && <Link href={`/singles/${p.slug}`} prefetch={false} className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Ver en la tienda ↗</Link>}
          <Link href={`/admin/marketing/historias?singles=${p.id}`} prefetch={false} data-testid="single-historias" className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Generar historias de Instagram</Link>
        </div>
      </div>

      {p.errors.length > 0 && <ul className="mt-3 list-disc rounded-md bg-red-50 py-2 pl-8 pr-3 text-sm text-red-800" aria-label="Falta para publicar">{p.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      {p.warnings.length > 0 && <ul className="mt-2 list-disc rounded-md bg-amber-50 py-2 pl-8 pr-3 text-sm text-amber-900">{p.warnings.map((e) => <li key={e}>{e}</li>)}</ul>}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-3 rounded-md px-3 py-2 text-sm ${msg.ok ? "bg-emerald/10" : "bg-red-50 text-red-800"}`}>{msg.text}</p>}
      {dupConfirm && <button type="button" disabled={busy} onClick={() => save(true)} className={`${btn} mt-2 border border-red-700 bg-white text-red-800`}>Es correcto: guardar igual</button>}

      {!p.sold && (
        <div className="mt-4 flex flex-wrap gap-2" aria-label="Estado">
          {p.status === "borrador" && <button type="button" disabled={busy} onClick={() => action("publicar", "Publicada.")} className={`${btn} bg-emerald text-paper hover:bg-ink`}>Publicar</button>}
          {p.status === "reservado" && <button type="button" disabled={busy} onClick={() => action("liberar", "Liberada: vuelve a estar a la venta.")} className={`${btn} bg-emerald text-paper`}>Liberar reserva</button>}
          {p.status !== "reservado" && p.status !== "excluido" && (
            <span className="flex items-center gap-1">
              <input aria-label="Reservada para" value={reservedFor} onChange={(e) => setReservedFor(e.target.value)} placeholder="Reservada para…" className="min-h-11 w-40 rounded-md border border-ink/40 bg-white px-2 text-base" />
              <button type="button" disabled={busy} onClick={() => action("reservar", "Reservada: nadie más la puede comprar.", { reservedFor })} className={`${btn} border border-ink/30 bg-white`}>Reservar</button>
            </span>
          )}
          {active && <button type="button" disabled={busy} onClick={() => action("borrador", "Retirada de la venta (borrador).")} className={`${btn} border border-ink/30 bg-white`}>Volver a borrador</button>}
          {p.status !== "excluido" ? <button type="button" disabled={busy} onClick={() => action("excluir", "Excluida.")} className={`${btn} border border-ink/30 bg-white`}>Excluir</button>
            : <button type="button" disabled={busy} onClick={() => action("incluir", "Vuelve a borrador.")} className={`${btn} border border-ink/30 bg-white`}>Volver a incluir</button>}
          {!p.arrived || p.received ? <button type="button" disabled={busy} onClick={() => action(p.received ? "no_recibida" : "recibida", p.received ? "Marca de llegada quitada." : "Marcada como recibida: ya se puede comprar.")} className={`${btn} border border-ink/30 bg-white`}>{p.received ? "Quitar «ya la tengo»" : "Ya la tengo en mano"}</button> : null}
        </div>
      )}

      <section className="mt-6 rounded-xl border border-ink/15 bg-white p-4" aria-labelledby="fotos">
        <h2 id="fotos" className="text-lg font-semibold">Fotos</h2>
        <p className="mt-1 text-xs text-ink/60">La tienda recibe una copia recortada y enderezada (sin retocar la carta, la etiqueta ni la calificación). El original queda privado. Podés usar tanto fotos propias como las del proveedor.</p>
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {p.photos.map((ph, k) => (
            <li key={ph.id} className="rounded-lg border border-ink/15 p-2 text-xs">
              <a href={`/api/admin/singles/fotos?id=${ph.id}&modo=original`} target="_blank" rel="noopener noreferrer" title="Ver original (privado)">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/admin/singles/fotos?id=${ph.id}&modo=vista&r=${ph.rotation}-${ph.crop ? `${ph.crop.x}-${ph.crop.y}-${ph.crop.w}` : "c"}`} alt={`Vista previa ${k + 1}`} className="aspect-[3/4] w-full rounded bg-paper object-contain" />
              </a>
              <p className="mt-1 font-semibold">{k === 0 ? "Principal · " : ""}{ph.view} · {ph.photoSource === "foto_propia" ? "foto propia" : "referencia del proveedor"}</p>
              <p className="text-ink/60">{ph.origin === "renglon" ? "De la compra" : ph.origin === "adjunto" ? "Adjunto de la compra" : "Subida"}{ph.published ? " · en la tienda" : ""}</p>
              {ph.lowResolution && <p className="text-amber-800">Baja resolución: conviene reemplazarla.</p>}
              <label className="mt-1 flex min-h-10 items-center gap-2">
                <input type="checkbox" className="size-5" checked={ph.authorized} disabled={busy} onChange={(e) => photoPatch(ph.id, { authorized: e.target.checked }, e.target.checked ? "Foto apta para la tienda." : "La foto ya no se publica.")} />
                Publicar esta foto
              </label>
              <div className="mt-1 flex flex-wrap gap-1">
                {k > 0 && <button type="button" disabled={busy} onClick={() => photoPatch(ph.id, { main: true }, "Ahora es la principal.")} className="min-h-9 rounded border border-ink/20 px-2">Principal</button>}
                {ph.photoSource !== "foto_propia" && <button type="button" disabled={busy} onClick={() => photoPatch(ph.id, { photoSource: "foto_propia" }, "Marcada como foto propia.")} className="min-h-9 rounded border border-ink/20 px-2">Es foto propia</button>}
                <button type="button" disabled={busy} onClick={() => photoPatch(ph.id, { rotation: normalizeRotation(ph.rotation - 90) }, "Girada 90° a la izquierda.")} className="min-h-9 rounded border border-ink/20 px-2" aria-label="Girar 90° a la izquierda">↺ 90°</button>
                <button type="button" disabled={busy} onClick={() => photoPatch(ph.id, { rotation: normalizeRotation(ph.rotation + 90) }, "Girada 90° a la derecha.")} className="min-h-9 rounded border border-ink/20 px-2" aria-label="Girar 90° a la derecha">↻ 90°</button>
                <button type="button" disabled={busy || !p.aiConfigured} onClick={() => autoCrop(ph.id)} className="min-h-9 rounded border border-emerald/50 px-2 font-semibold text-emerald" title={p.aiConfigured ? "La IA marca la cápsula o la carta y se recorta" : "Falta configurar ANTHROPIC_API_KEY"} data-testid="single-recorte-ia">Recortar con IA</button>
                <button type="button" disabled={busy} onClick={() => setCropping(ph)} className="min-h-9 rounded border border-ink/20 px-2" data-testid="single-recorte-manual">Recortar a mano</button>
                {ph.crop && <button type="button" disabled={busy} onClick={() => photoPatch(ph.id, { crop: null }, "Se usa la foto completa.")} className="min-h-9 rounded border border-ink/20 px-2">Sin recorte</button>}
                <button type="button" disabled={busy} onClick={() => photoDelete(ph.id)} className="min-h-9 rounded border border-red-300 px-2 text-red-800">Quitar</button>
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap gap-3 text-sm">
          {([["frente", true, "Subir foto propia del frente"], ["reverso", true, "Subir foto del reverso"], ["frente", false, "Subir foto de referencia"]] as const).map(([view, own, label]) => (
            <label key={label} className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-ink/30 bg-white px-3 font-semibold hover:border-emerald">
              {label}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f, view, own); e.target.value = ""; }} />
            </label>
          ))}
        </div>
      </section>

      <section className="mt-4 rounded-xl border border-ink/15 bg-white p-4" aria-labelledby="datos">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="datos" className="text-lg font-semibold">Datos de la carta</h2>
          <div className="flex flex-wrap gap-2">
            {!p.sold && <button type="button" disabled={busy || !p.aiConfigured} onClick={() => analyze(p.aiStatus === "analizado")} className={`${btn} border border-ink/30 bg-white`} title={p.aiConfigured ? "" : "Falta configurar ANTHROPIC_API_KEY"}>{p.aiStatus === "analizado" ? "Volver a analizar con IA" : "Analizar con IA"}</button>}
            {doubtful.length > 0 && <button type="button" disabled={busy} onClick={confirmAll} className={`${btn} border border-ink/30 bg-white`}>Confirmar todo lo leído</button>}
          </div>
        </div>
        {p.aiNotes && <p className="mt-2 rounded-md bg-ink/5 px-3 py-2 text-sm">IA: {p.aiNotes}</p>}
        <p className="mt-1 text-xs text-ink/60">Los datos en amarillo o rojo los propuso la IA con dudas: no se usan en la publicación hasta que los confirmes o corrijas. Nunca se completa una calificación ni una certificación que no se lea.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CARD_FIELDS.map((f) => {
            const m = p.meta[f];
            const doubt = isDoubtful(p.meta, f);
            const id = `campo-${f}`;
            return (
              <div key={f}>
                <label htmlFor={id} className="flex items-center gap-2 text-[.7rem] font-bold uppercase tracking-[.12em] text-ink/70">
                  {FIELD_LABEL[f]}
                  {m && m.source === "ia" && <span className={`rounded px-1 text-[.6rem] normal-case tracking-normal ${CONF_TONE[m.confidence]}`}>{m.confirmed ? "confirmado" : `IA · ${m.confidence}`}</span>}
                </label>
                {f === "grader" ? (
                  <select id={id} value={values[f]} disabled={p.sold} onChange={(e) => setValues({ ...values, [f]: e.target.value })} className={`${input} ${doubt ? "border-amber-500" : "border-ink/40"}`}>
                    <option value="">—</option>
                    {GRADERS.map((g) => <option key={g} value={g}>{GRADER_LABEL[g]}</option>)}
                  </select>
                ) : f === "language" ? (
                  <select id={id} value={values[f]} disabled={p.sold} onChange={(e) => setValues({ ...values, [f]: e.target.value })} className={`${input} ${doubt ? "border-amber-500" : "border-ink/40"}`}>
                    <option value="">—</option>
                    {SINGLE_LANGUAGES.map((l) => <option key={l} value={l}>{SINGLE_LANGUAGE_LABEL[l]}</option>)}
                  </select>
                ) : (
                  <input id={id} value={values[f]} disabled={p.sold} inputMode={f === "year" ? "numeric" : undefined} onChange={(e) => setValues({ ...values, [f]: e.target.value })} className={`${input} ${doubt ? "border-amber-500" : "border-ink/40"}`} />
                )}
                {doubt && values[f] === p.values[f] && <button type="button" disabled={busy} onClick={() => confirmField(f)} className="mt-1 min-h-9 text-xs font-semibold underline underline-offset-4">Confirmar «{values[f] || "vacío"}»</button>}
                {f === "grader" && values.grader === "otra" && <input aria-label="Nombre de la certificadora" value={graderOther} onChange={(e) => setGraderOther(e.target.value)} placeholder="Nombre de la empresa" className={`${input} border-ink/40`} />}
              </div>
            );
          })}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="single-precio" className="text-[.7rem] font-bold uppercase tracking-[.12em] text-ink/70">Precio de venta (USD)</label>
            <MoneyField currency="USD"><input id="single-precio" inputMode="decimal" value={price} disabled={p.sold} onChange={(e) => setPrice(e.target.value)} className={`${input} border-ink/40`} /></MoneyField>
            {p.suggestedPriceUsdMinor != null && !p.sold && (
              <p className="mt-1 text-xs text-ink/70" data-testid="single-sugerido">
                Sugerido con 57 % de margen: {formatUSD(p.suggestedPriceUsdMinor)}{p.suggestedProvisional ? " (costo provisional)" : ""}
                {price !== usdInputText(p.suggestedPriceUsdMinor) && <> · <button type="button" className="font-semibold text-emerald underline underline-offset-2" onClick={() => setPrice(usdInputText(p.suggestedPriceUsdMinor!))}>Usar</button></>}
              </p>
            )}
          </div>
          {p.source === "fotos" && (
            <div>
              <label htmlFor="single-costo" className="text-[.7rem] font-bold uppercase tracking-[.12em] text-ink/70">Costo de este ejemplar (USD, solo panel)</label>
              <MoneyField currency="USD"><input id="single-costo" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} className={`${input} border-ink/40`} /></MoneyField>
            </div>
          )}
          <div className="sm:col-span-2">
            <label htmlFor="single-titulo" className="text-[.7rem] font-bold uppercase tracking-[.12em] text-ink/70">Título propio (opcional; vacío = automático)</label>
            <input id="single-titulo" value={customTitle} maxLength={150} onChange={(e) => setCustomTitle(e.target.value)} className={`${input} border-ink/40`} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="single-desc" className="text-[.7rem] font-bold uppercase tracking-[.12em] text-ink/70">Descripción propia (opcional; vacío = automática)</label>
            <textarea id="single-desc" value={customDescription} maxLength={1200} rows={3} onChange={(e) => setCustomDescription(e.target.value)} className={`${input} border-ink/40 py-2`} />
          </div>
        </div>
        <button type="button" disabled={busy} onClick={() => void save()} className={`${btn} mt-3 bg-ink text-paper hover:bg-emerald`}>Guardar datos</button>
      </section>

      {active && !p.sold && (
        <section className="mt-4 rounded-xl border border-ink/15 bg-white p-4" aria-labelledby="venta">
          <h2 id="venta" className="text-lg font-semibold">Registrar venta manual</h2>
          <p className="mt-1 text-xs text-ink/60">Es una venta normal: descuenta esta unidad, entra en Ventas, cobros y contabilidad. Para una preventa de una carta que todavía no llegó, registrala igual y entregala cuando llegue.</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            <label className="text-sm">Precio (USD)<MoneyField currency="USD"><input inputMode="decimal" value={sale.price} onChange={(e) => setSale({ ...sale, price: e.target.value })} className={`${input} border-ink/40`} /></MoneyField></label>
            <label className="text-sm">Pago<select value={sale.payment} onChange={(e) => setSale({ ...sale, payment: e.target.value })} className={`${input} border-ink/40`}>{PAYMENTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label className="text-sm">Cliente (opcional)<input value={sale.name} onChange={(e) => setSale({ ...sale, name: e.target.value })} className={`${input} border-ink/40`} /></label>
          </div>
          <button type="button" disabled={busy} onClick={sell} className={`${btn} mt-3 bg-emerald text-paper hover:bg-ink`}>Registrar venta{parseUsdInput(sale.price) ? ` por ${formatUSD(parseUsdInput(sale.price)!)}` : ""}</button>
        </section>
      )}
      {cropping && (
        <CropEditor
          src={`/api/admin/singles/fotos?id=${cropping.id}&modo=original`}
          title="Recortar la foto"
          initialCrop={cropping.crop}
          initialRotation={cropping.rotation}
          onCancel={() => setCropping(null)}
          onAi={p.aiConfigured ? async () => {
            const r = await post({ op: "recortar_ia", photoId: cropping.id, preview: true });
            return { crop: r.crop, rotation: r.rotation, note: r.note };
          } : undefined}
          onApply={async (crop, rotation) => { await photoPatch(cropping.id, { crop, rotation }, crop ? "Recorte guardado." : "Se usa la foto completa."); setCropping(null); }}
        />
      )}
    </div>
  );
}
