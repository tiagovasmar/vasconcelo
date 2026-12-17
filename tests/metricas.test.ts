import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { catalog } from "@/content/catalog";
import { batch, ingest } from "@/features/metricas/ingest";
import { metricsReport } from "@/features/metricas/report";
import { listing, section } from "@/features/metricas/model";
import { openTestDb } from "./helpers/pg";

describe("métricas internas", () => {
  it("excluye rutas privadas, referencias y campos extra", () => {
    expect(section("/admin/productos")).toBeNull();
    expect(section("/carrito/consulta/ABC")).toBeNull();
    expect(listing("/productos/caja?q=privado")).toBeNull();
    expect(listing("/singles/abc")).toBe("/singles/abc");
    expect(batch.safeParse({ visitor:randomUUID(), events:[{id:randomUUID(),kind:"page",source:"inicio",quantity:1,target:"",email:"a@b.com"}] }).success).toBe(false);
  });
  it("deduplica reintentos y personas por día, conserva acciones y cantidades y excluye productos inventados", async () => {
    const db = await openTestDb();
    const now = Date.UTC(2026,11,17,4);
    const p = catalog.products[0];
    const event = (kind:string,target:string,quantity=1) => ({id:randomUUID(),kind,source:"sellados",target,quantity});
    const data = batch.parse({visitor:randomUUID(),events:[event("page",""),event("click","/productos/"+p.slug),event("click","/productos/"+p.slug),event("add",p.id,3),event("add",p.id),event("add","inventado")]});
    await ingest(db,data,now);
    await ingest(db,data,now);
    await ingest(db,{visitor:data.visitor,events:data.events.map(e=>({...e,id:randomUUID()}))},now-7200000);
    const report = await metricsReport(db,1,now);
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0]).toMatchObject({clicks:2,clickers:1,carts:1,adds:2,units:4,pending:1});
    expect(report.total.visitors).toBe(1);
    expect((await metricsReport(db,7,now)).total.carts).toBe(2);
  });
});
