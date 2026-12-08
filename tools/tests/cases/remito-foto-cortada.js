// Lector de remitos: si el servidor avisa que la foto salió cortada, se muestra el aviso y no deja cargar hasta repetir la foto o confirmar que está completa.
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
  const montar = () => page.evaluate(() => {
    const v = Object.values(S.saboresPorId).find(s => s.familia === "vasquetas" || !s.familia);
    S.tab = "ingreso";
    S.lectorRemito = { items: [{ nombreDetectado: "X", cantidad: 4, bultos: 4, saborId: String(v.id), nombreSabor: v.nombre, confianza: "alta", pag: 1 }, { nombreDetectado: "Y", cantidad: 6, bultos: 6, saborId: String(v.id), nombreSabor: v.nombre, confianza: "alta", pag: 2 }], remitos: ["1"], fotoUrls: ["u1", "u2"], paginasLeidas: 2, pagSeq: 2, pagBultos: { 1: { s: 4, b: 0, p: 0 }, 2: { s: 6, b: 0, p: 0 } }, pagFoto: { 1: "u1", 2: "u2" }, cortadas: [2], bultosLeidosSabores: 10, bultosLeidosBaldes: 0, bultosLeidosPalitos: 0, paso: "revision" };
    renderApp();
  });
  await montar(); await page.waitForTimeout(300);
  ok(/La foto de la página 2 salió cortada/.test(await page.innerText("#app")), "muestra el aviso de la página 2 cortada");
  ok(await page.$eval("#remitoCargar", b => b.disabled), "«Cargar al carrito» queda apagado");
  await page.click("[data-remito-completa]"); await page.waitForTimeout(200);
  ok(!(await page.$eval("#remitoCargar", b => b.disabled)) && !/salió cortada/.test(await page.innerText("#app")), "«La foto está completa» libera la carga");
  await montar(); await page.waitForTimeout(300);
  const fc = page.waitForEvent("filechooser", { timeout: 3000 }).catch(() => null);
  await page.click("[data-remito-repetir]"); const chooser = await fc; await page.waitForTimeout(200);
  const st = await page.evaluate(() => ({ n: S.lectorRemito.items.length, pag: S.lectorRemito.items.map(i => i.pag), sab: S.lectorRemito.bultosLeidosSabores, urls: S.lectorRemito.fotoUrls.join(), cort: (S.lectorRemito.cortadas || []).length }));
  ok(st.n === 1 && st.pag[0] === 1 && st.sab === 4 && st.urls === "u1" && st.cort === 0, "«Sacar la foto de nuevo» saca solo esa página: " + JSON.stringify(st));
  ok(!!chooser, "abre la cámara/selector de fotos");
  ok(err.length === 0, "sin errores de consola " + err.join("|"));
  await b.close(); process.exit(fallas ? 1 : 0);
})();
