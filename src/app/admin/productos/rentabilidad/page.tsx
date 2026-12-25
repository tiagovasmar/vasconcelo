import { redirect } from "next/navigation";

/** Se unificó con «Costos» (25/12/2026). Los enlaces viejos siguen funcionando. */
export default function Page() {
  redirect("/admin/productos/costos");
}
