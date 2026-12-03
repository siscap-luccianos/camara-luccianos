// Reabrir el conteo inicial (1.243.0): el conteo inicial NO cambia. Cámara = ajuste por diferencia (conteoParcial marcado como reconteo); Local = cambios en el mismo conteo. Cada parte se cierra sola.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage();
  const err = []; page.on("pageerror", e => err.push(e.message));
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  page.on("dialog", d => d.accept());
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click('[data-tecla="' + d + '"]') }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  await page.fill("#local", "Local prueba"); await page.press("#local", "Enter"); await page.waitForTimeout(1500);
  await page.click("#tabs [data-t='stock']"); await page.waitForTimeout(300);
  // Un conteo inicial ya guardado (cámara + local)
  const idV = await page.evaluate(async () => {
    const idV = "4";
    const r = await api("guardarInventario", { clienteId: "x1", local: S.local, items: { [idV]: 7 }, camaraKg: { [idV]: { k: 80.4 } } });
    return r.ok ? idV : null;
  });
  ok(!!idV, "hay un conteo inicial guardado");
  // Sin reapertura: Cámara y Local cerrados
  await page.evaluate(() => fetch("http://localhost:8999/", { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ accion: "__set", set: { cobMock: true } }) }));
  await page.evaluate(async () => { S.hubInicial = true; S.inv = null; await cargarConteoBloqueado(); renderApp() }); await page.waitForTimeout(300);
  let tiles = await page.$$eval(".hubTile", e => e.map(x => ({ off: x.classList.contains("stkOff"), t: x.textContent.replace(/\s+/g, " ") })));
  ok(tiles.length >= 2 && tiles.every(x => x.off), "sin reapertura, Cámara y Local están cerrados 🔒");
  ok(await page.evaluate(() => !reaCam() && !reaLoc()), "reaCam()/reaLoc() apagados sin reapertura");
  // Supervisión reabre (con PIN y motivo)
  const rr = await page.evaluate(async () => { const r = await api("reabrirConteoInicial", { local: S.local, pin: "1234", motivo: "Faltó cargar el balde" }); await cargarConteoBloqueado(); renderApp(); return r });
  ok(rr.ok && rr.reapertura.camara && rr.reapertura.local, "el servidor reabre: cámara y local");
  await page.waitForTimeout(300);
  tiles = await page.$$eval(".hubTile", e => e.map(x => ({ off: x.classList.contains("stkOff"), t: x.textContent.replace(/\s+/g, " ") })));
  ok(tiles.length >= 2 && tiles.every(x => !x.off) && tiles.every(x => /Reabierto hasta las \d\d:\d\d/.test(x.t)), "Cámara y Local abiertos con la leyenda «Reabierto hasta las HH:MM»: ");
  const nota = await page.$eval("#main", e => e.innerText);
  ok(/Reabierto por supervisión/.test(nota) && /Faltó cargar el balde/.test(nota) && /no cambia/.test(nota), "el aviso explica que el inicial no cambia y muestra el motivo");
  // CÁMARA: precargada con el stock actual, todo el catálogo
  const c = await page.evaluate(() => { iniciarConteo(false, "todo"); const st = stockMap(); const con = Object.keys(st).filter(i => st[i] > 0); return { n: con.length, iguales: con.every(i => S.conteo[i] === st[i] && S.conteoTocado[i]), ceros: Object.keys(st).filter(i => !(st[i] > 0)).every(i => S.conteo[i] === 0), stV: st[Object.keys(st).find(i => S.saboresPorId[i] && S.saboresPorId[i].tipo === "v")] } });
  ok(c.n > 0 && c.iguales && c.ceros, "la cámara arranca precargada con el stock actual (" + c.n + " con stock) y lo que está en 0 aparece en 0");
  const antes = await page.evaluate(idV => { const st = stockMap(); return { st: st[idV], kg: S.kilosReales ? kilosMap()[idV] : null, ctl: S.conteo[idV] } }, idV);
  await page.evaluate(idV => { S.conteo[idV] = S.conteo[idV] + 2; S.conteoTocado[idV] = true; if (S.kilosReales) S.kilosConteo[idV] = String(Math.round(((kilosMap()[idV] || 0) + 7) * 100) / 100).replace(".", ","); S.conteoPesos[idV] = []; Object.keys(S.conteo).forEach(i => { if (S.conteo[i] > 0 && esVasquetaKilos(i) && !(kilosNum(S.kilosConteo[i]) > 0)) S.kilosConteo[i] = "9,9" }); renderApp() }, idV);
  const cierre0 = await page.evaluate(async idV => { window.__t=[]; const ot=toast; toast=m=>{window.__t.push(m);ot(m)}; await guardarReconteoCamara(); await new Promise(r => setTimeout(r, 400)); const mv = S.regs.filter(r => r.subtipo === "conteo_parcial").pop(); return { st: stockMap()[idV], mot: mv && mv.motivo, it: mv && mv.items, t: window.__t, rea: !!(S.reapertura && S.reapertura.camara), loc: !!(S.reapertura && S.reapertura.local), conteo: !!S.conteo } }, idV);
  ok(cierre0.st === antes.st + 2, "el stock sube por la DIFERENCIA (+2): " + antes.st + " → " + cierre0.st);
  ok(/^Reconteo por reapertura: Faltó cargar el balde/.test(cierre0.mot || ""), "el ajuste queda marcado como reconteo por reapertura: " + cierre0.mot);
  ok(JSON.stringify(Object.keys(cierre0.it || {})) === JSON.stringify([idV]), "solo cambia el producto tocado (lo demás no se mueve)");
  ok(!cierre0.rea && cierre0.loc && !cierre0.conteo, "se cierra el candado de la cámara solo (el local sigue abierto) y sale del conteo");
  // LOCAL: precargado con lo guardado + un producto que no estaba cargado
  const idOtro = await page.evaluate(idV => Object.keys(S.saboresPorId).find(i => i !== idV && S.saboresPorId[i].tipo === "v"), idV);
  const l = await page.evaluate(idV => { invIniciar(); return { v: S.inv.items[idV], t: !!S.inv.tocado[idV] } }, idV);
  ok(l.v === 7 && l.t, "el local arranca con lo ya guardado (7)");
  await page.evaluate(([idV, idOtro]) => { S.inv.items[idV] = 9; S.inv.tocado[idV] = 1; S.inv.items[idOtro] = 4; S.inv.tocado[idOtro] = 1; renderApp() }, [idV, idOtro]);
  const fin = await page.evaluate(async () => { invConfirmarGuardar(); const txt = document.getElementById("invConfOv").innerText; document.querySelector("[data-inv-conf-si]").click(); await new Promise(r => setTimeout(r, 600)); return { txt, paso: S.inv && S.inv.paso, cambios: S.inv && S.inv.ver && S.inv.ver.cambios.length, orig: S.inv && S.inv.ver && S.inv.ver.items_original, reab: S.reapertura } });
  ok(/¿Vas a terminar y guardar el reconteo del local\?/.test(fin.txt), "pregunta «¿Vas a terminar y guardar?» antes de guardar el local");
  ok(fin.paso === "ver" && fin.cambios === 2, "guarda 2 cambios en el mismo conteo (incluye un producto que no estaba cargado)");
  ok(fin.orig && JSON.stringify(fin.orig).includes(idV) && fin.reab === null, "el original se conserva y se cierra el candado (sin reapertura)");
  // Control: el reconteo se ve pintado al lado del inicial
  await page.evaluate(() => { S.inv = null; S.hubInicial = false; renderApp() });
  await page.evaluate(() => fetch("http://localhost:8999/", { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ accion: "__set", set: { recCamL: [{ ts: Date.now(), q: "Marta", mot: "Faltó cargar el balde", prods: [{ id: "4", nombre: "Banana Split", kg: true, u: 2, k: 7 }] }], recCamM: { "4": { n: 1, u: 2, kg: 7, ts: Date.now(), q: "Marta" } } } }) }));
  const html = await page.evaluate(() => {
    const c = { id: "7", tipo: "inicial", ts: Date.now() - 864e5, empleado: "Laura", fijo: true, desbloqueado_hasta: 0, camKg: 10, locKg: 1, camU: 0, locU: 0, cambios: [{ ts: Date.now(), q: "Marta", antes: 7, despues: 9, s: "4", rea: 1, mot: "x" }], correcciones: {}, recCamLista: [{ ts: Date.now(), q: "Marta", mot: "Faltó cargar el balde", prods: [{ id: "4", nombre: "Banana Split", kg: true, u: 2, k: 7 }] }], recCam: { "4": { n: 1, u: 2, kg: 7 } } };
    return ctlAccionesHTML(c, { reapertura: { camara: { hasta: Date.now() + 36e5, por: "Gabi", mot: "Faltó" }, local: null } });
  });
  ok(/data-rec-cam/.test(html) && /corrY/.test(html) && /Reconteo de la cámara/.test(html) && /Marta/.test(html) && /Banana Split/.test(html), "Control muestra el reconteo de la cámara pintado (amarillo, quién, cuándo, cuánto)");
  ok(/data-rec-local/.test(html) && /Reconteo del local/.test(html), "Control muestra el reconteo del local");
  ok(/Reabierto hasta las/.test(html) && /Ya reabierto/.test(html), "Control marca «Reabierto hasta…» y deshabilita Reabrir");
  ok(!err.length, "sin errores de consola " + err.join("|"));
  await b.close(); console.log("FALLAS " + fallas); process.exit(fallas ? 1 : 0);
})();
