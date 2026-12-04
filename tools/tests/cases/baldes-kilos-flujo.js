// (1.244.0) Con kilos reales los BALDES (tipo b) van en kilos también en Salida, Desperdicio, Ingreso, Devolución, remito y Stock.
// Límites de balde: 12 kg o más = raro (aviso), más de 15 kg = imposible, sin mínimo. Sin kilos reales todo sigue por unidad.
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

  // ---- 1) Salida: tocar el balde abre «¿Cuánto pesa?» y se pesa cada uno
  await page.evaluate(() => { S.tab = "salida"; S.salidaElegida = true; S.filtroFamilia = "baldes"; S.filtroCategoria = "todas"; renderApp() }); await page.waitForTimeout(300);
  const pes = await page.evaluate(() => ({ p: esPesable("108"), v: esPesable("4"), i: esPesable("49"), k: esKgConteo("108") }));
  ok(pes.p && pes.v && !pes.i, "esPesable: balde y vasqueta sí, icepop no");
  await page.evaluate(() => { document.querySelector('[data-add="108"]').click() }); await page.waitForSelector("#kilosOv", { timeout: 2000 });
  ok(/Choco torta/.test(await page.innerText("#kilosOv")) && /balde/i.test(await page.$eval("#kgPeso", e => e.getAttribute("aria-label"))), "tocar el balde abre el pad «¿Cuánto pesa?» (dice balde)");
  for (const k of "16") await page.click("#kilosOv [data-kg-tecla='" + k + "']");
  await page.click("#kilosOv [data-kg-ok]"); await page.waitForTimeout(100);
  ok(/balde/.test(await page.innerText("#kgMsg")) && !(await page.evaluate(() => S.cart.salida["108"])), "16 kg en un balde: se rechaza con mensaje de balde");
  await page.evaluate(() => { document.getElementById("kgPeso").value = "" });
  for (const k of "6,5") await page.click("#kilosOv [data-kg-tecla='" + k + "']");
  await page.click("#kilosOv [data-kg-ok]"); await page.waitForTimeout(100);
  await page.click("#kilosOv [data-kg-listo]"); await page.waitForTimeout(150);
  let s = await page.evaluate(() => ({ q: S.cart.salida["108"], p: pesosDe("salida")["108"] }));
  ok(s.q === 1 && JSON.stringify(s.p) === "[6.5]", "la salida guarda 1 balde con su peso real: " + JSON.stringify(s));
  ok(!(await page.$("#kilosOv")), "el pad se cierra con Listo");
  // sin pesar no se puede confirmar
  const falta = await page.evaluate(() => { S.cart.salida["108"] = 2; return esKgConteo("108") && (pesosDe("salida")["108"] || []).length < 2 });
  ok(falta, "con 2 baldes y 1 peso queda marcado como faltante de pesar");

  // ---- 2) Desperdicio también pide el peso del balde
  await page.evaluate(() => { S.cart.salida = {}; S.pesos = {}; S.tab = "salida"; S.modoDesperdicio = true; S.filtroFamilia = "baldes"; renderApp() }); await page.waitForTimeout(250);
  await page.evaluate(() => { sumarDesperdicio("108") }); 
  ok(!!(await page.waitForSelector("#kilosOv", { timeout: 1500 }).catch(() => null)), "Desperdicio: el balde abre el pad de peso");
  await page.evaluate(() => cerrarKilos());
  await page.evaluate(() => { S.modoDesperdicio = false });

  // ---- 3) Ingreso: cantidad + kilos totales con límites de balde
  await page.evaluate(() => { S.tab = "ingreso"; S.modoDevolucion = false; S.ingresoElegido = true; S.cart.ingreso = { "108": 2 }; S.kilosProduccion = {}; S.filtroFamilia = "baldes"; renderApp() }); await page.waitForTimeout(250);
  const ing = await page.evaluate(() => ({ f: kilosFilaHTML("108", 2), ini: kilosInlineHTML("108"), av0: kilosAvisoHTML("108", 2) }));
  ok(ing.f.includes("Kilos totales de 2 baldes") && ing.ini.includes('data-kilos="108"'), "Ingreso: el balde pide los kilos totales «de 2 baldes»");
  const lim = await page.evaluate(() => { const r = {}; S.kilosProduccion["108"] = "24"; r.raro = kilosAvisoHTML("108", 2).includes("kg por balde"); r.pRaro = kgVasqProblema("108", 2, 24, true);
    S.kilosProduccion["108"] = "20"; r.ok = kilosAvisoHTML("108", 2) === ""; r.pMalo = kgVasqProblema("108", 2, 31, true); r.pMin = kgVasqProblema("108", 2, 1, true); return r });
  ok(lim.raro && lim.pRaro === null, "12 kg por balde: avisa «raro» pero no bloquea");
  ok(lim.ok && lim.pMin === null, "sin mínimo: 2 baldes con 1 kg no bloquean");
  ok(/no pueden pesar 31 kg/.test(lim.pMalo || ""), "más de 15 kg por balde bloquea: " + lim.pMalo);
  // «Falta cargar kilos» en la barra
  await page.evaluate(() => { S.kilosProduccion = {}; renderBar() }); await page.waitForTimeout(150);
  ok(/Faltan los kilos totales de/.test(await page.innerText("#bar")) , "Ingreso de baldes sin kilos: la barra avisa «Faltan los kilos totales»");
  await page.evaluate(() => { S.kilosProduccion["108"] = "31"; renderBar() }); await page.waitForTimeout(150);
  ok(/Revisá los kilos/.test(await page.innerText("#bar")) && await page.$eval("#go", b => b.disabled), "31 kg en 2 baldes: «Revisá los kilos» y confirmar apagado");
  await page.evaluate(() => { S.kilosProduccion["108"] = "13"; renderBar() }); await page.waitForTimeout(150);
  ok(!/Faltan los kilos|Revisá los kilos/.test(await page.innerText("#bar")), "con 13 kg la barra queda limpia");

  // ---- 4) Remito: el renglón de balde lleva kilos editables y su aviso
  await page.evaluate(() => { S.lectorRemito = { items: [{ nombreDetectado: "BALDES - CHOCO TORTA - BALDE", cantidad: 2, bultos: 2, kilos: 24, saborId: "108", nombreSabor: "Choco torta", confianza: "alta" }], remitos: ["R-1"], fotoUrls: [], paginasLeidas: 1, bultosLeidosSabores: 0 }; S.tab = "ingreso"; S.modoLector = true; });
  const rem = await page.evaluate(() => { try { return lectorRemitoView() } catch (e) { return "ERR " + e.message } });
  ok(rem.includes('data-remito-kg="0"') && /kg por balde/.test(rem), "Remito: el renglón de balde muestra sus kilos y avisa «kg por balde» si da 12");
  const rem2 = await page.evaluate(() => { S.lectorRemito.items[0].kilos = 40; return lectorRemitoView() });
  ok(/no pueden pesar 40 kg/.test(rem2) && /Corregilo para cargar/.test(rem2), "Remito: 20 kg por balde es imposible, hay que corregir");
  await page.evaluate(() => { S.lectorRemito = null; S.modoLector = false });

  // ---- 5) Devolución: el balde que salió con peso vuelve tocándolo
  const dev = await page.evaluate(() => {
    S.tab = "ingreso"; S.modoDevolucion = true; S.cart.ingreso = {}; S.cart.devolucion = {};
    S.regs.push({ id: "zz1", tipo: "salida", subtipo: "", local: S.local, empleadoId: S.empleado.id, empleado: S.empleado.nombre, items: { "108": 2 }, kilos: {}, pesos: { "108": [6.1, 5.9] }, ts: Date.now() - 1000 });
    const p = pesosPendientesDev(); return { p: p["108"] };
  });
  ok(dev.p && JSON.stringify(dev.p.pesos) === "[6.1,5.9]", "Devolución: los baldes que salieron con peso figuran con su peso: " + JSON.stringify(dev.p));
  await page.evaluate(() => { renderApp() }); await page.waitForTimeout(250);
  ok(!!(await page.$('[data-devchip="108:0"]')), "Devolución: hay una ficha por balde para tocar");
  await page.click('[data-devchip="108:1"]'); await page.waitForTimeout(150);
  const dv = await page.evaluate(() => ({ q: S.cart.devolucion["108"], p: pesosDe("devolucion")["108"], k: S.kilosProduccion["108"] }));
  ok(dv.q === 1 && JSON.stringify(dv.p) === "[5.9]" && dv.k === "5,9", "devolver un balde: cantidad 1, peso 5,9 y kilos 5,9: " + JSON.stringify(dv));

  // ---- 6) Stock: los kilos de baldes suman a los kilos de cámara
  const km = await page.evaluate(() => {
    S.regs = S.regs.filter(r => r.id !== "zz1"); const base = kilosMap()["108"];
    S.regs.push({ id: "zz2", tipo: "ingreso", subtipo: "", local: S.local, items: { "108": 2 }, kilos: { "108": 13 }, pesos: {}, ts: Date.now() - 500 });
    const conIng = kilosMap()["108"];
    S.regs.push({ id: "zz3", tipo: "salida", subtipo: "", local: S.local, items: { "108": 1 }, kilos: {}, pesos: { "108": [6.5] }, ts: Date.now() - 400 });
    const conSal = kilosMap()["108"];
    S.regs.push({ id: "zz4", tipo: "salida", subtipo: "", local: S.local, items: { "108": 1 }, kilos: {}, pesos: {}, ts: Date.now() - 300 });
    const sinPeso = kilosMap()["108"];
    S.regs = S.regs.filter(r => !/^zz/.test(r.id));
    S.kilosReales = false; const off = ("108" in kilosMap()); S.kilosReales = true;
    return { base, conIng, conSal, sinPeso, off };
  });
  ok(km.base === 26, "kilosMap: el balde parte de los kilos del último conteo (26): " + km.base);
  ok(km.conIng === 39, "un ingreso con 13 kg suma a los kilos de cámara: " + km.conIng);
  ok(km.conSal === 32.5, "una salida con peso 6,5 resta ese peso real: " + km.conSal);
  ok(km.sinPeso === null, "un balde que salió sin peso deja «sin kilos cargados» (no se inventa un promedio)");
  ok(!km.off, "sin kilos reales no hay kilos de baldes");
  await page.evaluate(() => { S.tab = "stock"; S.hubInicial = false; S.inv = null; S.conteo = null; S.filtroFamilia = "baldes"; renderApp() }); await page.waitForTimeout(300);
  ok(/26,00? kg/.test(await page.innerText("main, #app")), "Stock: el renglón del balde muestra sus kilos");

  // ---- 7) Sin kilos reales todo por unidad
  const sin = await page.evaluate(() => { S.kilosReales = false; S.escanerPeso = false; const r = { pes: esPesable("108"), f: kilosFilaHTML("108", 2), ini: kilosInlineHTML("108"), kc: esKgConteo("108") }; S.kilosReales = true; return r });
  ok(!sin.pes && sin.f === "" && sin.ini === "" && !sin.kc, "sin kilos reales: el balde no se pesa ni pide kilos");
  ok(err.length === 0, "sin errores de consola: " + err.join(" | ").slice(0, 200));
  await b.close(); console.log(fallas ? "FALLAS " + fallas : "FALLAS 0"); process.exit(fallas ? 1 : 0);
})();
