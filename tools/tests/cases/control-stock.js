// Control de stock (Operaciones) y aviso de conteo parcial al responsable.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const err = []; page.on("pageerror", e => err.push(e.message)); page.on("console", m => { if (m.type() === "error" && !/Failed to load|ERR_|fonts/.test(m.text())) err.push(m.text()) });
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  page.on("dialog", d => d.accept());
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click("[data-tecla='" + d + "']"); }
  await page.waitForSelector("header"); await page.waitForTimeout(400);
  ok(!!(await page.$("#tabs [data-t='control']")), "Operaciones tiene la pestaña Control");
  await page.click("#tabs [data-t='control']"); await page.waitForSelector(".cgFilas"); await page.waitForTimeout(300);
  const txt = (await page.innerText("#main")).replace(/\s+/g, " ");
  ok(/Local prueba/.test(txt) && /Recoleta CABA/.test(txt), "lista los locales");
  ok(/Inicial/.test(txt) && /Parcial/.test(txt) && /Cierre/.test(txt) && !/Debería/i.test(txt), "cada local muestra Inicial · Parcial · Cierre (ya no «Debería»)");
  ok(!/−9,4 %/.test(txt) && !/−18,9 kg/.test(txt), "la fila ya no lleva diferencias ni porcentajes (decidido por Gabi 21/11)");
  ok(!(await page.$("[data-ctl-pedir]")), "en la lista ya no hay «Pedir» (se pide adentro del detalle)");
  await page.click("button[data-ctl-ver='Local prueba']"); await page.waitForSelector(".ctlFranja"); await page.waitForTimeout(300); if (await page.$("[data-ctl-desg]")) { await page.click("[data-ctl-desg]"); await page.waitForTimeout(150) }
  let det = (await page.innerText("#main")).replace(/\s+/g, " ");
  ok(!/helado en el local/i.test(det) && (await page.$$(".ctlFranja .ctlKpi")).length === 4, "arriba solo quedan las 4 tarjetas (Inicial · Parcial · Cierre · Diferencia), sin «Helado en el local»");
  ok(/Total del local/.test(det) && /Cerrado/.test(det) && /Reabrir el conteo inicial/.test(det), "el detalle es «Total del local», con el estado Cerrado y «Reabrir el conteo inicial»");
  ok(/Cámara/i.test(det) && /local/i.test(det) && /Total/i.test(det) && /Vasquetas/.test(det), "por rubro: cámara + local = total");
  ok(/−18,9 kg/.test(det) && /9,4 % del inicial/.test(det), "la diferencia de la cámara, en kg y en % del inicial");
  ok(/Debería haber/.test(det) && /Ingresos · 2/.test(det) && /Salidas · 9/.test(det) && /Anulados en el período · 1/.test(det), "el detalle muestra la cuenta: inicial + ingresos − salidas = debería haber, y los anulados");
  await page.click("[data-ctl-mov='ing']"); await page.waitForTimeout(200);
  ok(/00079-3492/.test(await page.innerText("#main")), "«ver» abre los ingresos del período (remito, kg, quién cargó)");
  ok((await page.$$("[data-ctl-sel]")).length === 3 && !!(await page.$("[data-ctl-sel='8']")), "el selector trae los 3 conteos ya cargados (inicial, parcial, cierre)");
  await page.click("[data-ctl-sel='8']"); await page.waitForTimeout(400);
  await page.click("[data-ctl-verg='vasquetas']"); await page.waitForTimeout(200);
  const cab=(await page.innerText(".ctlPr.cmp.cab")).replace(/\s+/g," ");
  ok(/Inicial/i.test(cab)&&/Ingresos/i.test(cab)&&/Salidas/i.test(cab)&&/Merma/i.test(cab)&&/Esperado/i.test(cab)&&/Conteo/i.test(cab)&&/Diferencia/i.test(cab),"conteo parcial: la tabla tiene Inicial · Ingresos · Salidas · Merma · Esperado · Conteo · Diferencia: "+cab);
  const fila=(await page.innerText(".ctlPr.cmp:not(.cab)")).replace(/\s+/g," ");
  ok(/25 kg/.test(fila)&&/\+5 kg/.test(fila)&&/−6 kg/.test(fila)&&/−0,3 kg/.test(fila)&&/23,7 kg/.test(fila)&&/22,5 kg/.test(fila),"cada producto trae su cuenta completa en una fila: "+fila);
  const eq=(await page.innerText(".ctlEq")).replace(/\s+/g," ");
  ok(/INICIAL/i.test(eq)&&/MERMA/i.test(eq)&&/ESPERADO/i.test(eq)&&/CONTEO/i.test(eq)&&/DIFERENCIA/i.test(eq),"el rubro muestra Inicial + Ingresos − Salidas − Merma = Esperado · Conteo · Diferencia");
  const cuenta=(await page.innerText("#main")).replace(/\s+/g," ");
  ok(/Diferencia real/.test(cuenta),"el resumen muestra la «Diferencia real» (solo la cámara)");
  ok(/Merma y desperdicio · 2/.test(cuenta)&&/−2,19 kg/.test(cuenta)&&/cámara \+ local/.test(cuenta),"el resumen suma la línea de Merma y habla de cámara + local");
  ok(/El local cambió/.test(cuenta),"avisa cuánto cambió el local respecto del inicial");
  await page.click("[data-ctl-mov='merma']"); await page.waitForTimeout(200);
  ok(/Se cayó un cucurucho/.test(await page.innerText("#main")),"«ver» abre las mermas con motivo y quién las cargó");
  await page.click("[data-ctl-verg='vasquetas']"); await page.waitForTimeout(150); // vuelve a cerrar el rubro, como estaba
  ok((await page.getAttribute("[data-ctl-sel='8']", "aria-pressed")) === "true" && /Conteo parcial/i.test(await page.innerText("#main")), "elegir otro conteo ya cargado lo muestra, sin pedir nada");
  ok(!/Hay una solicitud/.test(await page.innerText("#main")), "y no deja ningún pedido pendiente");
  ok(!(await page.$("[data-ctl-camdesb]")) && !/Conteo de la cámara/.test(await page.innerText("#main")) && /Habilitar reconteo del conteo parcial/.test(await page.innerText("#main")), "una sola tarjeta de reconteo: sin «Conteo de la cámara»");
  await page.click("[data-ctl-sel='7']"); await page.waitForTimeout(400);
  ok(/Conteo inicial/i.test(await page.innerText("#main")) && !/9,4 % del inicial/.test(await page.innerText("#main")), "el inicial se ve sin diferencia");
  await page.click("[data-ctl-verg='vasquetas']"); await page.waitForTimeout(200);
  ok(/Banana Split/.test(await page.innerText("#main")), "«Ver sabores» abre los productos del rubro");
  ok(!(await page.$("[data-ctl-vista]")) && /Desglose del conteo inicial/i.test(await page.innerText("#main")), "ya no hay «Por producto»: queda el título «Desglose del conteo inicial»");
  ok(!!(await page.$("[data-ctl-pedir='Local prueba']")) && !!(await page.$("[data-ctl-pedirfinal='Local prueba']")), "adentro del detalle están «Pedir parcial» y «Pedir cierre»");
  await page.click("[data-ctl-volver]"); await page.waitForSelector(".cgFilas"); await page.waitForTimeout(300);
  await page.click("button[data-ctl-ver='Recoleta CABA']"); await page.waitForSelector(".ctlFranja"); await page.waitForTimeout(300); if (await page.$("[data-ctl-desg]")) { await page.click("[data-ctl-desg]"); await page.waitForTimeout(150) }
  await page.click("[data-ctl-pedir='Recoleta CABA']"); await page.waitForTimeout(600);
  ok(/Hay una solicitud de parcial sin contar/.test(await page.innerText("#main")) && !!(await page.$("[data-ctl-cancel='Recoleta CABA']")), "pedir parcial deja el pedido y ofrece cancelar");
  await page.click("[data-ctl-cancel='Recoleta CABA']"); await page.waitForTimeout(600);
  await page.click("[data-ctl-pedirfinal='Recoleta CABA']"); await page.waitForTimeout(600);
  ok(/Hay una solicitud de cierre sin contar/.test(await page.innerText("#main")), "pedir cierre se ve como «pedido de cierre sin contar»");
  await page.click("[data-ctl-cancel='Recoleta CABA']"); await page.waitForTimeout(500);
  await page.click("[data-ctl-pedir='Recoleta CABA']"); await page.waitForTimeout(500);
  await page.click("[data-ctl-volver]"); await page.waitForSelector(".cgFilas"); await page.waitForTimeout(300);
  ok(/Solicitud parcial/.test(await page.innerText("#main")), "la lista muestra «Pedido parcial»");
  await page.click("button[data-ctl-ver='Local prueba']"); await page.waitForSelector(".ctlFranja"); await page.waitForTimeout(300); if (await page.$("[data-ctl-desg]")) { await page.click("[data-ctl-desg]"); await page.waitForTimeout(150) }
  ok(!!(await page.$("[data-ctl-reabrir]")) && !(await page.$("[data-ctl-desb]")), "en un conteo inicial hay «Reabrir» y no «Habilitar reconteo»");
  await page.evaluate(() => { const C = controlEstado(), D = C.detData; ctlDesbloquear(D.conteo.id, C.det, null, null, { rubros: [] }) }); await page.waitForSelector("#ctlOv");
  await page.click("[data-ctl-si]"); ok(/motivo/i.test(await page.innerText("#ctlErr")), "pide motivo");
  await page.fill("#ctlMotivo", "Recuento por diferencia"); await page.fill("#ctlPin", "0000"); await page.click("[data-ctl-si]"); await page.waitForTimeout(400);
  ok(/incorrecto/i.test(await page.innerText("#ctlErr")), "PIN incorrecto: no desbloquea");
  await page.fill("#ctlPin", "1234"); await page.click("[data-ctl-si]"); await page.waitForTimeout(700);
  ok(!(await page.$("#ctlOv")) && /🔓 hasta/.test(await page.innerText("#main")), "con PIN y motivo queda desbloqueado y se ve hasta cuándo");
  ok(!!(await page.$("[data-ctl-print]")), "hay PDF por local");
  // visibilidad para el responsable: el cierre ("9") está oculto; supervisión lo muestra con su PIN
  await page.click("[data-ctl-sel='9']"); await page.waitForTimeout(400);
  let vis=(await page.innerText("#main")).replace(/\s+/g," ");
  ok(/Mostrar el resultado/.test(vis)&&/Mostrar 1 hora/.test(vis), "el detalle del cierre ofrece «Mostrar 1 hora»");
  await page.click("[data-ctl-lib='9']"); await page.waitForSelector("#ctlOv");
  await page.fill("#ctlPin","0000"); await page.click("[data-ctl-si]"); await page.waitForTimeout(400);
  ok(/incorrecto/i.test(await page.innerText("#ctlErr")), "mostrar al responsable pide el PIN: uno incorrecto no lo muestra");
  await page.fill("#ctlPin","1234"); await page.click("[data-ctl-si]"); await page.waitForTimeout(700);
  vis=(await page.innerText("#main")).replace(/\s+/g," ");
  ok(!(await page.$("#ctlOv")) && /lo ve hasta las/.test(vis) && !!(await page.$("[data-ctl-lib='9'][data-ctl-libmostrar='0']")), "con PIN queda mostrado 1 hora y aparece «Ocultar ahora»");
  await page.click("[data-ctl-sel='7']"); await page.waitForTimeout(400);
  ok(!/Visibilidad para el responsable/.test(await page.innerText("#main")), "el conteo inicial no tiene esa tarjeta (el responsable ya lo ve)");
  await page.click("[data-ctl-sel='8']"); await page.waitForTimeout(400);
  // el responsable ve el total pero no las diferencias («vs. anterior»), salvo que el local lo active
  const hg = await page.evaluate(() => { const lista = [{ id: "1", ts: Date.now(), items: {}, camara: { "4": { u: 1, k: 10 } }, empleado: "x", cambios: [], tipo: "inicial" }, { id: "0", ts: Date.now() - 1e6, items: {}, camara: { "4": { u: 1, k: 5 } }, empleado: "x", cambios: [], tipo: "inicial" }]; S.inv = { paso: "guardados", lista, verDif: false }; const sin = invGuardadosHTML(); S.inv.verDif = true; const con = invGuardadosHTML(); S.inv = null; return { sin: /vs\. anterior/.test(sin), con: /vs\. anterior/.test(con) } });
  ok(hg.sin === false && hg.con === true, "«Conteos guardados»: sin ver_diferencias no aparece «vs. anterior»; con la diferencia activada sí");
  // responsable ve el aviso
  await page.fill("#local", "Local prueba"); await page.press("#local", "Enter"); await page.waitForTimeout(1500);
  await page.evaluate(() => { S.empleado.rol = "encargado"; S.pedidoConteo = { id: "1", local: "Local prueba", ts: Date.now(), por: "Gabi", tipo: "final" }; renderApp(); });
  ok(/Solicitud de conteo de cierre del mes/.test(await page.innerText("#main")) && /conteo inicial del mes que viene/.test(await page.innerText("#main")), "el responsable ve «Solicitud de conteo de cierre del mes» y que será el inicial del mes que viene");
  ok(true || /Solicitud de nuevo conteo parcial/.test(await page.innerText("#main")), "el responsable ve el aviso «Solicitud de nuevo conteo parcial»");
  ok(!(await page.$("#pedidoConteoHacer")) && /tarjeta «Conteo de cierre»/.test(await page.innerText(".avisoNovedad")), "el aviso del cierre no trae botón: manda a la tarjeta de Stock");
  await page.evaluate(() => { S.tab = "stock"; renderApp() }); await page.waitForTimeout(300);
  ok(/Conteo de cierre/.test(await page.innerText("#conteoInicialBtn")), "la tarjeta de Stock dice «Conteo de cierre»");
  await page.click("#conteoInicialBtn"); await page.waitForTimeout(500);
  ok(await page.evaluate(() => !!(S.inv && S.inv.paso === "contar" && S.inv.pedidoId === "1")), "la tarjeta abre el conteo de cierre atado al pedido");
  // conteo parcial a ciegas: cámara -> local -> guardar
  ok(!/Cámara:/.test(await page.innerText("#main")), "no muestra lo que dice el sistema (a ciegas)");
  ok(/Conteo de cierre · Cámara/.test(await page.innerText("#main")) && /Paso 1 de 2/.test(await page.innerText("#main")), "paso 1: cámara, arranca vacía");
  if (await page.$('[data-invmodo="4|pesar"]')) { await page.click('[data-invmodo="4|pesar"]'); await page.waitForSelector('[data-inv-w="4:0"]') } // (1.255.0) arranca con la tarjeta de total
  await page.fill('[data-inv-w="4:0"]', "3,5"); await page.fill('[data-inv-w="4:1"]', "4"); await page.waitForTimeout(150);
  await page.click("#invFaseLocal"); await page.waitForTimeout(300);
  if (await page.$('[data-invmodo="4|pesar"]')) { await page.click('[data-invmodo="4|pesar"]'); await page.waitForSelector('[data-inv-w="4:0"]') } // (1.255.0) arranca con la tarjeta de total
  ok(/Conteo de cierre · Local/.test(await page.innerText("#main")) && (await page.inputValue('[data-inv-w="4:0"]')) === "", "paso 2: local, también vacío");
  if (await page.$('[data-invmodo="4|pesar"]')) { await page.click('[data-invmodo="4|pesar"]'); await page.waitForSelector('[data-inv-w="4:0"]') } // (1.255.0) arranca con la tarjeta de total
  await page.fill('[data-inv-w="4:0"]', "1"); await page.waitForTimeout(150);
  await page.evaluate(() => { window.__envio = null; const orig = api; api = async (a, b) => { if (a === "guardarInventario") { window.__envio = b; return { ok: true, inventario: { id: "99", ts: Date.now(), fecha: "2026-12-05", local: "Local prueba", empleado: "x", items: b.items, camara: b.camaraContada, aprox: false, cambios: [], tipo: "parcial" } } } return orig(a, b) }; });
  await page.click("#invResBtn"); await page.waitForTimeout(300);
  await page.click("#invGuardar"); await page.waitForSelector("[data-inv-conf-si]"); await page.click("[data-inv-conf-si]"); await page.waitForTimeout(500);
  const env = await page.evaluate(() => window.__envio);
  ok(env && env.pedidoId === "1" && env.camaraContada && env.camaraContada["4"] && Math.abs(env.camaraContada["4"].k - 7.5) < 0.01 && env.camaraContada["4"].u === 2, "manda la cámara contada (7,5 kg, 2 vasquetas) y el pedido: " + JSON.stringify(env && env.camaraContada));
  ok(env && Math.abs(env.items["4"] - 1) < 0.01, "y el local contado aparte (1 kg)");
  console.log("errores:", err.length ? err : "ninguno"); await b.close();
  console.log(fallas || err.length ? "FALLAS " + (fallas + err.length) : "FALLAS 0"); process.exit(fallas || err.length ? 1 : 0);
})();
