"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { activeAdminLink, adminGroupStarts, adminHref, adminSections } from "@/features/admin/navigation";
import { AdminIcon } from "./admin-icon";

export function AdminNavigation({ children }: { children: React.ReactNode }) {
  const params = useSearchParams();
  const active = activeAdminLink(usePathname(), params);
  const current = active?.section;
  const wholesale = useWholesaleCount(usePathname());
  const menu = useRef<HTMLDialogElement>(null);
  const tabs = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = tabs.current;
    const selected = bar?.querySelector<HTMLElement>('[aria-current="page"]');
    if (bar && selected && bar.scrollWidth > bar.clientWidth) {
      bar.scrollLeft = selected.offsetLeft - bar.offsetLeft - 16;
    }
  }, [active?.link]);
  const badge = (n: number, label: string) => n > 0 && <span className="ml-auto min-w-5 rounded-full bg-vermilion px-1.5 text-center text-xs font-bold leading-5 text-paper" data-testid="contador-mayorista">
    <span aria-hidden="true">{n > 99 ? "99+" : n}</span><span className="sr-only">{n} {label}</span>
  </span>;
  // Un desplegable abierto a la vez: por defecto el de la pantalla actual; al navegar vuelve a ese.
  const at = active?.link[0] ?? "";
  const [toggled, setToggled] = useState<{ at: string; label: string | null } | null>(null);
  const open = toggled?.at === at ? toggled.label : current?.label ?? null;
  const sections = (id: string) => adminSections.map((group) => {
    const on = current === group, many = group.links.length > 1, expanded = many && open === group.label;
    const listId = `${id}-${group.icon}`;
    return (
      <li key={group.label} className={adminGroupStarts.has(group.label) ? "mt-2 border-t border-ink/10 pt-2" : ""}>
        <div className={`flex items-stretch rounded-lg text-[.95rem] font-semibold ${on ? "bg-emerald text-white" : "text-ink/85 hover:bg-emerald/10 hover:text-emerald"}`}>
          <Link href={adminHref(group.links[0][0])} prefetch={false} aria-current={on ? "true" : undefined} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg pl-3">
            <AdminIcon name={group.icon} />{group.label}{group.icon === "wholesale" && badge(wholesale, wholesale === 1 ? "solicitud de pedido nueva" : "solicitudes de pedido nuevas")}
          </Link>
          {many && <button type="button" aria-expanded={expanded} aria-controls={listId} aria-label={`${expanded ? "Ocultar" : "Ver"} las pantallas de ${group.label}`} onClick={() => setToggled({ at, label: expanded ? null : group.label })} className="grid w-10 shrink-0 place-items-center rounded-lg">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className={`transition-transform motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`}><path d="m2 4 4 4 4-4" /></svg>
          </button>}
        </div>
        {many && <ul id={listId} hidden={!expanded} className="my-1 ml-[1.35rem] border-l border-ink/15 pl-2">
          {group.links.map(([path, label]) => {
            const here = active?.link[0] === path;
            return <li key={path}><Link href={adminHref(path)} prefetch={false} aria-current={here ? "page" : undefined}
              className={`flex min-h-11 items-center rounded-md px-2.5 text-sm leading-tight lg:min-h-8 ${here ? "bg-emerald/10 font-bold text-emerald" : "text-ink/75 hover:bg-emerald/10 hover:text-emerald"}`}>{label}{path === "mayoristas/solicitud-de-pedido" && badge(wholesale, "por revisar")}</Link></li>;
          })}
        </ul>}
      </li>
    );
  });
  return (
    <>
      <nav className="panel-dock lg:hidden" aria-label="Accesos rápidos">
        {([["home","Inicio"],["products","Stock"],["sales","Ventas"],["truck","Compras"]] as const).map(([icon,label]) => {
          const section = adminSections.find(s => s.icon === icon)!;
          return <Link key={icon} prefetch={false} href={adminHref(section.links[0][0])} aria-current={section === current ? "true" : undefined}>
            <AdminIcon name={icon} />{label}
          </Link>;
        })}
        <button type="button" aria-haspopup="dialog" onClick={() => menu.current?.showModal()}>
          <svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M2 4h16M2 10h16M2 16h16"/></svg>
          Menú{wholesale > 0 && <span className="absolute top-1 right-2 size-2 rounded-full bg-vermilion" />}
        </button>
      </nav>
      <dialog ref={menu} className="panel-menu" aria-label="Menú del panel" onClick={e => { if(e.target === e.currentTarget) menu.current?.close(); }}>
        <div className="p-4">
          <div className="flex items-center justify-between"><strong className="text-xl">Menú del panel</strong><button className="min-h-11 px-3 font-semibold" onClick={()=>menu.current?.close()}>Cerrar ×</button></div>
          <ul className="grid gap-0.5 py-3" onClick={(e) => { if ((e.target as HTMLElement).closest("a")) menu.current?.close(); }}>{sections("menu-celular")}</ul>
          <Link href="/" className="panel-menu-store" onClick={()=>menu.current?.close()}>Ver la tienda ↗</Link>
        </div>
      </dialog>
      <nav aria-label="Panel del dueño" className="hidden min-w-0 border-r border-ink/15 bg-white px-3 py-4 lg:block">
        <ul className="sticky top-4 grid max-h-[calc(100dvh-2rem)] gap-0.5 overflow-y-auto [scrollbar-width:thin]">
          {sections("menu")}
        </ul>
      </nav>
      <div className="panel-content min-w-0">
        {current && current.links.length > 1 && (
          <nav ref={tabs} aria-label={current.label} className="flex gap-x-3 overflow-x-auto border-b border-ink/15 px-4 [scrollbar-width:thin] sm:flex-wrap sm:px-6 lg:hidden">
            {current.links.map(([path, label]) => (
              <Link key={path} href={adminHref(path)} prefetch={false} aria-current={active?.link[0] === path ? "page" : undefined}
                className={`inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-1 text-sm ${active?.link[0] === path ? "border-emerald font-bold text-emerald" : "border-transparent hover:border-ink/40"}`}>{label}{path === "mayoristas/solicitud-de-pedido" && <span className="ml-1.5">{badge(wholesale, "por revisar")}</span>}</Link>
            ))}
          </nav>
        )}
        {children}
      </div>
    </>
  );
}

/** Solicitudes de pedido mayorista sin revisar. Se actualiza al navegar, cada minuto y al volver a la pestaña. */
function useWholesaleCount(pathname: string) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let request: AbortController | undefined;
    async function update() {
      if (document.hidden) return;
      request?.abort();
      const current = new AbortController();
      request = current;
      try {
        const res = await fetch("/api/admin/mayorista/contador", { cache: "no-store", signal: current.signal });
        if (res.ok) { const data = await res.json(); if (!current.signal.aborted && typeof data.total === "number") setN(data.total); }
      } catch { /* conserva el último número */ }
    }
    void update();
    const timer = window.setInterval(update, 60_000);
    document.addEventListener("visibilitychange", update);
    return () => { request?.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, [pathname]);
  return n;
}
