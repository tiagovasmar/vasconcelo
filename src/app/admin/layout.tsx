import "./mobile.css";
import "./lists.css";
import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { AdminNavigation } from "@/components/admin-navigation";
import { AdminProgress } from "@/components/admin-progress";
import { AdminNotificationsLink } from "@/components/admin-notifications";
import { store } from "@/content/store";

export const metadata: Metadata = { title: "Panel del dueño", robots: { index: false, follow: false } };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="admin-shell min-h-dvh bg-paper" data-testid="admin-centro-operaciones">
      <Suspense fallback={null}><AdminProgress /></Suspense>
      <div>
        <header className="panel-header flex min-h-16 flex-wrap items-center justify-between gap-2 bg-emerald px-4 py-3 text-paper sm:px-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Link href="/admin" className="display text-xl italic tracking-tight" aria-label={`${store.name}, inicio del administrador`}>{store.name}</Link>
            <span className="hidden lg:block eyebrow text-gold">Panel del dueño</span>
          </div>
          <form action="/admin/buscar" role="search" className="order-3 flex w-full gap-1 sm:order-none sm:w-auto sm:flex-1 sm:max-w-sm">
            <input type="search" name="q" placeholder="Buscar…" title="Buscar venta, cliente o producto" aria-label="Buscar en el panel" className="min-h-10 min-w-0 flex-1 rounded-md border border-paper/30 bg-paper/95 px-3 text-sm text-ink placeholder:text-ink/55" />
            <button aria-label="Buscar" className="min-h-10 rounded-md bg-gold px-3 text-sm font-semibold text-ink">
              <svg className="lg:hidden" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
              <span className="hidden lg:inline">Buscar</span>
            </button>
          </form>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <AdminNotificationsLink />
            <Link href="/" className="hidden lg:inline-flex min-h-10 items-center text-sm underline-offset-4 hover:underline">Ver la tienda ↗</Link>
          </div>
        </header>
        <div className="grid min-h-[calc(100dvh-4rem)] min-w-0 grid-cols-[minmax(0,1fr)] lg:grid-cols-[13rem_minmax(0,1fr)]">
          <Suspense fallback={<div className="min-w-0 lg:col-span-2">{children}</div>}>
            <AdminNavigation>{children}</AdminNavigation>
          </Suspense>
        </div>
      </div>
    </div>
  );
}
