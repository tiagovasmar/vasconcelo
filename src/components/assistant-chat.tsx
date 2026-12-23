"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { MAX_HISTORY, MAX_MESSAGE, MAX_QUESTIONS, whatsappHref, type AssistantMode, type AssistantProduct, type AssistantReply } from "@/features/asistente/modelo";
import { AssistantAvatar } from "./assistant-avatar";
import { SafeImage } from "./safe-image";

type Message = { id: number; role: "user" | "assistant"; text: string; sig?: string; products?: AssistantProduct[]; handover?: boolean };
const STARTERS = ["¿Qué me conviene para empezar?", "¿Cuánto sale el envío?", "¿Qué tienen en japonés?"];
const FAILED = "No pude responderte. Probá de nuevo o escribinos por WhatsApp.";

/** Conversación con el asistente. La usan el globo de la tienda y la prueba del panel. No se guarda en el navegador: al recargar empieza de cero. */
export function AssistantChat({ whatsapp, onNavigate, autoFocus = false }: { whatsapp: string | null; onNavigate?: () => void; autoFocus?: boolean }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<AssistantMode>("chat");
  const conversation = useRef("");
  const next = useRef(0);
  const log = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const questions = messages.filter((m) => m.role === "user").map((m) => m.text);
  const closed = mode === "whatsapp" || questions.length >= MAX_QUESTIONS;

  useEffect(() => { if (autoFocus) field.current?.focus(); }, [autoFocus]);
  // Con cada mensaje se ve desde el principio de la última respuesta, aunque traiga productos.
  useEffect(() => {
    const box = log.current, last = box?.querySelector<HTMLElement>("[data-ultimo]");
    if (box && last) box.scrollTop = last.offsetTop - box.offsetTop - 12;
  }, [messages, busy]);

  async function send(raw: string) {
    const message = raw.trim();
    if (!message || busy || closed) return;
    conversation.current ||= crypto.randomUUID();
    const history = messages.slice(-MAX_HISTORY).map(({ role, text: t, sig }) => ({ role, text: t, ...(sig ? { sig } : {}) }));
    setMessages((m) => [...m, { id: next.current++, role: "user", text: message }]);
    setText(""); setBusy(true);
    let answer: Omit<Message, "id" | "role"> = { text: FAILED, handover: true };
    try {
      const response = await fetch("/api/asistente", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversation: conversation.current, message, history }) });
      const data = await response.json().catch(() => null) as (AssistantReply & { error?: { message?: string } }) | null;
      if (response.ok && data?.text) { answer = data; setMode(data.mode); }
      else if (data?.error?.message) answer = { text: data.error.message, handover: true };
    } catch { /* sin conexión: queda el aviso */ }
    setMessages((m) => [...m, { id: next.current++, role: "assistant", text: answer.text, sig: answer.sig, products: answer.products, handover: answer.handover }]);
    setBusy(false);
  }

  const contact = (label: string) => whatsapp
    ? <a href={whatsappHref(whatsapp, questions)} target="_blank" rel="noopener noreferrer" data-testid="asistente-whatsapp" className="inline-flex min-h-11 items-center rounded-lg bg-emerald px-4 text-sm font-bold text-paper hover:bg-ink">{label}</a>
    : <Link href="/como-comprar" onClick={onNavigate} className="inline-flex min-h-11 items-center rounded-lg bg-emerald px-4 text-sm font-bold text-paper hover:bg-ink">Ver cómo comprar</Link>;

  return <div className="flex min-h-0 flex-1 flex-col" data-testid="asistente-chat">
    <div ref={log} role="log" aria-live="polite" aria-label="Conversación" className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3 text-[15px] leading-relaxed">
      <div className="flex items-end gap-2"><AssistantAvatar className="h-16 w-16" /><p className="rounded-2xl rounded-bl-sm bg-white px-3.5 py-2.5">¡Hola! Soy el asistente automático de la tienda. Te ayudo a elegir y a resolver dudas de envío y pago.</p></div>
      {!messages.length && <div className="flex flex-wrap gap-2">{STARTERS.map((s) => <button key={s} type="button" onClick={() => void send(s)} className="min-h-11 rounded-full border border-emerald/40 bg-white px-3.5 text-left text-sm font-semibold text-emerald hover:border-emerald">{s}</button>)}</div>}
      {messages.map((m, i) => m.role === "user"
        ? <p key={m.id} data-ultimo={i === messages.length - 1 ? "" : undefined} className="ml-auto w-fit max-w-[88%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm bg-emerald px-3.5 py-2.5 text-paper"><span className="sr-only">Vos: </span>{m.text}</p>
        : <div key={m.id} data-ultimo={i === messages.length - 1 ? "" : undefined} className="space-y-2">
          <div className="flex items-start gap-2"><AssistantAvatar className="h-8 w-8" /><p className="min-w-0 whitespace-pre-wrap break-words rounded-2xl rounded-tl-sm bg-white px-3.5 py-2.5"><span className="sr-only">Asistente: </span>{m.text}</p></div>
          {m.products && m.products.length > 0 && <ul className="divide-y divide-ink/10 rounded-xl bg-white">{m.products.map((p) => <li key={p.href}>
            <Link href={p.href} onClick={onNavigate} className="flex items-center gap-3 p-2 hover:bg-ink/5" data-testid="asistente-producto">
              <SafeImage src={p.image} alt={p.imageAlt} width={56} height={56} sizes="56px" className="h-14 w-14 shrink-0 object-contain" fallback={<span aria-hidden="true" className="h-14 w-14 shrink-0 rounded bg-ink/10" />} />
              <span className="min-w-0 flex-1"><span className="line-clamp-2 text-sm font-semibold leading-snug">{p.title}</span><span className="block text-xs text-ink/70">{p.detail}</span></span>
              <span className="max-w-[5.5rem] shrink-0 text-right text-sm font-bold">{p.price}</span>
            </Link></li>)}</ul>}
          {m.handover && !closed && contact("Seguir por WhatsApp")}
        </div>)}
      {busy && <div className="flex items-start gap-2"><AssistantAvatar className="h-8 w-8" /><p className="rounded-2xl rounded-tl-sm bg-white px-3.5 py-2.5 text-ink/70">Escribiendo…</p></div>}
    </div>
    <div className="border-t border-ink/15 p-3">
      {closed ? <div className="flex flex-wrap items-center gap-3"><p className="flex-1 text-sm">Sigamos por WhatsApp.</p>{contact("Abrir WhatsApp")}</div>
        : <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          <label className="min-w-0 flex-1"><span className="sr-only">Tu pregunta</span>
            <textarea ref={field} value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={MAX_MESSAGE} placeholder="Escribí tu pregunta"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text); } }}
              className="block max-h-28 min-h-11 w-full resize-none rounded-lg border border-ink/30 bg-white px-3 py-2.5 text-base [field-sizing:content]" /></label>
          <button type="submit" disabled={busy || !text.trim()} className="min-h-11 rounded-lg bg-emerald px-4 text-sm font-bold text-paper hover:bg-ink disabled:opacity-50">Enviar</button>
        </form>}
      <p className="mt-2 text-xs text-ink/70">Puede equivocarse. No escribas datos personales. <Link href="/privacidad" onClick={onNavigate} className="underline">Privacidad</Link></p>
    </div>
  </div>;
}
