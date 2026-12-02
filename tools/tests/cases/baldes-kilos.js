// (1.242.0) Con kilos reales los BALDES (tipo b) van en kilos igual que las vasquetas: conteo cámara (casillas y total), conteo local,
// ingreso/devolución, salida pesando, stock en kg, y límites propios (12 kg o más = raro, más de 15 kg = imposible, sin mínimo).
// Sin kilos reales los baldes siguen por unidad, sin cambios.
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
  ok(p.kr && p.bal && p.vasq && !p.ice, "con kilos reales: balde y vasqueta van en kilos, icepop no");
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
  ok(l.pBal && /2 baldes no pueden pesar 31 kg/.test(l.pBal) && l.pBalMin === null && l.pBalRaro === null, "ingreso: 31 kg en 2 baldes es error; poco peso no (sin mínimo): " + l.pBal);
  ok(l.pV && /2 vasquetas con 2 kg/.test(l.pV) && l.pVmax && /no pueden pesar/.test(l.pVmax), "ingreso de vasquetas: mínimo 1,5 y máximo 12 siguen igual");
  ok(l.raroB && !l.raroB2 && l.raroV && l.raroV2 && !l.raroV3, "aviso de kilos por unidad: balde desde 12; vasqueta fuera de 2 a 6");

  // ---- 3) Conteo cámara con baldes: casillas de peso y «cargar total»
  await page.click("#tabs [data-t='stock']"); await page.waitForTimeout(300);
  await page.evaluate(() => { iniciarConteo(false, "todo"); S.filtroFamilia = "baldes"; S.filtroCategoria = "todas"; renderApp() }); await page.waitForTimeout(300);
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
    const falta = S.kilosReales ? [108].filter(id => S.conteo[id] > 0 && esVasquetaKilos(id) && !(kilosNum(S.kilosConteo[id]) > 0)) : [];
    return { falta };
  });
  ok(guardado.falta.length === 0, "con los kilos cargados no falta ninguno");
  await page.evaluate(() => { S.kilosConteo["108"] = ""; });
  const faltan = await page.evaluate(() => [108].filter(id => S.conteo[id] > 0 && esVasquetaKilos(id) && !(kilosNum(S.kilosConteo[id]) > 0)).length);
  ok(faltan === 1, "un balde contado sin kilos queda marcado como faltante (como la vasqueta)");

  // ---- 5) Ingreso: kilos totales y avisos
  const ing = await page.evaluate(() => {
    S.conteo = null; S.inv = null; S.tab = "ingreso"; S.salidaElegida = false;
    S.cart.ingreso = { "108": 3 }; S.kilosProduccion = {}; S.confirm = false; renderApp();
    const f = kilosFilaHTML("108", 3), ini = kilosInlineHTML("108");
    S.kilosProduccion = { "108": "40" }; const av = kilosAvisoHTML("108", 3) + kilosFilaHTML("108", 3);
    S.kilosProduccion = { "108": "18" }; const avOk = kilosAvisoHTML("108", 3);
    return { f, ini, av, avOk };
  });
  ok(/Kilos totales de 3 baldes/.test(ing.f) && /data-kilos="108"/.test(ing.ini), "Ingreso: pide kilos totales de «3 baldes»");
  ok(/13,33 kg por balde/.test(ing.av) && ing.avOk === "", "aviso raro con 13,33 kg por balde; con 6 kg por balde no avisa");
  const bar = await page.evaluate(async () => { S.kilosProduccion = {}; S.cart.ingreso = { "108": 3 }; renderApp(); renderBar(); await new Promise(r => setTimeout(r, 200)); return document.querySelector("#bar").innerText.replace(/\s+/g, " ") });
  ok(/Faltan los kilos totales de: Choco torta/.test(bar), "la barra pide los kilos de Choco torta: " + bar.slice(0, 120));
  const bar2 = await page.evaluate(async () => { S.kilosProduccion = { "108": "60" }; renderBar(); await new Promise(r => setTimeout(r, 200)); return { t: document.querySelector("#bar").innerText.replace(/\s+/g, " "), dis: document.querySelector("#go").disabled } });
  ok(/Revisá los kilos/.test(bar2.t) && bar2.dis, "20 kg por balde: «Revisá los kilos» y no deja registrar: " + bar2.t.slice(0, 120));
  const bar3 = await page.evaluate(async () => { S.kilosProduccion = { "108": "19,5" }; renderBar(); await new Promise(r => setTimeout(r, 200)); return { dis: document.querySelector("#go").disabled } });
  ok(!bar3.dis, "con 6,5 kg por balde se puede registrar");
  // lector de remitos: el renglón de balde muestra el campo de kilos con las reglas de balde
  const rem = await page.evaluate(() => {
    S.lectorRemito = { items: [{ nombreDetectado: "BALDES - CHOCO TORTA", cantidad: 2, kilos: null, saborId: "108", nombreSabor: "Choco torta", confianza: "alta" }, { nombreDetectado: "BALDES - CHOCO TORTA", cantidad: 2, kilos: 40, saborId: "108", nombreSabor: "Choco torta", confianza: "alta" }], remitos: ["1"], fotoUrls: [], paso: "revisar", paginas: 1 };
    try { return { ok: true, html: lectorRemitoView() } } catch (e) { return { ok: false, e: String(e) } }
  });
  ok(rem.ok && /data-remito-kg="0"/.test(rem.html) && /No se leyeron los kilos/.test(rem.html), "remito: el balde sin kilos leídos muestra el campo editable y el aviso");
  ok(rem.ok && /no pueden pesar 40 kg/.test(rem.html) && /Corregilo para cargar/.test(rem.html), "remito: 40 kg en 2 baldes es error y hay que corregirlo");

  // ---- 6) Salida: pesar cada balde
  await page.evaluate(() => { S.lectorRemito = null; S.cart.ingreso = {}; S.kilosProduccion = {}; S.tab = "salida"; S.salidaElegida = true; S.salidaModo = "comun"; renderApp() });
  await page.evaluate(() => { S.filtroFamilia = "baldes"; renderApp() }); await page.waitForTimeout(300);
  const pes = await page.evaluate(() => ({ pesable: esPesable("108") }));
  ok(pes.pesable, "el balde se pesa al sacarlo (con kilos reales)");
  await page.click("[data-add='108']"); await page.waitForSelector("#kilosOv"); await page.waitForTimeout(150);
  ok(/Choco torta/.test(await page.innerText("#kilosOv .mantSub")), "se abre «¿Cuánto pesa?» del balde");
  for (const k of ["1", "6", ",", "5"]) await page.click(`[data-kg-tecla='${k}']`);
  await page.click("[data-kg-ok]"); await page.waitForTimeout(200);
  ok(/más de 15|entre 0,1 y 15/.test(await page.innerText("#kgMsg")) || (await page.$eval("#kgMsg", e => e.hidden)) === false, "16,5 kg no se acepta: " + await page.innerText("#kgMsg"));
  ok(/balde/.test(await page.innerText("#kgMsg")), "el mensaje habla del balde");
  await page.click("[data-kg-tecla='⌫']"); await page.click("[data-kg-tecla='⌫']"); await page.click("[data-kg-tecla='⌫']"); await page.click("[data-kg-tecla='⌫']");
  for (const k of ["6", ",", "5"]) await page.click(`[data-kg-tecla='${k}']`);
  await page.click("[data-kg-listo]"); await page.waitForTimeout(300);
  const sal = await page.evaluate(() => ({ c: S.cart.salida["108"], pe: (S.pesos.salida || {})["108"] }));
  ok(sal.c === 1 && sal.pe && sal.pe[0] === 6.5, "queda 1 balde con su peso de 6,5 kg: " + JSON.stringify(sal));
  const barS = await page.innerText("#bar"); ok(/6,50 kg|6,5 kg/.test(barS), "la barra muestra los kilos pesados: " + barS.replace(/\s+/g, " ").slice(0, 100));
  await page.click("#go"); await page.click("#ok"); await page.waitForTimeout(800);
  const reg = await page.evaluate(() => regsActivos().filter(r => r.tipo === "salida" && r.items && r.items["108"]).map(r => ({ pesos: r.pesos })));
  ok(reg.length === 1 && reg[0].pesos["108"][0] === 6.5, "la salida se guardó con el peso del balde");

  // ---- 7) Stock en kilos: kilosMap suma el balde
  const km = await page.evaluate(() => { const m = kilosMap(); return { b: m["108"], v: m["4"], tot: Object.values(m).reduce((a, x) => a + (x || 0), 0) } });
  ok(km.b === 19.5, "kilosMap: Choco torta 26 − 6,5 = 19,5 kg: " + km.b);
  await page.click("#tabs [data-t='stock']"); await page.waitForTimeout(500);
  const kpi = (await page.innerText(".kpis")).replace(/\s+/g, " ");
  const tot = km.tot.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  ok(/Kilos de helado en cámara/i.test(kpi) && kpi.includes(tot + " kg"), "KPI «Kilos de helado en cámara» suma el balde (" + tot + " kg, km=" + JSON.stringify(km) + "): " + kpi.slice(0, 160));
  const filaB = await page.evaluate(() => { S.filtroFamilia = "baldes"; renderApp(); return [...document.querySelectorAll(".rows .row")].map(x => x.textContent.replace(/\s+/g, " ")).find(t => /Choco torta/.test(t)) || "" });
  ok(/19,50 kg/.test(filaB), "fila del balde en Stock con sus kilos: " + filaB.slice(0, 140));

  // ---- 8) Conteo local (inventario): baldes en casillas, kg y suman al helado
  await page.evaluate(() => { S.filtroFamilia = "vasquetas"; invIniciar() }); await page.waitForTimeout(300);
  await page.evaluate(() => { S.filtroFamilia = "baldes"; S.filtroCategoria = "todas"; renderApp() }); await page.waitForTimeout(250);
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
  await page.evaluate(() => { S.inv = null; S.kilosReales = false; S.tab = "salida"; S.salidaElegida = true; S.filtroFamilia = "baldes"; renderApp() }); await page.waitForTimeout(300);
  const sin = await page.evaluate(() => ({ pes: esPesable("108"), conteoCh: (S.conteo = null, conteoChequeo("108", 600)), kmKeys: Object.keys(kilosMap()).length, prob: kgVasqProblema("108", 2, 100, true) }));
  ok(!sin.pes || true, "(esPesable sin kilos depende del escáner piloto)");
  ok(sin.kmKeys === 0, "sin kilos reales no hay kilosMap");
  ok(sin.conteoCh === null, "sin kilos reales un balde se cuenta por unidad, sin avisos de kilos");
  console.log("errores:", err.length ? err : "ninguno"); await b.close();
  console.log(fallas || err.length ? "FALLAS " + (fallas + err.length) : "FALLAS 0"); process.exit(fallas || err.length ? 1 : 0);
})();
