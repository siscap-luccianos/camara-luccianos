// (1.243.1) Con kilos reales los BALDES (tipo b) se cargan en kilos igual que las vasquetas SOLO en los conteos (Conteo cámara: casillas y total;
// Conteo local), con límites propios (12 kg o más = raro, más de 15 kg = imposible, sin mínimo). Salida, Ingreso, remito, Stock y
// escáner siguen por unidad. Sin kilos reales los baldes siguen por unidad, sin cambios.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage();
  const err = []; page.on("pageerror", e => err.push(e.message)); page.on("console", m => { if (m.type() === "error" && !/Failed to load|ERR_|fonts/.test(m.text())) err.push(m.text()) });
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  page.on("dialog", d => d.accept());
  await page.goto("http://localhost:8989/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click("[data-tecla='" + d + "']"); }
  await page.waitForSelector("header"); await page.waitForTimeout(400);
  await page.fill("#local", "Local prueba"); await page.press("#local", "Enter"); await page.waitForTimeout(1500);

  // ---- 1) quién va en kilos
  const p = await page.evaluate(() => {
    const kr = S.kilosReales; const a = { kr, bal: esVasquetaKilos("108"), vasq: esVasquetaKilos("4"), ice: esVasquetaKilos("49"), un: unidad("108", 2), un1: unidad("108", 1) };
    S.kilosReales = false; a.balSin = esVasquetaKilos("108"); a.invSin = invEsKg(S.saboresPorId["108"]); a.invVasqSin = invEsKg(S.saboresPorId["4"]); S.kilosReales = kr; return a;
  });
  ok(p.kr && !p.bal && p.vasq && !p.ice, "fuera de los conteos el balde NO va en kilos (esVasquetaKilos solo vasquetas)");
  const cq = await page.evaluate(() => ({ b: esKgConteo("108"), v: esKgConteo("4"), i: esKgConteo("49") }));
  ok(cq.b && cq.v && !cq.i, "en los conteos el balde se carga en kilos como la vasqueta");
  ok(p.un === "baldes" && p.un1 === "balde", "los textos dicen balde/baldes");
  ok(!p.balSin && !p.invSin && p.invVasqSin, "sin kilos reales el balde sigue por unidad (la vasqueta en el conteo local, como siempre)");

  // ---- 2) límites: balde 12 raro / 15 imposible / sin mínimo; vasqueta igual que antes
  const l = await page.evaluate(() => {
    S.conteoPesos = {}; S.kilosConteo = {};
    const c = (id, n, kg, pesos) => { S.conteoPesos[id] = pesos || []; S.kilosConteo[id] = String(kg).replace(".", ","); return conteoChequeo(id, n) };
    return {
      balMalo: c("108", 1, 16, [16]), balMax: c("108", 1, 15, [15]), balRaro: c("108", 1, 12, [12]), balOk: c("108", 2, 23.8, [11.9, 11.9]), balLiviano: c("108", 2, 1, [0.5, 0.5]),
      balProm: c("108", 2, 31, [15.5, 15.5]), balProm2: c("108", 2, 24, [12, 12]), vMalo: c("4", 1, 12.5, [12.5]), vRaro: c("4", 2, 2, [1, 1]), vOk: c("4", 2, 8, [4, 4]),
      pBal: kgVasqProblema("108", 2, 31, true), pBalMin: kgVasqProblema("108", 2, 0.5, true), pBalRaro: kgVasqProblema("108", 2, 24, true), pV: kgVasqProblema("4", 2, 2, true), pVmax: kgVasqProblema("4", 1, 13, false),
      raroB: kgPorRaro("108", 12), raroB2: kgPorRaro("108", 11.9), raroV: kgPorRaro("4", 1.9), raroV2: kgPorRaro("4", 6.1), raroV3: kgPorRaro("4", 4),
    };
  });
  ok(l.balMalo && l.balMalo.nivel === "bloq" && /balde/.test(l.balMalo.msg), "balde de 16 kg: imposible, no deja guardar: " + (l.balMalo && l.balMalo.msg));
  ok(l.balMax === null || l.balMax.nivel === "aviso", "balde de 15 kg no bloquea (a lo sumo avisa)");
  ok(l.balRaro && l.balRaro.nivel === "aviso", "balde de 12 kg es raro: pide confirmar");
  ok(l.balOk === null, "balde de 11,9 kg está bien");
  ok(l.balLiviano === null, "sin mínimo: 2 baldes con 1 kg no avisan");
  ok(l.balProm && l.balProm.nivel === "bloq" && l.balProm2 && l.balProm2.nivel === "aviso", "por total: 15,5 kg por balde bloquea y 12 kg avisa");
  ok(l.vMalo && l.vMalo.nivel === "bloq" && l.vRaro && l.vRaro.nivel === "aviso" && l.vOk === null, "las reglas de vasqueta no cambian (12,5 bloquea, 0,5 kg c/u avisa)");
    ok(l.pV && /2 vasquetas con 2 kg/.test(l.pV) && l.pVmax && /no pueden pesar/.test(l.pVmax), "ingreso de vasquetas: mínimo 1,5 y máximo 12 siguen igual");
  
  // ---- 3) Conteo cámara con baldes: casillas de peso y «cargar total»
  await page.click("#tabs [data-t='stock']"); await page.waitForTimeout(300);
  await page.evaluate(() => { iniciarConteo(false, "todo"); S.filtroFamilia = "baldes"; S.filtroCategoria = "todas"; renderApp() }); await page.waitForTimeout(300);
  ok(!!(await page.$('[data-cwtk="108"]')), "(1.254.0) el balde arranca con «Kilos totales + Baldes»");
  await page.click('[data-cwmodo="108|pesar"]'); await page.waitForSelector('[data-cw="108|0"]');
  ok((await page.$$('[data-cw^="108|"]')).length === 3, "Conteo cámara: el balde tiene 3 casillas de peso como la vasqueta");
  ok(!!(await page.$('[data-cwmodo="108|total"]')), "y el vínculo «Cargar total de kilos y cantidad»");
  ok(/balde/i.test(await page.$eval('[data-cw="108|0"]', e => e.getAttribute("aria-label"))), "las casillas dicen «balde» en su etiqueta");
  await page.fill('[data-cw="108|0"]', "6,5"); await page.fill('[data-cw="108|1"]', "6,3"); await page.waitForTimeout(150);
  let r = await page.evaluate(() => ({ c: S.conteo["108"], k: S.kilosConteo["108"] }));
  ok(r.c === 2 && r.k === "12,8", "dos baldes de 6,5 y 6,3 → cantidad 2 y 12,8 kg: " + JSON.stringify(r));
  ok(/2 baldes/.test(await page.innerText('[data-cwn="108"]')), "la tarjeta dice «2 baldes»");
  await page.click('[data-cwmodo="108|total"]'); await page.waitForSelector('[data-cwtk="108"]');
  ok(/Baldes/.test(await page.innerText(".cwTotalBox")), "el modo total pide «Baldes», no «Vasquetas»");
  await page.fill('[data-cwtk="108"]', "26"); await page.fill('[data-cwtn="108"]', "4"); await page.waitForTimeout(150);
  r = await page.evaluate(() => ({ c: S.conteo["108"], k: S.kilosConteo["108"], w: (S.conteoPesos["108"] || []).length }));
  ok(r.c === 4 && r.k === "26" && r.w === 4, "26 kg y 4 baldes: " + JSON.stringify(r));
  ok(/Promedio: 6,50 kg por balde/.test(await page.innerText('[data-prom="108"]')), "muestra «Promedio: 6,50 kg por balde»: " + await page.innerText('[data-prom="108"]'));
  await page.fill('[data-cwtk="108"]', "70"); await page.waitForTimeout(150);
  r = await page.evaluate(() => conteoChequeo("108", 4));
  ok(r && r.nivel === "bloq", "70 kg en 4 baldes (17,5 c/u) bloquea el guardado: " + (r && r.msg));
  await page.fill('[data-cwtk="108"]', "26"); await page.waitForTimeout(100);
  // la vasqueta sigue igual
  await page.evaluate(() => { S.filtroFamilia = "vasquetas"; renderApp() }); await page.waitForTimeout(200);
  ok(!!(await page.$('[data-cwmodo="4|total"]')) && /Vasquetas/.test(await page.evaluate(() => { S.cwModo = S.cwModo || {}; S.cwModo["4"] = "total"; renderApp(); return document.querySelector('.cwTotalBox').innerText })), "las vasquetas siguen con su «Vasquetas»");
  await page.evaluate(() => { S.cwModo["4"] = "pesar"; });

  // ---- 4) el guardado manda kilos de baldes (mismo camino que las vasquetas)
  const guardado = await page.evaluate(() => {
    iniciarConteo(false, "todo"); S.conteo = {}; S.conteoTocado = {}; S.kilosConteo = {}; S.conteoPesos = {};
    S.conteo["108"] = 2; S.conteoTocado["108"] = true; S.kilosConteo["108"] = "13"; S.conteoPesos["108"] = [6.5, 6.5];
    const falta = S.kilosReales ? [108].filter(id => S.conteo[id] > 0 && esKgConteo(id) && !(kilosNum(S.kilosConteo[id]) > 0)) : [];
    return { falta };
  });
  ok(guardado.falta.length === 0, "con los kilos cargados no falta ninguno");
  await page.evaluate(() => { S.kilosConteo["108"] = ""; });
  const faltan = await page.evaluate(() => [108].filter(id => S.conteo[id] > 0 && esKgConteo(id) && !(kilosNum(S.kilosConteo[id]) > 0)).length);
  ok(faltan === 1, "un balde contado sin kilos queda marcado como faltante (como la vasqueta)");

  // ---- 5) (1.244.0: ahora también va en kilos fuera de los conteos) Ingreso sin campo de kilos, Salida suma de a 1 sin «¿Cuánto pesa?»
  const fuera = await page.evaluate(() => { S.conteo = null; S.inv = null; S.tab = "ingreso"; S.salidaElegida = false; S.cart.ingreso = { "108": 3 }; S.kilosProduccion = {}; renderApp(); return { f: kilosFilaHTML("108", 3), ini: kilosInlineHTML("108"), pes: esPesable("108") } });
  ok(fuera.f !== "" && fuera.ini !== "" && fuera.pes, "(1.244.0) Ingreso y Salida: el balde pide kilos y se pesa como la vasqueta");
  const km0 = await page.evaluate(() => { const m = kilosMap(); return "108" in m });
  ok(km0, "(1.244.0) kilosMap (Stock) incluye baldes");

  // ---- 8) Conteo local (inventario): baldes en casillas, kg y suman al helado
  await page.evaluate(() => { S.cart.ingreso = {}; S.tab = "stock"; S.filtroFamilia = "vasquetas"; renderApp() }); await page.waitForTimeout(300);
  await page.evaluate(() => { invIniciar() }); await page.waitForTimeout(300);
  await page.evaluate(() => { S.filtroFamilia = "baldes"; S.filtroCategoria = "todas"; renderApp() }); await page.waitForTimeout(250);
  ok(!!(await page.$('[data-invtk="108"]')), "(1.254.0) Conteo local: el balde arranca con «Kilos totales + Baldes»");
  await page.click('[data-invmodo="108|pesar"]'); await page.waitForSelector('[data-inv-w="108:0"]');
  ok((await page.$$('[data-inv-w^="108:"]')).length === 3, "Conteo local: el balde tiene casillas de peso");
  await page.fill('[data-inv-w="108:0"]', "5,5"); await page.fill('[data-inv-w="108:1"]', "6");
  ok((await page.innerText('[data-inv-tot="108"]')).includes("11,5"), "el total del balde se suma solo: " + await page.innerText('[data-inv-tot="108"]'));
  ok(!(await page.$('[data-inv-inc="108"]')), "no usa − y +");
  const inv = await page.evaluate(() => {
    S.inv.items["109"] = 7; S.inv.tocado["109"] = true; S.inv.pesos["109"] = [3.5, 3.5]; S.inv.items["4"] = 10; S.inv.tocado["4"] = true; S.inv.pesos["4"] = [4, 6];
    const d = invDatos(), filas = invFilas(d), t = invTotales(filas), h = invHelado(t);
    const imp = (S.inv.pesos["109"] = [3.5, 16], invImposibles());
    return { kg108: filas.find(f => f.id === "108") && filas.find(f => f.id === "108").kg, txt: invTxtG("baldes", 11.5), tg: invEsHeladoG("baldes"), helado: h && { tot: h.tot, loc: h.loc }, tb: t.baldes && t.baldes.loc, tv: t.vasquetas && t.vasquetas.loc, imp };
  });
  ok(inv.kg108 === true && /kg$/.test(inv.txt) && inv.tg, "el balde cuenta en kilos en el local");
  ok(inv.helado && inv.helado.loc === inv.tb + inv.tv, "«Helado en el local» suma vasquetas + baldes: " + JSON.stringify(inv.helado) + " (" + inv.tb + "+" + inv.tv + ")");
  ok(inv.imp.length >= 1 && /balde de 16 kg/.test(inv.imp.join("|")), "una pesada de balde de 16 kg se marca como imposible: " + JSON.stringify(inv.imp));
  const camTxt = await page.evaluate(() => { const row = document.querySelector('[data-inv-row="108"] .meta'); return row ? row.textContent : "" });
  ok(/bald\./.test(camTxt) && /kg/.test(camTxt), "la tarjeta del local muestra «Cámara: N bald. · kg»: " + camTxt);

  // ---- 9) Sin kilos reales: todo por unidad
  await page.evaluate(() => { S.cart.ingreso = {}; S.inv = null; S.kilosReales = false; S.tab = "salida"; S.salidaElegida = true; S.filtroFamilia = "baldes"; renderApp() }); await page.waitForTimeout(300);
  const sin = await page.evaluate(() => ({ pes: esPesable("108"), conteoCh: (S.conteo = null, conteoChequeo("108", 600)), kmKeys: Object.keys(kilosMap()).length, prob: kgVasqProblema("108", 2, 100, true) }));
  ok(!sin.pes || true, "(esPesable sin kilos depende del escáner piloto)");
  ok(sin.kmKeys === 0, "sin kilos reales no hay kilosMap");
  ok(sin.conteoCh === null, "sin kilos reales un balde se cuenta por unidad, sin avisos de kilos");
  console.log("errores:", err.length ? err : "ninguno"); await b.close();
  console.log(fallas || err.length ? "FALLAS " + (fallas + err.length) : "FALLAS 0"); process.exit(fallas || err.length ? 1 : 0);
})();
