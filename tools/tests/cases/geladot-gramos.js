// Geladot (tipo "g"): TODO en gramos enteros con separador de miles («2.000 g»), rubro «Geladot's», nunca kg ni «unidades».
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage();
  const err = []; page.on("pageerror", e => err.push("pageerror " + e.message)); page.on("console", m => { if (m.type() === "error" && !/Failed to load|ERR_|fonts/.test(m.text())) err.push(m.text()) });
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  page.on("dialog", d => d.accept());
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click('[data-tecla="' + d + '"]') }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  await page.fill("#local", "Local prueba"); await page.press("#local", "Enter"); await page.waitForTimeout(1500);
  const txt = async sel => (await page.innerText(sel)).replace(/\s+/g, " ");
  const abrirGeladot = async () => { await page.click('[data-familia="geladot"]'); await page.waitForTimeout(200); const sub = await page.$('.subCat'); if (sub && !(await page.$('[data-add="194"]'))) { await sub.click(); await page.waitForTimeout(150) } };

  // 1) funciones base
  const f = await page.evaluate(() => ({ fmt: fmtG(20000), gel: fmtGel(7000), bar: totalBarTxt(["194"], { 194: 2500 }, 2500), g: gDeStr("2.000"), ls: limpiarGStr("2,5a0"), lbl: GRUPO_PRODUCTO_LABEL.geladot, fam: FAMILIA_LABEL.geladot, inv: invTxtG("geladot", 20) }));
  ok(f.fmt === "20.000 g" && f.gel === "7.000 g" && f.bar === "2.500 g", "formato: " + JSON.stringify(f));
  ok(f.g === 2000 && f.ls === "250", "el campo solo acepta dígitos");
  ok(f.lbl === "Geladot's" && f.fam === "Geladot's", "rubro «Geladot's»");
  ok(f.inv === "20.000 g", "total de un conteo inicial: «Geladot's: 20.000 g» (no «20 unidades») → " + f.inv);

  // 2) Salida: pill, tarjeta y carrito en gramos
  await page.click("#tabs [data-t='salida']"); await page.waitForTimeout(300);
  await page.click('[data-sal-menu="comun"]'); await page.waitForTimeout(300);
  ok(/Geladot's/.test(await txt('[data-familia="geladot"]')), "Salida: pill «Geladot's» — " + await txt('[data-familia="geladot"]'));
  await abrirGeladot();
  await page.click('[data-add="195"]'); await page.waitForSelector("#repOv"); await page.click('[data-rep-cancel]'); await page.waitForTimeout(100);
  await page.evaluate(() => { S.cart.salida["194"] = 2000; renderApp() }); await page.waitForTimeout(200);
  ok(/2\.000 g/.test(await txt('.card.sel .qty')), "Salida: la tarjeta marca «2.000 g» — " + await txt('.card.sel .qty'));
  ok(/2\.000 g/.test(await txt("#bar")) && !/unidad/.test(await txt("#bar")), "Salida: la barra dice «2.000 g», no unidades — " + await txt("#bar"));
  // revisión
  const rev = await page.evaluate(() => { S.confirm = true; renderApp(); return document.body.innerText.replace(/\s+/g, " ") });
  ok(/Geladot's · 2\.000 g/i.test(rev), "revisión: «Geladot's · 2.000 g»");
  await page.evaluate(() => { S.confirm = false; S.cart.salida = {}; renderApp() });

  // 3) Ingreso: gramos
  await page.click("#tabs [data-t='ingreso']"); await page.waitForTimeout(400);
  if (await page.$('[data-ing-menu="merc"]')) { await page.click('[data-ing-menu="merc"]'); await page.waitForTimeout(300) }
  await page.click('[data-familia="geladot"]'); await page.waitForTimeout(300);
  ok(/2\.500 g/.test(await txt('[data-icaja="194"]')), "Ingreso: «+1 caja (2.500 g)» — " + await txt('[data-icaja="194"]'));
  await page.fill('input[data-cant-input="194"]', "12500"); await page.dispatchEvent('input[data-cant-input="194"]', "input"); await page.waitForTimeout(150);
  ok(/= 12\.500 g/.test(await txt("#main")) && (await page.evaluate(() => S.cart.ingreso["194"])) === 12500, "Ingreso: 12500 → «12.500 g»");
  await page.fill('input[data-cant-input="194"]', ""); await page.dispatchEvent('input[data-cant-input="194"]', "input"); await page.waitForTimeout(200);
  await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.click('[data-icaja="194"]'); await page.waitForTimeout(200);
  ok(/= 2\.500 g/.test(await txt("#main")) && (await page.evaluate(() => S.cart.ingreso["194"])) === 2500, "Ingreso: +1 caja suma 2.500 g: «2.500 g» " + JSON.stringify(await page.evaluate(() => S.cart.ingreso)));
  await page.evaluate(() => { S.cart.ingreso = {}; renderApp() });

  // 4) Stock + Conteo
  await page.evaluate(() => document.querySelector("#tabs [data-t='stock']").click()); await page.waitForTimeout(500);
  await page.click('[data-familia="geladot"]'); await page.waitForTimeout(300);
  ok(/7\.000/.test(await txt("main")) && !/cajas/.test(await txt(".grid, .rows, main")), "Stock: «7.000 g», sin «cajas»");
  await page.evaluate(() => abrirElegirConteo()); await page.waitForSelector("#contOv");
  await page.evaluate(() => { document.querySelector("#contOv [data-ce=\"todo\"]").click(); document.querySelector("#contOv [data-ce-empezar]").click() }); await page.waitForTimeout(700);
  const pill = await page.$('[data-familia="geladot"]'); if (pill) { await pill.click(); await page.waitForTimeout(300) }
  const campo = await page.$('input[data-c="194"]');
  ok(!!campo && (await campo.getAttribute("placeholder")) === "0 g", "Conteo cámara: campo en gramos (placeholder «0 g»)");
  if (campo) {
    await campo.fill("1500"); await campo.dispatchEvent("input"); await page.waitForTimeout(150);
    ok(/= 1\.500 g/.test(await txt('[data-gelhelp="194"]')), "Conteo cámara: 1500 → «1.500 g»");
    await page.click('[data-cinc="194"]'); await page.waitForTimeout(100);
    ok((await page.inputValue('input[data-c="194"]')) === "4000", "Conteo cámara: + suma una caja (4000)");
    ok((await page.evaluate(() => S.conteo["194"])) === 4000, "Conteo cámara: guarda 4000 g");
  }
  await page.evaluate(() => { S.conteoTocado = {}; S.conteo = null; S.conteoRevisar = false; S.conteoAlcance = "todo"; });

  // 5) Conteo local (inventario): gramos por dentro en kilos, por fuera en gramos
  const inv = await page.evaluate(() => { const s = S.saboresPorId["194"]; return { num: invNum(s, "2500"), txt: invFmtNum(s, 2.5), cant: invCant(s, 2.5), ver: invVerTxt(s, 0.03), un: invUn(s) } });
  ok(inv.num === 2.5 && inv.txt === "2.500" && inv.cant === "2.500 g" && inv.ver === "30" && inv.un === "g", "inventario: 2500 g ↔ 2,5 kg guardado: " + JSON.stringify(inv));
  await page.evaluate(() => document.querySelector("#tabs [data-t='stock']").click()); await page.waitForTimeout(400);
  await page.evaluate(() => { const c = document.querySelector("#conteoInicialBtn"); if (c) c.click() }); await page.waitForTimeout(200);
  if (await page.$("#invBtn")) {
    await page.click("#invBtn"); await page.waitForTimeout(400);
    await page.click('[data-familia="geladot"]'); await page.waitForTimeout(300);
    ok(!!(await page.$('[data-inv-in="194"]')), "Conteo local: hay campo de Geladot");
    await page.fill('[data-inv-in="194"]', "1800"); await page.dispatchEvent('[data-inv-in="194"]', "input"); await page.waitForTimeout(150);
    ok((await page.evaluate(() => S.inv.items["194"])) === 1.8, "Conteo local: 1800 g se guarda como 1,8 kg por dentro");
    await page.click('[data-inv-inc="194"]'); await page.waitForTimeout(150);
    ok((await page.inputValue('[data-inv-in="194"]')) === "2300", "Conteo local: + suma 500 g (2300)");
    const res = await page.evaluate(() => { const d = invDatos(); const fi = invFilas(d); const t = invTotales(fi); return { g: t.geladot ? invTxtG("geladot", t.geladot.loc) : null } });
    ok(res.g === "2.300 g", "Conteo local: total del rubro «2.300 g» → " + res.g);
  }

  // 6) Historial: movimientos con Geladot en gramos
  await page.evaluate(() => { S.regs.unshift({ id: "9001", tipo: "salida", subtipo: "", local: S.local, empleadoId: "1", empleado: "Gabi", items: { "194": 1500, "195": 1000 }, kilos: {}, pesos: {}, total: 2500, ts: Date.now() }); });
  await page.click("#tabs [data-t='historial']"); await page.waitForTimeout(500);
  const hist = await page.evaluate(() => { const r = S.regs.find(x => x.id === "9001"); return { res: resumenMov(r), tot: totalMov(r), det: detalleMovHTML(r).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") } });
  ok(/Geladot Frutilla 1\.500 g/.test(hist.res) && !/×1500/.test(hist.res), "Historial: resumen «1.500 g» — " + hist.res);
  ok(hist.tot === "2.500 g", "Historial: total «2.500 g» — " + hist.tot);
  ok(/Geladot(&#39;|')s/.test(hist.det) && /2\.500 g/.test(hist.det) && !/unidad/.test(hist.det), "Historial: detalle «Geladot's · 2.500 g» — " + hist.det);
  ok(err.length === 0, "sin errores de consola/pageerror" + (err.length ? ": " + err.join(" | ") : ""));
  console.log("FALLAS " + fallas); await b.close(); process.exit(fallas ? 1 : 0);
})();
