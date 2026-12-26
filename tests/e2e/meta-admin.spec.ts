import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { go, setProduct } from "./helpers";

const ORIGIN = "http://localhost:3103";
const OWNER = "dueno-e2e@example.com";
const PASSWORD = "contraseña-segura-123";

test("configura Meta, respeta consentimiento y mide el recorrido sin inventar compras", async ({ page, request }) => {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `10.55.${Math.floor(Math.random() * 250)}.24` });
  const unauth = await request.post(`${ORIGIN}/api/admin/promociones/campanas`, { headers: { Origin: ORIGIN }, data: {} });
  expect([401, 403]).toContain(unauth.status());
  const up = await page.request.post(`${ORIGIN}/api/auth/sign-up/email`, { headers: { Origin: ORIGIN }, data: { name: "Dueño Tienda", email: OWNER, password: PASSWORD, callbackURL: "/cuenta/verificado" } });
  if (up.ok()) {
    await page.request.post(`${ORIGIN}/api/auth/send-verification-email`, { headers: { Origin: ORIGIN }, data: { email: OWNER, callbackURL: "/cuenta/verificado" } });
    const dir = path.resolve(`.local/data/e2e-${process.env.E2E_STAMP}-admin-mail`);
    let link = "";
    await expect.poll(() => { const mails = fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as { to: string; kind: string; link: string }) : []; link = mails.find((m) => m.to === OWNER && m.kind === "verificacion")?.link ?? ""; return link; }).not.toBe("");
    await go(page, link);
  } else {
    const login = await page.request.post(`${ORIGIN}/api/auth/sign-in/email`, { headers: { Origin: ORIGIN }, data: { email: OWNER, password: PASSWORD } });
    expect(login.ok()).toBe(true);
  }

  await setProduct(page, ORIGIN, "admin", "storm-sobre", { usdMinor: 1000, rate: "950", stock: 20 }); // $ 9.500

  let scripts = 0;
  await page.route("https://connect.facebook.net/**", (route) => {
    scripts++;
    return route.fulfill({ contentType: "application/javascript", body: "window.__metaCalls=(window.fbq.queue||[]).slice();window.fbq.callMethod=function(){window.__metaCalls.push(Array.from(arguments));};" });
  });
  await page.route("https://www.facebook.com/**", (route) => route.abort());
  const calls = () => page.evaluate(() => (window as unknown as { __metaCalls?: unknown[][] }).__metaCalls ?? []);
  const events = async () => (await calls()).filter((args) => args[0] === "trackSingle");
  await go(page, `${ORIGIN}/admin/meta`);
  await expect(page.getByRole("heading", { name: "Meta Ads y píxel", exact: true })).toBeVisible();
  expect(scripts).toBe(0);
  await page.getByLabel("ID del píxel o conjunto de datos de Meta").fill("123456789012345");
  await page.getByLabel("Activar medición de Meta Ads").check();
  await page.getByRole("button", { name: "Guardar configuración", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Configuración guardada" })).toBeVisible();
  await go(page, `${ORIGIN}/sellados`);
  await expect(page.getByTestId("meta-consent")).toBeVisible();
  expect(scripts).toBe(0);
  await page.getByRole("button", { name: "Rechazar", exact: true }).click();
  await expect(page.getByTestId("meta-consent")).toHaveCount(0);
  expect(scripts).toBe(0);
  await page.getByRole("button", { name: "Preferencias de cookies y métricas" }).click();
  await page.getByRole("button", { name: "Aceptar", exact: true }).click();
  await expect.poll(async () => (await events()).filter((args) => args[2] === "PageView").length).toBe(1);
  expect(scripts).toBe(1);
  await go(page, `${ORIGIN}/sellados?q=Storm`);
  await expect.poll(async () => (await events()).some((args) => args[2] === "Search")).toBe(true);
  await go(page, `${ORIGIN}/productos/storm-emeralda-sobre`);
  await expect.poll(async () => (await events()).filter((args) => args[2] === "ViewContent").length).toBe(1);
  await page.getByTestId("agregar").click();
  await expect.poll(async () => (await events()).filter((args) => args[2] === "AddToCart").length).toBe(1);
  const added = (await events()).find((args) => args[2] === "AddToCart")!;
  expect(added[3]).toMatchObject({ content_ids: ["storm-sobre"], currency: "ARS", value: 9500 });
  await page.evaluate(() => { const key = "tienda-carrito-v1"; const cart = JSON.parse(localStorage.getItem(key)!); localStorage.setItem(key, JSON.stringify({ ...cart, delivery: { method: "retiro" }, payment: "efectivo", contactName: "Ana Pixel" })); });
  await go(page, `${ORIGIN}/carrito`);
  await expect.poll(async () => (await events()).filter((args) => args[2] === "InitiateCheckout").length).toBe(1);
  await page.getByRole("button", { name: "Continuar por WhatsApp", exact: true }).click();
  await expect(page).toHaveURL(/\/carrito\/consulta\/TT-/);
  await expect.poll(async () => (await events()).filter((args) => args[2] === "Lead").length).toBe(1);
  expect((await events()).some((args) => args[2] === "Purchase")).toBe(false);
  expect(JSON.stringify(await events())).not.toContain("Ana Pixel");
  const before = scripts;
  await go(page, `${ORIGIN}/admin/meta`);
  await expect(page.getByRole("heading", { name: "Meta Ads y píxel", exact: true })).toBeVisible();
  expect(scripts).toBe(before);
  expect(await events()).toHaveLength(0);
});
