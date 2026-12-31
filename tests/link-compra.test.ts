import { expect, it } from "vitest";
import { adminSettings } from "@/db/schema";
import { loadBuyLinks, parseBuyLink, saveBuyLink } from "@/features/importaciones/buy-links";
import { createInternalArticle } from "@/features/importaciones/internal-articles";
import { openTestDb } from "./helpers/pg";

it("saca el link de lo que se pegó", () => {
  const cases: Array<[string, string | null]> = [
    ["  ", null],
    [" https://item.taobao.com/item.htm?id=123&skuId=4 ", "https://item.taobao.com/item.htm?id=123&skuId=4"],
    ["item.taobao.com/item.htm?id=123", "https://item.taobao.com/item.htm?id=123"],
    ["s.click.taobao.com/t?u=https://otro.com/a", "https://s.click.taobao.com/t?u=https://otro.com/a"],
    ["【淘宝】7天无理由退货 https://m.tb.cn/h.gAbC?tk=xYz1 CZ001 「宝可梦 151」\n点击链接直接打开", "https://m.tb.cn/h.gAbC?tk=xYz1"],
    ["【天猫】https://m.tb.cn/h.gAbC，复制打开", "https://m.tb.cn/h.gAbC"],
    ["https://m.tb.cn/h.gAbC复制打开 https://otro.com/b", "https://m.tb.cn/h.gAbC"],
    ["Lo compro en https://www.samurai.example/p/1.", "https://www.samurai.example/p/1"],
  ];
  for (const [text, url] of cases) expect(parseBuyLink(text), text).toBe(url);
});

it("rechaza lo que no es un link web seguro", () => {
  for (const text of ["javascript:alert(1)", "javascript:open('https://a.com')", "data:text/html,hola", "ftp://a.com/x", "caja 151", "https://", "https://producto",
    "https://usuario:clave@a.com/x", "https://usuario@a.com/x", `https://a.com/${"x".repeat(2000)}`]) {
    expect(() => parseBuyLink(text), text.slice(0, 40)).toThrow(expect.objectContaining({ status: 400 }));
  }
});

it("guarda uno por producto, lo reemplaza y lo borra", async () => {
  const db = await openTestDb(), email = "admin@example.test", id = "storm-caja";
  const { article } = await createInternalArticle(db, { title: "Carta suelta", category: "carta" }, { id: "admin", email });
  const links = async () => Object.fromEntries(await loadBuyLinks(db, [id, "storm-sobre", article.id]));

  await saveBuyLink(db, { productId: id, link: "https://a.com/1" }, email);
  await saveBuyLink(db, { productId: article.id, link: "https://a.com/carta" }, email);
  expect(await saveBuyLink(db, { productId: id, link: "https://a.com/2" }, email, 5)).toEqual({ productId: id, url: "https://a.com/2" });
  expect(await links()).toEqual({ [id]: "https://a.com/2", [article.id]: "https://a.com/carta" });
  expect((await db.select().from(adminSettings)).find((r) => r.key === `link_compra:${id}`)).toEqual({ key: `link_compra:${id}`, value: "https://a.com/2", updatedAt: 5, updatedByEmail: email });

  // Un link inválido o un producto que no existe no cambian nada.
  await expect(saveBuyLink(db, { productId: id, link: "javascript:alert(1)" }, email)).rejects.toMatchObject({ status: 400 });
  await expect(saveBuyLink(db, { productId: id }, email)).rejects.toMatchObject({ status: 400 });
  for (const productId of ["no-existe", "interno-no-existe"]) await expect(saveBuyLink(db, { productId, link: "https://a.com/3" }, email)).rejects.toMatchObject({ status: 404 });
  expect(await links()).toEqual({ [id]: "https://a.com/2", [article.id]: "https://a.com/carta" });

  expect(await saveBuyLink(db, { productId: id, link: " " }, email)).toEqual({ productId: id, url: null });
  expect(await links()).toEqual({ [article.id]: "https://a.com/carta" });
});
