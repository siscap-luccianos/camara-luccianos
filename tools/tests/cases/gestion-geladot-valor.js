// Gestión › Conteo inicial valorizado: Geladot (kilos por dentro, precio por CAJA de 2.500 g) = kilos x 1000 / 2500 x precio; conteos ya guardados incluidos.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const err = []; page.on("pageerror", e => err.push("pageerror " + e.message));
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click(`[data-tecla="${d}"]`) }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  await page.fill("#local", "Local prueba"); await page.press("#local", "Enter"); await page.waitForTimeout(1500);
  const P = await page.evaluate(() => { const x = { items: {"194": 1.25, "4": 2}, camara: {"194": {u: 7000, k: 7}, "4": {u: 5, k: 17.5}}, precios: {"194": 40000, "4": 8000} }; const p = gvDefPartes(x); return { cam: p.cam, loc: p.loc, tot: p.tot, f194: p.filas.filter(f => f.id === "194")[0].val }; });
  ok(P.f194 === 132000, "valor de Geladot: 8,25 kg = 3,3 cajas × 40.000 = 132.000 (da " + P.f194 + ")");
  ok(P.cam === 7 / 2.5 * 40000 + 17.5 * 8000 && P.loc === 1.25 / 2.5 * 40000 + 2 * 8000, "cámara y local por separado: " + P.cam + " / " + P.loc);
  ok(P.tot === P.cam + P.loc, "total = cámara + local");
  ok(!err.length, "sin errores de consola " + err.join("|"));
  console.log(fallas ? "FALLAS " + fallas : "TODO OK"); await b.close(); process.exit(fallas ? 1 : 0);
})();
