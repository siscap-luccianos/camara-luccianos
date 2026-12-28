// (1.289.0) «Solicitar ajuste de cámara» en TODOS los locales (aquí, un local de Argentina con conteo inicial): solo responsables,
// pedir → habilitar con PIN → cámara completa desde el stock actual → revisar (Había/Queda/Dif. + kilos con peso promedio) → guardar cambia el stock
// vigente; Historial «ajuste de cámara» y Control con la línea aparte. Capturas en crema y dorado, a 390 y 1280 px.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(); let fallas = 0;
  const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  const err = [];
  const abrir = async (local, w) => { const p = await (await b.newContext({ viewport: { width: w, height: 900 }, deviceScaleFactor: 1 })).newPage(); p.on("pageerror", e => err.push(e.message)); await p.goto("http://localhost:8987/"); await p.waitForSelector("#authLocal"); await p.fill("#authLocal", local); await p.click("#authLocalOk"); return p };
  const pin = async p => { await p.waitForSelector("[data-tecla]"); for (const d of "1234") await p.click(`[data-tecla="${d}"]`); await p.waitForSelector("header"); await p.waitForTimeout(700) };
  const texto = p => p.evaluate(() => document.querySelector("main").innerText);
  const refrescar = async p => { await p.evaluate(async () => { document.activeElement.blur(); await cargarDatos(); renderApp() }); await p.waitForTimeout(150) };
  const foto = async (p, n, tema) => { await p.evaluate(t => { ls.set("tema", t); aplicarTema(); renderApp(); window.scrollTo(0, 0) }, tema); await p.waitForTimeout(150); await p.screenshot({ path: n + "-" + tema + ".png", fullPage: true }) };

  const L = await abrir("Local Argentina", 390);
  await L.waitForSelector("[data-authemp]"); await L.click('[data-authemp="25"]'); await pin(L);
  await L.evaluate(() => { S.tab = "stock"; renderApp() });
  ok(await L.evaluate(() => !S.ajustesPedido && S.ajusteCamara && !!document.querySelector("#conteoInicialBtn")), "un local de Argentina CON conteo inicial");
  ok(await L.evaluate(() => /Solicitar ajuste de cámara/.test(document.querySelector("#ajPedir").innerText) && /Solo responsables/.test(document.querySelector("#ajPedir").innerText) && /Pedir/.test(document.querySelector("#ajPedir").innerText)), "ve la tarjeta «Solicitar ajuste de cámara · Solo responsables · Pedir»");
  await foto(L, "ac1-stock", "crema"); await foto(L, "ac1-stock", "dorado"); await L.evaluate(() => { ls.set("tema", "crema"); aplicarTema(); renderApp() });
  for (const rol of ["colaborador", "produccion"]) ok(await L.evaluate(r => { const e0 = S.empleado; S.empleado = { ...e0, rol: r }; const v = ajusteTarjetaHTML() === ""; S.empleado = e0; return v }, rol), "el " + rol + " no ve la tarjeta");
  ok(await L.evaluate(async () => { const r = await api("pedirAjuste", { local: S.local, motivo: "x".repeat(5) }); return !!r }), "(sanidad del simulador)");
  // el pedido de sanidad quedó abierto: se rechaza para volver a empezar
  await L.evaluate(async () => { const a = (await api("controlStock", {})).ajustes; for (const x of a) await api("decidirAjuste", { ajusteId: x.id, decision: "rechazar", motivo: "limpiar" }); await cargarDatos(); renderApp() });

  await L.click("#ajPedir"); await L.waitForSelector("#ajMotivo");
  ok(/¿Por qué necesitás ajustar\?/.test(await L.innerText("#ajOv")) && /Esperando permiso/.test(await L.innerText("#ajOv")) && await L.$eval("#ajMotivo", e => e.tagName === "TEXTAREA"), "el pedido pregunta el motivo (textarea, con la nota del mock)");
  await L.screenshot({ path: "ac2-pedir-crema.png" });
  await L.fill("#ajMotivo", "Salidas de vasquetas que no se cargaron la semana pasada"); await L.click("#ajSi"); await L.waitForSelector("#ajOv", { state: "detached" });
  ok(/Esperando permiso/.test(await texto(L)), "queda esperando permiso");

  const O = await abrir("Operaciones", 1280);
  await O.waitForSelector("#authClave"); await O.fill("#authClave", "op2024"); await O.keyboard.press("Enter");
  await O.waitForSelector("[data-authemp]"); await O.click("[data-authemp]"); await pin(O);
  await O.evaluate(() => { S.tab = "control"; renderApp() }); await O.waitForSelector("#ajPedidos");
  ok(/Local Argentina[\s\S]*Espera tu permiso[\s\S]*semana pasada/.test(await O.innerText("#ajPedidos")), "Operaciones › Stock › Pedidos de ajuste lo muestra");
  await O.screenshot({ path: "ac3-supervision-crema.png" });
  await O.click('[data-aj-decidir="habilitar"]'); await O.fill("#ajPin", "1234"); await O.click("#ajSi"); await O.waitForFunction(() => /Habilitado hasta/.test((document.querySelector("#ajPedidos") || {}).innerText || ""));

  await refrescar(L); await L.click("#ajCargar");
  ok(/Ajustá lo que no te cuadra/.test(await texto(L)) && /Cámara completa, con el stock actual/.test(await texto(L)) && /Stock actual: 12 vasquetas/.test(await texto(L)), "la pantalla parte del stock actual (cámara completa)");
  ok(await L.evaluate(() => document.querySelectorAll(".tabCat").length >= 1 && !!document.querySelector("#ajRevisarBtn") && /peso promedio/.test(document.querySelector("main").innerText)), "con las pestañas de rubro y la nota del peso promedio");
  ok(await L.$eval('[data-aj-input="5"]', i => i.value === "" ) && await L.$eval("#ajRevisarBtn", x => x.disabled), "no cambia nada hasta que se toca un sabor");
  await L.fill('[data-aj-input="5"]', "10"); await L.click('[data-aj-paso="17:-1"]');
  ok(await L.evaluate(() => document.querySelectorAll('[data-cestado="cambia"]').length === 2), "lo que cambia queda marcado");
  await foto(L, "ac4-ajustar", "crema"); await foto(L, "ac4-ajustar", "dorado"); await L.setViewportSize({ width: 1280, height: 900 }); await foto(L, "ac4-ajustar-1280", "crema"); await foto(L, "ac4-ajustar-1280", "dorado"); await L.setViewportSize({ width: 390, height: 900 }); await L.evaluate(() => { ls.set("tema", "crema"); aplicarTema(); renderApp() });
  await L.click("#ajRevisarBtn");
  const rev = await texto(L); if (process.env.DBG) console.log(JSON.stringify(rev));
  ok(/2 sabores cambian/.test(rev) && /Había/i.test(rev) && /Queda/i.test(rev) && /Dif\./i.test(rev) && /Se guarda como ajuste de cámara y cambia el stock vigente/.test(rev), "revisar y guardar: cuántos cambian y tabla Había / Queda / Dif.");
  // 12→10 (4,2 kg c/u) y 8→7 (4 kg c/u): había 20 u / 82,4 kg, queda 17 u / 70 kg → −3 u / −12,4 kg
  ok(/20[\s\S]*82,40 kg[\s\S]*17[\s\S]*70,00 kg[\s\S]*3[\s\S]*12,40 kg/.test(rev) && /kilos con peso promedio/.test(rev), "los kilos salen con el peso promedio (no se cargan): 82,4 → 70 kg");
  await foto(L, "ac5-revisar", "crema"); await foto(L, "ac5-revisar", "dorado"); await L.evaluate(() => { ls.set("tema", "crema"); aplicarTema(); renderApp() });
  await L.click("#ajGuardar"); await L.waitForSelector("#ajPedir");
  ok(await L.evaluate(() => { const s = stockMap(); return s["5"] === 10 && s["17"] === 7 && s["19"] === 4 }), "al guardar cambia el stock vigente y lo demás no se toca");
  ok(await L.evaluate(() => { const r = S.regs.find(esAjusteReg); return !!r && r.subtipo === "ajuste_camara" && r.items["5"] === -2 && r.kilos["5"] === -8.4 && r.kilos["17"] === -4 }), "queda un movimiento ajuste_camara con items firmados y kilos del peso promedio");
  ok(await L.evaluate(() => !S.ajuste && S.ajAbierto === false), "el pedido se cierra solo");
  await L.evaluate(() => { S.tab = "historial"; renderApp() }); await L.waitForTimeout(250);
  const h = await texto(L); ok(/ajuste de cámara/i.test(h) && /Pistacchio −2/.test(h) && !/conteo parcial|cambio de sabor/i.test(h), "Historial: AJUSTE DE CÁMARA con la diferencia por sabor");
  const det = await L.evaluate(() => detalleMovHTML(S.regs.find(esAjusteReg))); ok(/12 → 10/.test(det) && /8 → 7/.test(det) && /8,40 kg/.test(det), "el detalle dice Había → Queda y los kilos");
  await foto(L, "ac7-historial", "crema");

  // Control: línea aparte «Ajustes de cámara (dd/mm · quién)» + Stock vigente, sin tocar «Debería haber»
  const ctl = await O.evaluate(() => {
    const C = controlEstado(), ts = Date.now();
    const D = { mov: { ing: { n: 1, kg: 60, u: 0, lista: [] }, sal: { n: 1, kg: 95, u: 0, semanas: [] }, merma: { n: 0, kg: 0, lista: [] }, anulados: [], ajustes: { n: 1, kg: -12.4, u: 0, lista: [{ ts, kg: -12.4, u: 0, empleado: "Daniela Castillo", motivo: "no se cargó" }] } },
      dif: { kg: 0, u: 0, pctKg: 0 }, grupos: [{ g: "vasquetas", kg: true, esperado: 85, productos: [] }], varLocal: null };
    return ctlCuentaHTML(D, { camKg: 80, locKg: 0, ts }, { camKg: 120, locKg: 0, ts: ts - 9e8 });
  });
  const ct = ctl.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  ok(/Debería haber 85 kg[\s\S]*Ajustes de cámara \(\d\d\/\d\d · Daniela Castillo\) − ?12,4 kg[\s\S]*Stock vigente 72,6 kg[\s\S]*Contó/.test(ct.replace("−12", "− 12")) || /Ajustes de cámara \([^)]*Daniela Castillo\)\s*−12,4 kg[\s\S]*Stock vigente\s*72,6 kg/.test(ct), "Control: «Ajustes de cámara» en una línea aparte y Stock vigente = Debería haber + ajustes");
  await O.evaluate(h => { document.querySelector("main").innerHTML = '<div class="ctl" id="ctlTest" style="padding:16px;background:var(--bg)"><p class="sec">Operaciones › Stock › Local Argentina</p><h2 class="ingPreg">Control de cámara</h2>' + h + "</div>" }, ctl); await O.locator("#ctlTest").screenshot({ path: "ac6-control.png" });
  ok(!err.length, "sin errores de página " + err.join(" | "));
  await b.close(); console.log("FALLAS " + fallas); process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
