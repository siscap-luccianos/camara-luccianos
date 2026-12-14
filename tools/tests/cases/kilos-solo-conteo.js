// (1.252.0) «Kilos solo en conteos» (piloto Oroño): Salida e Ingreso por vasqueta como antes de los kilos; el Ingreso guarda los kilos del remito como dato;
// los kilos se cargan en el Conteo cámara (casillas de peso). Sin escáner.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage();
  const err = []; page.on("pageerror", e => err.push(e.message));
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  page.on("dialog", d => d.accept());
  const enviados = []; page.on("request", r => { if (r.method() === "POST") { try { enviados.push(JSON.parse(r.postData())) } catch (e) {} } });
  await page.goto("http://localhost:8988/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click('[data-tecla="' + d + '"]') }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  await page.fill("#local", "Oroño Santa Fe"); await page.press("#local", "Enter"); await page.waitForTimeout(1200);
  ok(await page.evaluate(() => S.kilosSoloConteo === true && S.kilosReales === false), "el local usa «Kilos solo en conteos»");
  ok(await page.evaluate(() => !escanerDisponible() && !escanerConteoDisponible()), "sin escáner en Salida ni en Conteo");

  // SALIDA: tocar suma 1, sin pesar
  await page.click("#tabs [data-t='salida']"); await page.waitForTimeout(300); await page.click("[data-sal-menu='comun']").catch(() => {}); await page.waitForTimeout(200);
  await page.click("[data-add='4']"); await page.waitForTimeout(300);
  ok(!(await page.$("#kilosOv")), "tocar una vasqueta no abre «¿Cuánto pesa?»");
  await page.click("[data-add='4']"); await page.waitForTimeout(200);
  ok(await page.evaluate(() => (S.cart.salida || {})["4"] === 2), "suma de a una: 2 vasquetas");
  await page.click("#go"); await page.click("#ok").catch(() => {}); await page.waitForTimeout(900);
  const sal = enviados.filter(x => x.accion === "registrar" && x.tipo === "salida").pop();
  ok(sal && sal.items["4"] === 2 && !Object.keys(sal.pesos || {}).length, "la salida se manda sin pesos: " + JSON.stringify(sal && sal.items));

  // INGRESO: campo de kilos opcional; se puede registrar sin kilos
  await page.click("#tabs [data-t='ingreso']"); await page.waitForTimeout(300); await page.click("[data-ing-menu='merc']"); await page.waitForTimeout(200);
  await page.click("[data-iinc='4']"); await page.waitForTimeout(200); await page.click("[data-iinc='4']"); await page.waitForTimeout(200);
  ok(!!(await page.$("[data-kilos='4']")), "Ingreso muestra el campo de kilos (dato del remito)");
  let go = await page.$("#go"); ok(go && !(await go.isDisabled()), "se puede registrar sin cargar los kilos");
  await page.fill("[data-kilos='4']", "7,6"); await page.waitForTimeout(200);
  await page.click("#go"); await page.click("#ok").catch(() => {}); await page.waitForTimeout(900);
  const ing = enviados.filter(x => x.accion === "registrar" && x.tipo === "ingreso").pop();
  ok(ing && ing.kilos && ing.kilos["4"] === 7.6, "el ingreso guarda los kilos como dato: " + JSON.stringify(ing && ing.kilos));

  // STOCK: sigue en vasquetas (sin «Kilos de helado en cámara»)
  await page.click("#tabs [data-t='stock']"); await page.waitForTimeout(500);
  const kpi = await page.$eval(".kpis", e => e.textContent).catch(() => "");
  ok(!/Kilos de helado en cámara/.test(kpi), "Stock sigue en vasquetas");

  // CONTEO CÁMARA: casillas de peso en las vasquetas
  await page.evaluate(() => iniciarConteo(false, "todo")); // la tarjeta depende del mes; se abre directo el conteo de la cámara
  if (await page.waitForSelector("[data-ce-empezar]", { timeout: 1200 }).catch(() => null)) await page.click("[data-ce-empezar]");
  await page.waitForTimeout(500);
  ok(!!(await page.$('[data-cwtk="4"]')), "la vasqueta arranca con la tarjeta «Kilos totales + cantidad»");
  await page.click('[data-cwmodo="4|pesar"]'); await page.waitForTimeout(200);
  const fila = '[data-cestado]:has([data-cw^="4|"])';
  ok((await page.$$(fila + " input[data-cw]")).length >= 3, "el Conteo cámara pide el peso de cada vasqueta");
  await page.fill(fila + ' [data-cw="4|0"]', "4,1"); await page.fill(fila + ' [data-cw="4|1"]', "3,9"); await page.waitForTimeout(300);
  ok(await page.evaluate(() => S.conteo["4"] === 2 && S.kilosConteo["4"] === "8"), "2 vasquetas con 8 kg");
  // (1.254.0) BALDES: arrancan con la tarjeta «Kilos totales + Baldes»
  ok(await page.evaluate(() => esKgConteo("108")), "los baldes se cuentan en kilos");
  await page.evaluate(() => { S.filtroFamilia = "baldes"; renderApp() }); await page.waitForTimeout(400);
  ok(!!(await page.$('[data-cwtk="108"]')) && !!(await page.$('[data-cwtn="108"]')), "el balde muestra primero «Kilos totales» y «Baldes»");
  await page.fill('[data-cwtk="108"]', "12,5"); await page.fill('[data-cwtn="108"]', "2"); await page.waitForTimeout(300);
  ok(await page.evaluate(() => S.conteo["108"] === 2 && kilosNum(S.kilosConteo["108"]) === 12.5), "2 baldes con 12,5 kg: " + await page.evaluate(() => JSON.stringify([S.conteo["108"], S.kilosConteo["108"]])));
  ok(/6,25 kg por balde/.test(await page.$eval('[data-prom="108"]', e => e.textContent)), "muestra el promedio por balde");
  // (1.257.0) el retiro con peso promedio guardado se ve en Historial como «≈ 4,2 kg c/u · 8,4 kg»
  const lin = await page.evaluate(() => { const d=document.createElement("div"); d.innerHTML=lineaMovHTML({tipo:"salida",items:{"4":2},kg_prom:{"4":4.2},kilos:{},pesos:{}},"4",2); return d.textContent });
  ok(/≈ 4,20 kg c\/u/.test(lin) && /≈ 8,40 kg/.test(lin), "Historial: peso promedio del retiro: " + lin);
  console.log("errores:", err.length ? err : "ninguno"); await b.close();
  console.log(fallas || err.length ? "FALLAS " + (fallas + err.length) : "FALLAS 0"); process.exit(fallas || err.length ? 1 : 0);
})();
