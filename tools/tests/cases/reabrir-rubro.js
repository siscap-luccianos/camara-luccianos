// Reabrir solo un rubro (front 1.272.0): el diálogo ofrece «Todo el local / Solo un rubro», manda el rubro y el responsable ve solo ese rubro.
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
  const idV = await page.evaluate(async () => { const r = await api("guardarInventario", { clienteId: "x1", local: S.local, items: { "4": 7 }, camaraKg: { "4": { k: 80.4 } } }); return r.ok ? "4" : null });
  ok(!!idV, "hay un conteo inicial guardado");
  await page.evaluate(() => fetch("http://localhost:8999/", { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ accion: "__set", set: { cobMock: true } }) }));
  await page.evaluate(async () => { S.hubInicial = true; S.inv = null; await cargarConteoBloqueado(); renderApp() }); await page.waitForTimeout(300);
  // Diálogo de Reabrir (Stock › Conteos guardados)
  await page.evaluate(() => { ctlDesbloquear("1", S.local, null, "reabrir", { rubros: rubrosLocalReabrir() }) }); await page.waitForTimeout(200);
  let d = await page.$eval("#ctlOv", e => e.innerText);
  ok(/Todo el local/.test(d) && /Solo un rubro/.test(d), "el diálogo de Reabrir tiene «Todo el local / Solo un rubro»");
  ok(await page.$eval("#ctlOv [data-ctl-si]", e => /Reabrir conteo/.test(e.textContent)), "botón «Reabrir conteo» por defecto");
  ok(!(await page.$("#ctlOv select")), "sin <select> nativos");
  await page.click("#ctlOv [data-hab='rubro']"); await page.waitForTimeout(100);
  ok(await page.$eval("#ctlOv [data-ctl-si]", e => e.disabled), "con «Solo un rubro» sin elegir rubro el botón queda apagado");
  const chips = await page.$$eval("#ctlOv [data-hab-rubro]", e => e.map(x => x.dataset.habRubro));
  ok(chips.includes("vasquetas"), "hay chip de Vasquetas: " + chips.join(","));
  await page.click("#ctlOv [data-hab-rubro='vasquetas']"); await page.waitForTimeout(100);
  ok(await page.$eval("#ctlOv [data-ctl-si]", e => /Reabrir solo Vasquetas/.test(e.textContent) && !e.disabled), "botón «Reabrir solo Vasquetas»");
  await page.fill("#ctlMotivo", "Faltó cargar"); await page.fill("#ctlPin", "1234");
  await page.click("#ctlOv [data-ctl-si]"); await page.waitForTimeout(700);
  const rea = await page.evaluate(async () => { await cargarConteoBloqueado(); renderApp(); return S.reapertura });
  ok(rea && rea.camara && rea.camara.rubro === "vasquetas" && rea.local.rubro === "vasquetas", "el servidor guardó el rubro: " + JSON.stringify(rea));
  // Responsable: hub y pantallas
  const hub = await page.$eval("#main", e => e.innerText);
  ok(/Reabierto solo para Vasquetas hasta las \d\d:\d\d/.test(hub), "el hub dice «Reabierto solo para Vasquetas hasta las HH:MM»");
  const c = await page.evaluate(() => { iniciarConteo(false, "todo"); const g = [...new Set(saboresDelConteo().map(s => grupoProductoDe(s)))]; return { g, n: saboresDelConteo().length, total: saboresDelLocal().length } });
  ok(c.g.length === 1 && c.g[0] === "vasquetas" && c.n < c.total, "Conteo cámara: solo productos de Vasquetas (" + c.n + " de " + c.total + ")");
  ok(/Reabierto solo para Vasquetas\. El resto no se toca/.test(await page.$eval("#main", e => e.innerText)), "Conteo cámara muestra la nota");
  const l = await page.evaluate(() => { S.conteo = null; invIniciar(); const g = [...new Set(invSabores().map(s => grupoProductoDe(s)))]; return { g, n: invSabores().length } });
  ok(l.g.length === 1 && l.g[0] === "vasquetas", "Conteo local: solo Vasquetas");
  ok(/Reabierto solo para Vasquetas/.test(await page.$eval("#main", e => e.innerText)), "Conteo local muestra la nota");
  // Sin rubro: todo igual que hoy
  await page.evaluate(async () => { await api("cerrarReapertura", { local: S.local, parte: "todo" }); S.inv = null; S.reapertura = null });
  await page.evaluate(async () => { await api("reabrirConteoInicial", { local: S.local, pin: "1234", motivo: "todo el local" }); await cargarConteoBloqueado(); invIniciar() });
  const t = await page.evaluate(() => ({ r: S.reapertura.camara.rubro || "", n: invSabores().length, tot: saboresDelLocalBase().length }));
  ok(t.r === "" && t.n === t.tot, "sin rubro el local se cuenta entero");
  // (1.273.0) «Cerrar ahora»
  await page.evaluate(async () => { await api("reabrirConteoInicial", { local: S.local, pin: "1234", motivo: "para cerrar" }); await cargarConteoBloqueado(); const d = document.createElement("div"); d.id = "tcer"; d.innerHTML = invReabrirHTML({ tipo: "inicial", id: 1 }); document.body.appendChild(d) });
  ok(!!(await page.$("#tcer [data-inv-cerrar]")), "supervisión ve «Cerrar ahora» en Stock cuando está reabierto");
  await page.$eval("#tcer [data-inv-cerrar]", e => e.click()); await page.waitForTimeout(200);
  ok(/¿Cerrar el conteo ahora\?/.test(await page.$eval("#ctlOv", e => e.innerText)), "confirmación propia de la app");
  await page.click("#ctlOv [data-ctl-no]"); ok(!(await page.$("#ctlOv")), "Cancelar no cierra nada");
  ok(!!(await page.evaluate(() => cargarConteoBloqueado().then(() => S.reapertura))), "sigue abierto tras cancelar");
  await page.$eval("#tcer [data-inv-cerrar]", e => e.click()); await page.waitForTimeout(100); await page.click("#ctlOv [data-ctl-si]"); await page.waitForTimeout(700);
  const rea2 = await page.evaluate(async () => { await cargarConteoBloqueado(); return S.reapertura });
  ok(!rea2, "tras Cerrar el estado vuelve a cerrado");
  const ctl = await page.evaluate(() => { const C = controlEstado(); C.det = "Local prueba"; const c = { id: 1, tipo: "inicial", ts: Date.now(), desbloqueado_hasta: Date.now() + 1e6 };
    const ab = ctlAccionesHTML({ ...c, tipo: "parcial" }, { reapertura: null }); const ce = ctlAccionesHTML({ ...c, desbloqueado_hasta: 0 }, { reapertura: null });
    const rb = ctlAccionesHTML({ ...c, desbloqueado_hasta: 0 }, { reapertura: { camara: { hasta: Date.now() + 1e6 }, local: null } });
    S.empleado.rol = "encargado"; S.reapertura = { camara: { hasta: Date.now() + 1e6 }, local: null }; const resp = invReabrirHTML({ tipo: "inicial", id: 1 }); return { ab: /data-ctl-cerrar/.test(ab), ce: /data-ctl-cerrar/.test(ce), rb: /data-ctl-cerrar/.test(rb), resp: /Cerrar ahora/.test(resp) } });
  ok(ctl.ab && ctl.rb && !ctl.ce, "Control: «Cerrar ahora» solo si está habilitado o reabierto");
  ok(!ctl.resp, "el responsable no ve «Cerrar ahora»");
  ok(!err.length, "sin errores de consola " + err.join("|"));
  await b.close(); console.log("FALLAS " + fallas); process.exit(fallas ? 1 : 0);
})();
