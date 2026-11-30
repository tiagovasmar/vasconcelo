import { expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { openTestDb } from "./helpers/pg";

it("protege las nueve tablas nuevas de administración y clientes sin dar acceso público", async () => {
  const db = await openTestDb();
  const rows = await db.execute(sql`select relname, relrowsecurity, exists(select 1 from aclexplode(coalesce(relacl, acldefault('r', relowner))) where grantee = 0) as public_access from pg_class where relnamespace = 'public'::regnamespace and relname in ('promotion_campaigns','promotion_uses','wholesale_additions','meta_order_attributions','meta_conversion_events','customers','customer_credit_entries','order_losses','order_loss_lines')`);
  expect(rows).toHaveLength(9);
  for (const row of rows) { expect(row.relrowsecurity).toBe(true); expect(row.public_access).toBe(false); }
});
