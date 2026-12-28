// Ajuste de stock a pedido (Chile): pedir con motivo → habilitar con PIN en Operaciones → corregir solo un sabor → Historial. Y rechazo con respuesta.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(); let fallas = 0;
  const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  const err = [];
  const abrir = async (local, w) => { const p = await (await b.newContext({ viewport: { width: w, height: 860 }, deviceScaleFactor: 2 })).newPage(); p.on("pageerror", e => err.push(e.message)); await p.goto("http://localhost:8987/"); await p.waitForSelector("#authLocal"); await p.fill("#authLocal", local); await p.click("#authLocalOk"); return p };
  const pin = async p => { await p.waitForSelector("[data-tecla]"); for (const d of "1234") await p.click(`[data-tecla="${d}"]`); await p.waitForSelector("header"); await p.waitForTimeout(700) };
  const texto = p => p.evaluate(() => document.querySelector("main").innerText);
  const refrescar = async p => { await p.evaluate(async () => { document.activeElement.blur(); await cargarDatos(); renderApp() }); await p.waitForTimeout(150) };

  const L = await abrir("Alto Las Condes", 390);
  await L.waitForSelector("[data-authemp]"); await L.click('[data-authemp="21"]'); await pin(L);
  await L.evaluate(async () => { await api("registrar", { tipo: "ingreso", local: S.local, items: { 5: 12, 17: 8 } }); await cargarDatos(); S.tab = "ingreso"; renderApp() });
  ok(await L.evaluate(() => S.kilosSoloConteo && !kgCampoOk()), "el Ingreso de Chile no pide kilos");
  await L.evaluate(() => { S.tab = "stock"; renderApp() });
  await L.click("#ajPedir"); await L.click("#ajSi");
  ok(/motivo/i.test(await L.innerText("#ajErr")), "sin motivo no se envía");
  await L.fill("#ajMotivo", "Pistacchio: hay 10 y dice 12"); await L.screenshot({ path: "aj1-pedir.png" }); await L.click("#ajSi"); await L.waitForSelector("#ajOv", { state: "detached" });
  ok(/Esperando permiso/.test(await texto(L)) && !(await L.$("[data-aj-decidir]")), "queda esperando y el local no se lo puede habilitar solo");

  const O = await abrir("Operaciones", 1200);
  await O.waitForSelector("#authClave"); await O.fill("#authClave", "op2024"); await O.keyboard.press("Enter");
  await O.waitForSelector("[data-authemp]"); await O.click("[data-authemp]"); await pin(O);
  await O.evaluate(() => { S.tab = "control"; renderApp() }); await O.waitForSelector("#ajPedidos");
  ok(/Alto Las Condes[\s\S]*Espera tu permiso[\s\S]*hay 10 y dice 12/.test(await O.innerText("#ajPedidos")), "Operaciones muestra el pedido con local y motivo");
  await O.screenshot({ path: "aj2-operaciones.png" });
  await O.click('[data-aj-decidir="habilitar"]'); await O.fill("#ajPin", "9999"); await O.click("#ajSi"); await O.waitForFunction(() => /incorrecto/.test(document.querySelector("#ajErr").textContent));
  ok(true, "con PIN incorrecto no se habilita");
  await O.fill("#ajPin", "1234"); await O.click("#ajSi"); await O.waitForFunction(() => /Habilitado hasta/.test((document.querySelector("#ajPedidos") || {}).innerText || ""));

  await refrescar(L); ok(/Habilitado hasta/.test(await texto(L)), "el local ve hasta cuándo puede corregir"); await L.screenshot({ path: "aj3-habilitado.png" });
  await L.click("#ajCargar");
  ok(await L.$eval('[data-aj-input="5"]', i => i.value === "") && await L.$eval("#ajRevisarBtn", x => x.disabled), "los campos arrancan vacíos y no deja revisar sin cambios");
  await L.fill('[data-aj-input="5"]', "10"); await L.click('[data-aj-paso="17:1"]'); await L.click('[data-aj-paso="17:-1"]');
  ok(await L.evaluate(() => ajCambios(stockMap()).length === 1), "un número igual al de hoy no cuenta como cambio");
  await L.evaluate(() => window.scrollTo(0, 0)); await L.screenshot({ path: "aj4-corregir.png", fullPage: true });
  await L.reload(); await L.waitForSelector("header"); await L.waitForTimeout(800);
  await L.evaluate(() => { S.tab = "stock"; renderApp() }); await L.click("#ajCargar");
  ok(await L.inputValue('[data-aj-input="5"]') === "10", "al recargar la página no se pierde lo cargado");
  await L.fill('[data-aj-input="19"]', "0"); await L.click("#ajRevisarBtn");
  ok(/Pistacchio[\s\S]*12[\s\S]*10[\s\S]*− 2/.test(await texto(L)) && !/Dulce de leche|Frambuesa/.test(await texto(L)), "la revisión muestra solo lo que cambia (Había / Queda / Dif.)"); await L.screenshot({ path: "aj5-revisar.png" });
  await L.click("#ajGuardar"); await L.waitForSelector("#ajPedir");
  ok(await L.evaluate(() => { const s = stockMap(); return s["5"] === 10 && s["17"] === 8 }), "el stock queda en 10 y el resto no se toca");
  await L.evaluate(() => { S.tab = "historial"; renderApp() }); await L.waitForTimeout(200);
  const h = await texto(L); ok(/ajuste de cámara/i.test(h) && /Pistacchio −2/.test(h) && !/conteo parcial/i.test(h), "Historial lo muestra como ajuste de cámara con la diferencia");
  const det = await L.evaluate(() => detalleMovHTML(S.regs.find(esAjusteReg))); ok(/12 → 10/.test(det) && /habilitado por Admin Prueba: Pistacchio/.test(det), "el detalle dice antes → después, quién habilitó y el motivo");

  await L.evaluate(async () => { const r = await api("pedirAjuste", { local: S.local, motivo: "otro" }); S.tab = "stock" }); await O.evaluate(() => cargarControl()); await O.waitForSelector('[data-aj-decidir="rechazar"]');
  await O.click('[data-aj-decidir="rechazar"]'); await O.fill("#ajMotivo", "Contalo de nuevo"); await O.click("#ajSi"); await O.waitForSelector("#ajPedidos", { state: "detached" });
  await refrescar(L); ok(/no se aprobó: Contalo de nuevo/.test(await texto(L)) && !!(await L.$("#ajPedir")), "un rechazo muestra el porqué y deja pedir otra vez");
  ok(await L.evaluate(() => { S.empleado = { ...S.empleado, rol: "colaborador" }; const c = ajusteTarjetaHTML() === ""; S.empleado.rol = "produccion"; const p = ajusteTarjetaHTML() === ""; S.empleado.rol = "encargado"; S.ajusteCamara = false; const o = ajusteTarjetaHTML() === ""; S.ajusteCamara = true; return c && p && o && ajusteTarjetaHTML() !== "" }), "el colaborador y producción no ven la tarjeta (el servidor dice si el local la ofrece)");
  ok(!err.length, "sin errores de página " + err.join(" | "));
  await b.close(); console.log("FALLAS " + fallas); process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
