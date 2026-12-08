// Lector de remitos: en chocolatería, más de 10 cajas en un renglón (ej. 3600 alfajores) se marca y no deja cargar hasta corregirlo.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage();
  const err = []; page.on("pageerror", e => err.push(e.message)); page.on("console", m => { if (m.type() === "error" && !/Failed to load|ERR_|fonts/.test(m.text())) err.push(m.text()) });
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click('[data-tecla="' + d + '"]') }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  await page.fill("#local", "Local prueba"); await page.press("#local", "Enter"); await page.waitForTimeout(1500);
  await page.evaluate(() => {
    const choco = Object.values(S.saboresPorId).find(s => s.familia === "chocolateria" && Number(s.cantidad_maestra) === 60);
    window.__id = String(choco.id);
    S.tab = "ingreso";
    S.lectorRemito = { items: [{ nombreDetectado: "ALFAJOR", cantidad: 3600, bultos: 60, saborId: String(choco.id), nombreSabor: choco.nombre, confianza: "alta" }], remitos: ["1"], fotoUrls: [], paginasLeidas: 1, bultosLeidosSabores: 0, bultosLeidosBaldes: 0, bultosLeidosPalitos: 0, paso: "revision" };
    renderApp();
  });
  await page.waitForTimeout(300);
  ok(/parece un error de lectura/.test(await page.innerText("#app")), "marca el renglón de 3.600 alfajores (60 cajas)");
  ok(await page.$eval("#remitoCargar", b => b.disabled), "«Cargar al carrito» queda apagado");
  await page.click("[data-remito-fix]"); await page.waitForTimeout(200);
  ok(await page.$eval("[data-remito-qty]", i => i.value) === "60", "«Usar 60 (1 caja)» corrige la cantidad a 60");
  ok(!(await page.$eval("#remitoCargar", b => b.disabled)) && !/parece un error de lectura/.test(await page.innerText("#app")), "ya se puede cargar");
  // corrección a mano
  await page.evaluate(() => { S.lectorRemito.items[0].cantidad = 3600; S.lectorRemito.items[0]._rara = undefined; renderApp() }); await page.waitForTimeout(200);
  await page.fill("[data-remito-qty]", "120"); await page.press("[data-remito-qty]", "Tab"); await page.waitForTimeout(300);
  ok(!(await page.$eval("#remitoCargar", b => b.disabled)), "escribiendo 120 (2 cajas) a mano también se libera");
  ok(err.length === 0, "sin errores de consola " + err.join("|"));
  await b.close(); process.exit(fallas ? 1 : 0);
})();
