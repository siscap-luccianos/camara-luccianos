// Salida «Evento / Food truck»: tarjeta, flujo, registro con subtipo evento, Historial y Devolución.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const err = []; page.on("pageerror", e => err.push("pageerror " + e.message)); page.on("console", m => { if (m.type() === "error") err.push(m.text() + (m.location().url ? " @" + m.location().url : "")) });
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  page.on("dialog", d => d.accept());
  await page.goto("http://localhost:8998/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]");
  if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click(`[data-tecla="${d}"]`); }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  const irA = async n => { await page.fill("#local", n); await page.press("#local", "Enter"); await page.waitForTimeout(1200); };
  const salida = async () => { await page.click("#tabs [data-t='salida']"); await page.waitForTimeout(400); };

  // Local sin evento: no hay tarjeta
  await irA("Local prueba"); await salida();
  ok(await page.$("[data-sal-menu='evento']") === null, "eventoSalida false: sin tarjeta");

  await irA("Local evento"); await salida();
  ok(await page.evaluate(() => S.eventoSalida) === true, "datos() trae eventoSalida:true");
  ok(await page.$("[data-sal-menu='evento']") !== null, "encargado/admin ve la tarjeta Evento");
  // colaborador no
  const rolOrig = await page.evaluate(() => S.empleado.rol);
  await page.evaluate(() => { S.empleado.rol = "colaborador"; renderApp(); }); await page.waitForTimeout(200);
  ok(await page.$("[data-sal-menu='evento']") === null, "colaborador no ve la tarjeta");
  await page.evaluate(r => { S.empleado.rol = r; renderApp(); }, rolOrig); await page.waitForTimeout(200);
  ok(await page.$("[data-sal-menu='evento']") !== null, "vuelve a verse con el rol original");

  await page.click("[data-sal-menu='evento']"); await page.waitForTimeout(300);
  ok(await page.$("#eventoNombre") !== null && await page.$("#eventoFecha") !== null, "pantalla con nombre y fecha");
  ok(await page.$("[data-add='5']") !== null, "grilla de Salida presente");
  await page.click("[data-add='5']"); await page.click("[data-add='5']"); await page.waitForTimeout(200);
  await page.click(".tabCat[data-familia='chocolateria']"); await page.waitForTimeout(300);
  ok(await page.$("[data-add='117']") !== null, "incluye chocolatería aunque haya venta del día");
  await page.$eval("[data-add='117']", e => e.click()); await page.waitForSelector("#cantOv");
  await page.click("[data-cant-tecla='5']"); await page.click("[data-cant-listo]"); await page.waitForTimeout(300);
  // sin nombre: confirmar apagado
  let btn = await page.$("#bar button >> nth=-1");
  ok(btn && await btn.isDisabled(), "sin nombre el botón de confirmar está apagado");
  await page.fill("#eventoNombre", "Food truck Costanera"); await page.waitForTimeout(300);
  btn = await page.$("#bar button >> nth=-1");
  ok(btn && !(await btn.isDisabled()), "con nombre se habilita");
  await btn.click(); await page.waitForTimeout(500);
  ok((await page.innerText("main, #app")).includes("Food truck Costanera"), "la revisión muestra el nombre del evento");
  await page.click("#ok"); await page.waitForTimeout(900);
  const reg = await page.evaluate(() => S.regs.filter(r => r.subtipo === "evento").pop());
  ok(reg && reg.motivo === "Evento: Food truck Costanera", "registro con subtipo evento y motivo «Evento: Food truck Costanera» (motivo=" + (reg && reg.motivo) + ")");
  ok(reg && reg.items["5"] === 2 && reg.items["117"] === 5, "items correctos " + JSON.stringify(reg && reg.items));

  // Historial
  await page.click("#tabs [data-t='historial']"); await page.waitForTimeout(500);
  await page.evaluate(() => { S.rangoHist = "d7"; renderApp(); }); await page.waitForTimeout(300);
  if(await page.$(".hMov:has(.pill.evento)")){ await page.click(".hMov:has(.pill.evento)"); await page.waitForTimeout(300) }
  const h = await page.evaluate(() => document.querySelector("main").textContent);
  ok(!!(await page.$(".pill.evento")), "Historial: pill «evento»");
  if(!h.includes("Evento: Food truck Costanera")) console.log("HIST:", h.replace(/\s+/g," ").slice(0,700));
  ok(h.includes("Evento: Food truck Costanera"), "Historial muestra el motivo");
  ok(await page.$("[data-tipo-hist='evento']") !== null, "filtro «Evento / Food truck» presente");
  if (await page.$("[data-tipo-hist='evento']")) { ok(/Evento \/ Food truck/.test(await page.innerText("[data-tipo-hist='evento']")), "rótulo del filtro"); await page.click("[data-tipo-hist='evento']"); await page.waitForTimeout(300); ok(await page.$(".pill.evento") !== null, "filtrado deja el evento"); }

  // No cuenta como consumo
  const cons = await page.evaluate(() => { try { const d = salidasDias(7); return JSON.stringify(d) } catch (e) { return "ERR " + e.message } });
  console.log("salidasDias:", cons.slice(0, 200));
  const cuenta = await page.evaluate(() => { const r = S.regs.filter(x => x.subtipo === "evento"); const t = salidasDias(7); const s = typeof t === "object" ? JSON.stringify(t) : String(t); return s });
  ok(!/"117":\s*5\b/.test(cuenta), "117 (5 u. del evento) no figura como consumo");

  // Devolución lo ofrece
  const pend = await page.evaluate(() => { try { return JSON.stringify(pendienteDevolucionHoy()) } catch (e) { return "ERR " + e.message } });
  ok(/"5":\s*2/.test(pend) || /"5"/.test(pend), "pendienteDevolucionHoy reconoce lo sacado en el evento: " + pend.slice(0, 120));
  await page.click("#tabs [data-t='ingreso']"); await page.waitForTimeout(400);
  const dev = await page.$("[data-ing-menu='devolucion'], [data-ing-menu='dev']");
  ok(!!dev, "Ingreso ofrece Devolución");
  if (dev) { await dev.click(); await page.waitForTimeout(400); ok(await page.$("[data-dinc='5'], [data-dev='5'], .devChip, [data-cin='5'], [data-cant-input='5']") !== null || (await page.innerText("main")).includes("Cheesecake"), "la Devolución lista el sabor del evento"); }

  const errReal = err.filter(e => !/fotos\/\d+\.jpg/.test(e)); // fotos faltantes (107) son conocidas
  ok(errReal.length === 0, "sin errores de consola" + (errReal.length ? ": " + errReal.join(" | ") : ""));
  console.log(fallas ? "FALLAS " + fallas : "FALLAS 0"); await b.close(); process.exit(fallas ? 1 : 0);
})().catch(e => { console.error("ERROR", e.message); process.exit(1) });
