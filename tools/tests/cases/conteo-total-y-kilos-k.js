// Conteo cámara: «Cargar total de kilos y cantidad» (reparte parejo) y «Contar escaneando» para productos en kilos (tipo k).
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage();
  const err = []; page.on("pageerror", e => err.push(e.message));
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  page.on("dialog", d => d.accept());
  await page.goto("http://localhost:8998/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click('[data-tecla="' + d + '"]') }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  await page.fill("#local", "Local prueba"); await page.press("#local", "Enter"); await page.waitForTimeout(1200);
  await page.click("#tabs [data-t='stock']"); await page.waitForTimeout(400);
  await (await page.$("#conteoInicialBtn"))?.click(); await page.click("#conteoBtn"); await page.waitForTimeout(400);
  const kr = await page.evaluate(() => !!S.kilosReales);
  console.log("kilosReales:", kr);
  const d = await page.evaluate(() => distribuirKg(40, 12));
  ok(d.length === 12 && Math.abs(d.reduce((a, x) => a + x, 0) - 40) < 0.001, "distribuirKg(40,12) suma 40 con 12 pesos: " + d.join(","));
  if (kr) {
    ok(!!(await page.$('[data-cwmodo="4|total"]')), "Banana Split ofrece «Cargar total de kilos y cantidad»");
    await page.click('[data-cwmodo="4|total"]'); await page.waitForSelector('[data-cwtk="4"]');
    await page.fill('[data-cwtk="4"]', "46,5"); await page.fill('[data-cwtn="4"]', "12"); await page.waitForTimeout(150);
    const r = await page.evaluate(() => ({ c: S.conteo["4"], k: S.kilosConteo["4"], w: (S.conteoPesos["4"] || []).length }));
    ok(r.c === 12 && r.k === "46,5" && r.w === 12, "12 vasquetas y 46,5 kg: " + JSON.stringify(r));
    ok(/46,5 kg/.test(await page.innerText('[data-cwtot="4"]')), "el total de la tarjeta muestra 46,5 kg");
    ok(/Promedio: 3,88 kg por vasqueta/.test(await page.innerText('[data-prom="4"]')), "muestra el peso promedio por vasqueta: " + await page.innerText('[data-prom="4"]'));
    await page.click('[data-cwmodo="4|pesar"]'); await page.waitForTimeout(150);
    ok((await page.$$('[data-cw^="4|"]')).length === 12, "al volver a «Pesar de a una» quedan las 12 casillas");
  }
  const k = await page.evaluate(() => { const s = S.saboresPorId["107"]; if (!s) return null; s.codigo_fabrica = "1650"; return s.nombre });
  console.log("k:", k);
  if (k) {
    ok(await page.evaluate(() => esKiloEsc(S.saboresPorId["107"])), "esKiloEsc reconoce la Granella (tipo k)");
    await page.click("#escConteoBtn").catch(() => {}); await page.waitForTimeout(300);
    if (await page.$("#escanerOv")) {
      const cod = "99" + "1650" + "000000" + "00400" + "010126" + "21" + "015";
      await page.evaluate(c => procesarEscaneoConteo(c), cod); await page.waitForTimeout(150);
      const v = await page.evaluate(() => S.conteo["107"]);
      ok(v === 4, "escanear el rótulo de 4 kg deja 4 kg en la Granella: " + v);
      await page.evaluate(c => procesarEscaneoConteo(c), cod); await page.waitForTimeout(150);
      ok((await page.evaluate(() => S.conteo["107"])) === 8, "otro rótulo igual suma otros 4 kg (8)");
    } else console.log("(sin tarjeta de escáner en este mock)");
  }
  ok(!err.length, "sin errores de consola " + err.join("|"));
  await b.close(); console.log("FALLAS " + fallas); process.exit(fallas ? 1 : 0);
})();
