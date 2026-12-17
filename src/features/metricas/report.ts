import { sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { catalog } from "@/content/catalog";
import { localDay } from "./model";

export async function metricsReport(db: Db, span: number, now = Date.now()) {
  const days = [1,7,30,90].includes(span) ? span : 7;
  const since = Date.parse(localDay(now - (days - 1) * 86400000) + "T00:00:00-03:00");
  const events = await db.execute(sql`
    with activity as (
      select product_id, visitor,
        count(*) filter(where kind='impression') as impressions,
        count(*) filter(where kind='click') as clicks,
        count(*) filter(where kind='view') as views,
        count(*) filter(where kind='add') as adds,
        coalesce(sum(quantity) filter(where kind='add'),0) as units,
        bool_or(kind='checkout') as checkout, bool_or(kind='submit') as submitted
      from store_metrics where created_at between ${since} and ${now}
      group by grouping sets ((product_id,visitor),(visitor))
    )
    select product_id, count(*) as visitors, sum(impressions) as impressions, sum(clicks) as clicks,
      sum(views) as views, sum(adds) as adds, sum(units) as units,
      count(*) filter(where clicks>0) as clickers, count(*) filter(where views>0) as viewers,
      count(*) filter(where adds>0) as carts, count(*) filter(where checkout) as checkouts,
      count(*) filter(where submitted) as submitted,
      count(*) filter(where adds>0 and not submitted) as pending
    from activity group by product_id`);
  const sales = await db.execute(sql`
    select l.product_id, max(l.title) as title, sum(l.quantity) as sold, sum(l.line_total_minor) as amount
    from sale_lines l join sales s on s.id=l.sale_id where s.status='registrada'
      and coalesce(s.sold_on::date, (to_timestamp(s.created_at/1000.0) at time zone 'America/Argentina/Buenos_Aires')::date)
      between ${localDay(since)}::date and ${localDay(now)}::date group by l.product_id`);
  const interest = await db.execute(sql`
    select product_id, count(*) filter(where origin='fav') as favs, count(*) filter(where origin='stock') as alerts
    from (select product_id, 'fav' as origin from favorites where created_at between ${since} and ${now}
      union all select product_id, 'stock' from restock_alerts where created_at between ${since} and ${now} and status='activo') t group by product_id`);
  const trend = await db.execute(sql`
    select (to_timestamp(created_at/1000.0) at time zone 'America/Argentina/Buenos_Aires')::date::text as day,
      count(distinct visitor) as visits, count(*) filter(where kind='click') as clicks,
      count(distinct visitor) filter(where kind='add') as carts
    from store_metrics where created_at between ${since} and ${now} group by 1 order by 1`);
  const sources = await db.execute(sql`
    select source, count(*) as clicks from store_metrics where kind='click' and created_at between ${since} and ${now}
    group by source order by clicks desc`);
  const names = await db.execute(sql`select product_id, title from product_overrides where title is not null
    union all select product_id, coalesce(custom_title,card_name,slug) from single_units`);
  const titles = new Map<string,string>(catalog.products.map(p => [p.id, p.title]));
  for (const r of names) titles.set(String(r.product_id), String(r.title));
  const all = new Map<string, Record<string, unknown>>();
  for (const r of [...events,...sales,...interest]) {
    const key = String(r.product_id ?? "*");
    if (key) all.set(key, { ...all.get(key), ...r });
  }
  const row = (id: string) => {
    const x = all.get(id) ?? {};
    const n = (k: string) => Number(x[k] ?? 0);
    return { id, title: titles.get(id) || String(x.title || id), visitors:n("visitors"), impressions:n("impressions"), clicks:n("clicks"),
      clickers:n("clickers"), views:n("views"), viewers:n("viewers"), adds:n("adds"), carts:n("carts"), units:n("units"),
      checkouts:n("checkouts"), submitted:n("submitted"), pending:n("pending"), sold:n("sold"), amount:n("amount"), favs:n("favs"), alerts:n("alerts") };
  };
  const rows = [...all.keys()].filter(k => k !== "*").map(row);
  return { days, total: row("*"), rows, sources: sources.map(s => ({ name:String(s.source), clicks:Number(s.clicks) })),
    trend: Array.from({length:days}, (_,i) => {
      const day = localDay(since + i * 86400000);
      const r = trend.find(t => t.day === day);
      return {day, clicks:Number(r?.clicks ?? 0), carts:Number(r?.carts ?? 0), visits:Number(r?.visits ?? 0)};
    }) };
}
export type MetricsReport = Awaited<ReturnType<typeof metricsReport>>;
