"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { activeAdminLink, adminHref, adminSections } from "@/features/admin/navigation";
import { AdminIcon } from "./admin-icon";

export function AdminNavigation({ children }: { children: React.ReactNode }) {
  const params = useSearchParams();
  const active = activeAdminLink(usePathname(), params);
  const current = active?.section;
  return (
    <>
      <nav aria-label="Panel del dueño" className="min-w-0 border-b border-ink/15 bg-white px-3 py-2 lg:border-r lg:border-b-0 lg:px-2 lg:py-5">
        <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:thin] lg:sticky lg:top-5 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0">
          {adminSections.map((group) => (
            <li key={group.label} className="shrink-0">
              <Link href={adminHref(group.links[0][0])} prefetch={false} aria-current={current === group ? "true" : undefined}
                className={`inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-md border border-transparent px-2.5 text-sm font-semibold hover:border-emerald/30 hover:bg-paper-2 lg:flex ${current === group ? "bg-emerald/10 font-bold text-emerald" : ""}`}><AdminIcon name={group.icon} />{group.label}</Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0">
        {current && current.label !== "Inicio" && <p className="border-b border-ink/10 bg-white px-4 py-3 text-sm text-ink/75 sm:px-6"><b className="text-ink">{current.label}</b> · {current.description}</p>}
        {current && current.links.length > 1 && (
          <nav aria-label={current.label} className="flex gap-x-3 overflow-x-auto border-b border-ink/15 px-4 [scrollbar-width:thin] sm:flex-wrap sm:px-6">
            {current.links.map(([path, label]) => (
              <Link key={path} href={adminHref(path)} prefetch={false} aria-current={active?.link[0] === path ? "page" : undefined}
                className={`inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-1 text-sm ${active?.link[0] === path ? "border-emerald font-bold text-emerald" : "border-transparent hover:border-ink/40"}`}>{label}</Link>
            ))}
          </nav>
        )}
        {children}
      </div>
    </>
  );
}
