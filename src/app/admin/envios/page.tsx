import { redirect } from "next/navigation";

export default function AdminEnvios() {
  redirect("/admin/compras?vista=despachos");
}
