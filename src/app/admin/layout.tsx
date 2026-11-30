import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { AdminNavigation } from "@/components/admin-navigation";
import { AdminNotificationsLink } from "@/components/admin-notifications";
import { store } from "@/content/store";

export const metadata: Metadata = { title: "Panel del dueño", robots: { index: false, follow: false } };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper" data-testid="admin-centro-operaciones">
      <div className="mx-auto max-w-[1480px]">
        <header className="flex min-h-16 flex-wrap items-center justify-between gap-2 bg-emerald px-4 py-3 text-paper sm:px-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Link href="/admin" className="display text-xl italic tracking-tight" aria-label={`${store.name}, inicio del administrador`}>{store.name}</Link>
            <span className="eyebrow text-gold">Panel del dueño</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <AdminNotificationsLink />
            <Link href="/" className="inline-flex min-h-10 items-center text-sm underline-offset-4 hover:underline">Ver la tienda ↗</Link>
          </div>
        </header>
        <div className="grid min-h-[calc(100dvh-4rem)] min-w-0 lg:grid-cols-[11rem_minmax(0,1fr)]">
          <Suspense fallback={<div className="min-w-0 lg:col-span-2">{children}</div>}>
            <AdminNavigation>{children}</AdminNavigation>
          </Suspense>
        </div>
      </div>
    </div>
  );
}
