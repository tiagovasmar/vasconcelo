import { getDb } from "@/db/client";
import { requireAdmin } from "@/server/admin";
import { currentRate } from "@/features/fx/service";
import { loadCandidates } from "@/features/marketing/fuentes";
import { readerStatus } from "@/features/contabilidad/lector-ia";
import { OfferStudio } from "@/components/marketing/offer-studio";

export const dynamic = "force-dynamic";
export default async function Offers() {
  await requireAdmin("/admin/marketing/ofertas");
  const db = getDb();
  const products = await loadCandidates(db, await currentRate(db));
  return <OfferStudio products={products} provider={readerStatus()} />;
}
