// Ingreso: después de TIPEAR una cantidad, «+1 caja» tiene que sumar (el "change" al salir del campo redibujaba y perdía el click).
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
  await page.click("#tabs [data-t='ingreso']"); await page.waitForTimeout(400);
  if (await page.$('[data-ing-menu="merc"]')) { await page.click('[data-ing-menu="merc"]'); await page.waitForTimeout(300) }
  const pill = await page.$('[data-familia="chocolateria"]'); if (pill) { await pill.click(); await page.waitForTimeout(300) }
  const caja = await page.$('[data-icaja="117"]');
  ok(!!caja, "Alfajor 117 tiene «+1 caja»");
  const cm = await page.$eval('[data-icaja="117"]', e => Number(e.dataset.cant));
  await page.fill('input[data-cant-input="117"]', "5");
  await page.click('[data-icaja="117"]');   // click real: blur → change → click
  await page.waitForTimeout(300);
  ok(await page.evaluate(() => S.cart.ingreso["117"]) === 5 + cm, "tipear 5 y «+1 caja» suma " + cm + " → " + (5 + cm));
  ok(await page.inputValue('input[data-cant-input="117"]') === String(5 + cm), "el campo muestra el total");
  await page.click('[data-icaja="117"]'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => S.cart.ingreso["117"]) === 5 + 2 * cm, "segundo toque suma otra caja");
  // Geladot (gramos)
  const pg = await page.$('[data-familia="geladot"]'); if (pg) { await pg.click(); await page.waitForTimeout(300) }
  if (await page.$('[data-icaja="194"]')) {
    await page.fill('input[data-cant-input="194"]', "500");
    await page.click('[data-icaja="194"]'); await page.waitForTimeout(300);
    ok(await page.evaluate(() => S.cart.ingreso["194"]) === 3000, "Geladot: 500 g + «+1 caja» = 3.000 g");
  } else ok(false, "Geladot 194 sin «+1 caja»");
  ok(!err.length, "sin errores de consola " + err.join("|"));
  console.log(fallas ? "FALLAS " + fallas : "TODO OK"); await b.close(); process.exit(fallas ? 1 : 0);
})();
