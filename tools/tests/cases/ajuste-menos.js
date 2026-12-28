// (1.291.0) Ajuste de cámara: «−» resta 1 al stock actual desde el primer toque, «+» suma, mínimo 0, ida y vuelta, marca el cambio.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(); let fallas = 0;
  const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  const err = [];
  const abrir = async (local, w) => { const p = await (await b.newContext({ viewport: { width: w, height: 900 } })).newPage(); p.on("pageerror", e => err.push(e.message)); await p.goto("http://localhost:8987/"); await p.waitForSelector("#authLocal"); await p.fill("#authLocal", local); await p.click("#authLocalOk"); return p };
  const pin = async p => { await p.waitForSelector("[data-tecla]"); for (const d of "1234") await p.click(`[data-tecla="${d}"]`); await p.waitForSelector("header"); await p.waitForTimeout(700) };
  const L = await abrir("Local Argentina", 390);
  await L.waitForSelector("[data-authemp]"); await L.click('[data-authemp="25"]'); await pin(L);
  await L.evaluate(() => { S.tab = "stock"; renderApp() });
  await L.click("#ajPedir"); await L.waitForSelector("#ajMotivo"); await L.fill("#ajMotivo", "prueba del boton menos"); await L.click("#ajSi"); await L.waitForSelector("#ajOv", { state: "detached" });
  const O = await abrir("Operaciones", 1280);
  await O.waitForSelector("#authClave"); await O.fill("#authClave", "op2024"); await O.keyboard.press("Enter");
  await O.waitForSelector("[data-authemp]"); await O.click("[data-authemp]"); await pin(O);
  await O.evaluate(() => { S.tab = "control"; renderApp() }); await O.waitForSelector("#ajPedidos");
  await O.click('[data-aj-decidir="habilitar"]'); await O.fill("#ajPin", "1234"); await O.click("#ajSi"); await O.waitForFunction(() => /Habilitado hasta/.test((document.querySelector("#ajPedidos") || {}).innerText || ""));
  await L.evaluate(async () => { document.activeElement.blur(); await cargarDatos(); renderApp() }); await L.waitForTimeout(150); await L.click("#ajCargar");
  const val = id => L.$eval(`[data-aj-input="${id}"]`, i => i.value);
  const hay = id => L.evaluate(i => +stockMap()[i] || 0, id);
  const ids = await L.evaluate(() => [...document.querySelectorAll("[data-aj-paso$=':-1']")].map(x => x.dataset.ajPaso.split(":")[0]));
  console.log("sabores con −:", ids.join(","));
  for (const id of ids.slice(0, 4)) {
    const h = await hay(id);
    ok(await val(id) === "", id + ": arranca vacío");
    await L.click(`[data-aj-paso="${id}:-1"]`);
    ok(+(await val(id)) === Math.max(0, h - 1), id + ": − baja de " + h + " a " + Math.max(0, h - 1) + " (da " + await val(id) + ")");
    ok(await L.evaluate(([i, hh]) => document.querySelector(`[data-aj-fila="${i}"]`).dataset.cestado === (hh > 0 ? "cambia" : undefined), [id, h]) || h === 0, id + ": queda marcado como cambio");
    await L.click(`[data-aj-paso="${id}:1"]`); ok(+(await val(id)) === h, id + ": + vuelve a " + h);
    await L.click(`[data-aj-paso="${id}:1"]`); ok(+(await val(id)) === h + 1, id + ": + sube a " + (h + 1));
    for (let k = 0; k < h + 3; k++) await L.click(`[data-aj-paso="${id}:-1"]`);
    ok(+(await val(id)) === 0, id + ": − no baja de 0");
  }
  const id = ids[0]; const h = await hay(id);
  await L.fill(`[data-aj-input="${id}"]`, String(h)); await L.click(`[data-aj-paso="${id}:-1"]`);
  ok(+(await val(id)) === Math.max(0, h - 1), "con un número escrito, − resta 1");
  await L.click("#ajRevisarBtn"); const rev = await L.evaluate(() => document.querySelector("main").innerText);
  ok(/\d sabor(es)? cambian?/.test(rev), "Revisar: cuenta el cambio (" + (rev.match(/\d+ sabor\w* cambia\w*/) || ["?"])[0] + ")");
  // el punto de partida es lo que se VE en la tarjeta, aunque el stock calculado cambie por detrás sin repintar
  await L.click("#ajEditar");
  const id2 = ids[1]; await L.fill(`[data-aj-input="${id2}"]`, ""); await L.evaluate(i => { ajPoner(i, null) }, id2); await L.evaluate(() => renderApp());
  const visto = +await L.$eval(`[data-aj-input="${id2}"]`, i => i.placeholder);
  await L.evaluate(() => { S.regs.push({ id: "x1", tipo: "ingreso", local: S.local, ts: Date.now() - 1000, items: Object.fromEntries(S.sabores.map(s => [s.id, 5])), total: 5 }) });
  await L.click(`[data-aj-paso="${id2}:-1"]`);
  ok(+(await val(id2)) === visto - 1, "− resta 1 al número que se ve (" + visto + " → " + (await val(id2)) + ")");
  ok(err.length === 0, "sin errores de consola " + err.join("|"));
  await b.close(); console.log("FALLAS " + fallas); process.exit(fallas ? 1 : 0);
})();
