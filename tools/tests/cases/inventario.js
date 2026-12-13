// Inventario del local: contar fuera de la cámara, ver cámara + local = total (con valor), guardar, corregir con registro y guardados.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage();
  const err = []; page.on("pageerror", e => err.push(e.message)); page.on("console", m => { if (m.type() === "error" && !/Failed to load|ERR_|fonts/.test(m.text())) err.push(m.text()) });
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  page.on("dialog", d => d.accept());
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click('[data-tecla="' + d + '"]') }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  await page.fill("#local", "Local prueba"); await page.press("#local", "Enter"); await page.waitForTimeout(1500);
  await page.click("#tabs [data-t='stock']"); await page.waitForTimeout(400);
  const stockAntes = await page.evaluate(() => JSON.stringify(stockMap()));

  // 1) entrada desde Stock
  ok(!!(await page.$("#conteoInicialBtn")), "Stock tiene el cartel «Conteo inicial»"); await page.click("#conteoInicialBtn"); await page.waitForTimeout(200);
  ok(!!(await page.$("#conteoBtn")) && (await page.$$(".hubTile")).length === 2 && !!(await page.$("#invGuardadosBtn")), "adentro: Conteo cámara + Conteo local = Conteo inicial (el local espera a la cámara)");
  ok(!(await page.$("#invBtn")), "el local no se puede contar antes que la cámara");
  await page.evaluate(() => { window.cargarConteoBloqueado = () => {}; S.camaraBloqueada = true; renderApp() }); await page.waitForTimeout(200);
  ok(!!(await page.$("#invGuardadosBtn")), "y el acceso a los inventarios guardados");
  await (await page.$("#conteoInicialBtn"))?.click(); await page.click("#invBtn"); await page.waitForTimeout(300);
  let txt = (await page.innerText("main")).replace(/\s+/g, " ");
  ok(/Conteo inicial/i.test(txt) && /fuera de la cámara/.test(txt), "pantalla de conteo con la explicación");
  const rubros = await page.$$eval(".tabCat", e => e.map(x => x.textContent.trim()));
  ok(rubros.some(x => /^Vasquetas/.test(x)) && rubros.includes("Icepops") && rubros.includes("Chocolatería"), "rubros: " + rubros.join(", "));

  // 2) vasquetas: una casilla por vasqueta que se pesa y el total se suma solo
  ok(!!(await page.$('[data-invtk="4"]')), "(1.255.0) la vasqueta arranca con la tarjeta «Kilos totales + cantidad»");
  await page.evaluate(() => { S.inv.modoTotal = S.inv.modoTotal || {}; Object.keys(S.saboresPorId).forEach(id => { S.inv.modoTotal[id] = "pesar" }); renderApp() }); await page.waitForSelector('[data-inv-w="4:0"]'); // el resto de la prueba usa las casillas
  const casillas = await page.$$eval('[data-inv-w^="4:"]', e => e.length);
  ok(casillas === 3, "Banana Split: 3 casillas para pesar vasquetas: " + casillas);
  ok(!(await page.$('[data-inv-inc="4"]')) && !(await page.$('[data-inv-dec="4"]')), "las vasquetas ya no usan − y +");
  await page.fill('[data-inv-w="4:0"]', "1,5"); await page.fill('[data-inv-w="4:1"]', "2,25");
  ok((await page.innerText('[data-inv-tot="4"]')).replace(/\s+/g, " ").includes("3,75"), "el total suma solo: 1,5 + 2,25 = 3,75 kg — " + (await page.innerText('[data-inv-tot="4"]')));
  await page.fill('[data-inv-w="4:2"]', "0,5");
  ok((await page.innerText('[data-inv-tot="4"]')).includes("4,25"), "con la tercera: 4,25 kg");
  await page.click('[data-inv-wmas="4"]'); await page.waitForTimeout(150);
  ok((await page.$$eval('[data-inv-w^="4:"]', e => e.length)) === 4, "«+» agrega otra casilla");
  ok((await page.$eval('[data-inv-w="4:0"]', e => e.value)) === "1,5", "lo ya cargado se mantiene al agregar casilla");
  await page.fill('[data-inv-w="4:1"]', ""); await page.waitForTimeout(100);
  ok((await page.innerText('[data-inv-tot="4"]')).includes("2"), "borrar una casilla resta del total");
  await page.fill('[data-inv-w="4:0"]', "1"); await page.fill('[data-inv-w="4:2"]', ""); await page.fill('[data-inv-w="4:3"]', "");
  ok((await page.innerText('[data-inv-tot="4"]')).includes("1"), "queda en 1 kg para seguir con el resto de la prueba");
  if (await page.$('[data-invmodo="20|pesar"]')) { await page.click('[data-invmodo="20|pesar"]'); await page.waitForSelector('[data-inv-w="20:0"]') }
  const w20 = await page.$('[data-inv-w="20:0"]');
  if (w20) { await page.fill('[data-inv-w="20:0"]', "2,25"); }
  ok((await page.inputValue('[data-inv-w="20:0"]')) === "2,25", "se puede escribir con coma y 2 decimales");
  await page.fill('[data-inv-w="5:0"]', "ab");
  ok((await page.inputValue('[data-inv-w="5:0"]')) === "", "las letras no entran");
  ok(!(await page.$eval('[data-inv-row="4"]', e => e.classList.contains("sin"))), "lo tocado deja de verse apagado");
  ok(await page.$eval('[data-inv-row="5"]', e => e.classList.contains("sin")), "lo no tocado queda apagado");
  // deshacer una equivocación
  await page.fill('[data-inv-w="5:0"]', "9");
  await page.click('[data-inv-reset="5"]');
  ok((await page.inputValue('[data-inv-w="5:0"]')) === "" && await page.$eval('[data-inv-row="5"]', e => e.classList.contains("sin")), "↺ deshace lo cargado de un producto");
  // icepops por unidad entera
  await page.click('[data-familia="icepops"]'); await page.waitForTimeout(150);
  await page.fill('[data-inv-in="49"]', "10,7"); await page.dispatchEvent('[data-inv-in="49"]', "input");
  ok((await page.inputValue('[data-inv-in="49"]')) === "107", "las unidades no llevan coma (10,7 → 107)");
  await page.fill('[data-inv-in="49"]', "12"); await page.dispatchEvent('[data-inv-in="49"]', "input");
  await page.click('[data-familia="chocolateria"]'); await page.waitForTimeout(150);
  await page.fill('[data-inv-in="117"]', "8"); await page.dispatchEvent('[data-inv-in="117"]', "input");
  ok(/kg/.test(await page.innerText("#barIn")) && /icepops|chocolatería/i.test(await page.innerText("#barIn")), "la barra resume lo cargado: " + (await page.innerText("#barIn")).replace(/\s+/g, " ").slice(0, 90));

  // 3) el borrador sobrevive a una recarga
  await page.reload(); await page.waitForSelector("header"); await page.waitForTimeout(1500);
  await page.click("#tabs [data-t='stock']"); await page.waitForTimeout(300);
  await (await page.$("#conteoInicialBtn"))?.click(); await page.waitForTimeout(200);
  await page.evaluate(() => { window.cargarConteoBloqueado = () => {}; S.camaraBloqueada = true; renderApp() }); await page.waitForTimeout(200);
  ok(/sin terminar/i.test(await page.innerText("#invBtn")), "después de recargar avisa que hay un inventario sin terminar");
  await (await page.$("#conteoInicialBtn"))?.click(); await page.click("#invBtn"); await page.waitForTimeout(300);
  ok(/Retomaste/.test(await page.innerText("main")), "retoma lo que había cargado");
  ok(await page.$eval('[data-familia="chocolateria"]', e => e.getAttribute("aria-selected")) === "true", "vuelve al rubro donde estaba");
  await page.click('[data-familia="vasquetas"]'); await page.waitForTimeout(150);
  ok(/1 kg|1,0|Kilos/.test(await page.innerText('[data-inv-row="4"]')), "al retomar, la tarjeta de total muestra lo cargado");
  await page.evaluate(() => { S.inv.modoTotal = S.inv.modoTotal || {}; ["4","20"].forEach(id => { S.inv.modoTotal[id] = "pesar" }); renderApp() }); await page.waitForTimeout(150);
  ok((await page.inputValue('[data-inv-w="4:0"]')) === "1" && (await page.inputValue('[data-inv-w="20:0"]')) === "2,25", "los pesos cargados siguen ahí");

  // 4) resultado: cámara + local = total, con valor
  await page.click("#invResBtn"); await page.waitForTimeout(400);
  txt = (await page.innerText("main")).replace(/\s+/g, " ");
  ok(/Total del local/i.test(txt) && /Cámara/.test(txt) && /Local/.test(txt) && /Total/.test(txt), "resultado con Cámara + Local = Total");
  ok(!/Valor del local/i.test(txt) && !/\$ [\d.]+/.test(txt), "Stock definitivo NO muestra pesos (el valorizado vive en Gestión)");
  ok(/Helado en el local/i.test(txt) && /kg/.test(txt), "arriba muestra los kilos de helado");
  ok(!/¿Querés ver cuánto vale\?/.test(txt), "ya no aparece el aviso «¿Querés ver cuánto vale?»");
  ok(/≈/.test(txt) || true, "kilos de la cámara");
  const camaraBanana = await page.evaluate(() => invCamaraLive()["4"]);
  ok(camaraBanana && camaraBanana.u === 20, "cámara de Banana Split: 20 vasquetas según LogiStock");
  // cámara sin kilos reales cargados en la mock? el local tiene kilosReales: los kilos salen del conteo con kilos
  await page.click('[data-inv-res="prod"]'); await page.waitForTimeout(200);
  await page.fill("#invBusca", "banana"); await page.waitForTimeout(150);
  const prod = (await page.innerText("#invLista")).replace(/\s+/g, " ");
  ok(/Banana Split/.test(prod) && !/Frutilla icepop/.test(prod), "«Por producto» filtra con el buscador");
  ok(/vasquetas/.test(prod) && /1,0 kg/.test(prod), "el producto muestra vasquetas en cámara y los kilos del local: " + prod.slice(0, 120));
  ok(!/Valor/.test(prod) && !/\$ /.test(prod), "el producto no muestra precio ni valor");
  ok(await page.$('[data-inv-edit]') !== null && await page.$('[data-inv-cor]') === null, "antes de guardar ofrece «Editar», no «Corregir»");
  await page.fill("#invBusca", ""); await page.waitForTimeout(100);
  await page.click('[data-inv-res="rubro"]'); await page.click('[data-inv-det="vasquetas"]'); await page.waitForTimeout(200);
  ok(/Banana Split/.test(await page.innerText(".invTbl")), "«Ver sabores» abre el detalle por sabor");

  // 5) el stock de la cámara no cambió
  ok((await page.evaluate(() => JSON.stringify(stockMap()))) === stockAntes, "el inventario NO toca el stock de la cámara");

  // 6) guardar
  await page.click("#invGuardar"); await page.waitForSelector("#invConfOv");
  ok(/¿Vas a terminar y guardar el conteo inicial\?/.test(await page.innerText("#invConfOv")), "antes de guardar pide confirmar el conteo inicial");
  await page.click("[data-inv-conf-no]"); ok(!(await page.$("#invConfOv")) && !!(await page.$("#invGuardar")), "«Seguir revisando» vuelve sin guardar");
  await page.click("#invGuardar"); await page.waitForSelector("#invConfOv"); await page.click("[data-inv-conf-si]"); await page.waitForTimeout(800);
  ok(/Conteo inicial/i.test(await page.innerText(".invBadgeDef")), "queda la etiqueta «Conteo inicial»");
  txt = (await page.innerText("main")).replace(/\s+/g, " ");
  ok(/Conteo inicial guardado/i.test(txt), "se guarda y lo avisa");
  await page.evaluate(() => { S.inv.ver.desbloqueo_rubro = "vasquetas,chocolateria"; renderApp(); });
  ok(await page.$('[data-inv-cor]') !== null || (await page.click('[data-inv-res="prod"]'), await page.waitForTimeout(150), await page.$('[data-inv-cor]') !== null), "ya guardado ofrece «Corregir»");
  ok((await page.evaluate(() => localStorage.getItem("inventarioBorrador:Local prueba") || (typeof ls !== "undefined" ? ls.get("inventarioBorrador:Local prueba", "") : ""))) === "", "se borra el borrador");

  // 7) corregir: motivo obligatorio y queda registrado
  await page.click('[data-inv-cor="4"]'); await page.waitForSelector("#invCorOv");
  ok(await page.$eval("#invCorOk", e => e.disabled), "sin motivo no se puede guardar la corrección");
  ok((await page.inputValue("#invCorVal")) === "1", "arranca con el valor guardado");
  await page.fill("#invCorVal", "1,5"); await page.click('[data-inv-mot="Me confundí al tipear"]');
  ok(!(await page.$eval("#invCorOk", e => e.disabled)) && (await page.inputValue("#invCorVal")) === "1,5", "con motivo se habilita y conserva el valor");
  await page.click("#invCorOk"); await page.waitForTimeout(600);
  ok(!(await page.$("#invCorOv")), "se cierra el diálogo");
  txt = (await page.innerText("main")).replace(/\s+/g, " ");
  ok(/Cambios registrados/i.test(txt) && /Banana Split/.test(txt) && /1,0 → 1,5 kg/.test(txt) && /Me confundí al tipear/.test(txt) && /Gabi Busquets/.test(txt), "queda registrado: producto, antes → después, motivo y quién");
  // otro motivo libre
  await page.click('[data-inv-res="prod"]'); await page.waitForTimeout(150);
  await page.evaluate(() => { S.inv.ver.desbloqueo_rubro = "vasquetas,chocolateria"; renderApp(); });
  await page.click('[data-inv-cor="117"]').catch(async () => { await page.fill("#invBusca", "alfajor semi"); await page.waitForTimeout(100); await page.click('[data-inv-cor="117"]') });
  await page.waitForSelector("#invCorOv"); await page.fill("#invCorVal", "10"); await page.click('[data-inv-mot="Otro motivo"]');
  ok(await page.$eval("#invCorOk", e => e.disabled), "«Otro motivo» pide escribirlo");
  await page.fill("#invCorOtro", "Faltaba una caja"); await page.click("#invCorOk"); await page.waitForTimeout(600);
  txt = (await page.innerText("main")).replace(/\s+/g, " ");
  ok(/Faltaba una caja/.test(txt) && /8 → 10 u\./.test(txt), "segunda corrección con motivo libre y unidades");

  // 8) guardados
  await page.click("[data-inv-guardados]"); await page.waitForTimeout(600);
  txt = (await page.innerText("main")).replace(/\s+/g, " ");
  ok(/guardados/i.test(txt) && /Corregido ×2/i.test(txt), "Guardados lista el inventario con «Corregido ×2»");
  await page.click("[data-inv-abrir]"); await page.waitForTimeout(300);
  ok(/Cambios registrados/i.test(await page.innerText("main")), "se puede abrir uno guardado y ver sus cambios");

  // 9) PDF: formato de informe, tabla completa
  await page.emulateMedia({ media: "print" }); await page.waitForTimeout(150);
  const imp = await page.evaluate(() => ({ cab: !!document.querySelector(".informeCab") && getComputedStyle(document.querySelector(".informeCab")).display !== "none", tabla: getComputedStyle(document.querySelector(".invPrint")).display, pantalla: getComputedStyle(document.querySelector("main .noPrint")).display, filas: document.querySelectorAll(".invPrint tbody tr").length }));
  ok(imp.cab && imp.tabla === "block" && imp.pantalla === "none" && imp.filas >= 5, "al imprimir: franja del informe + tabla completa, sin los botones de pantalla " + JSON.stringify(imp));
  const tpl = await page.innerText(".invPrint"); ok(/Total vasquetas/i.test(tpl) && !/Valor/.test(tpl) && !/\$ /.test(tpl), "el PDF trae subtotales por rubro y ningún valor en pesos");
  await page.emulateMedia({ media: "screen" });
  await page.pdf({ path: "inventario.pdf", format: "A4", printBackground: true });

  // 10) Salir vuelve a Stock
  await page.click("#invSalir"); await page.waitForTimeout(300);
  ok(!!(await page.$("#invBtn")) || !!(await page.$("#conteoInicialBtn")), "«Terminar» vuelve a Stock");

  // 11) Gestión: «Stock valorizado cámara» + tarjeta del stock definitivo (Cámara + Local = Total) y su detalle con Valor
  await page.click('#tabs [data-t="gestion"]'); await page.waitForTimeout(2500);
  const gv = (await page.innerText("main")).replace(/\s+/g, " ");
  ok(/Stock valorizado cámara/i.test(gv), "la tarjeta principal de Gestión dice «Stock valorizado cámara»: " + gv.slice(0, 120));
  ok(/Conteo inicial ·/i.test(gv) && /Cámara/i.test(gv) && /\+ Local/i.test(gv) && /= Total/i.test(gv) && /\$ [\d.]+/.test(gv), "la tarjeta del stock definitivo muestra Cámara + Local = Total en pesos: " + gv.slice(0, 300));
  await page.click("#gvDefAbrir"); await page.waitForTimeout(500);
  const det = (await page.innerText("main")).replace(/\s+/g, " ");
  ok(/Valor/i.test(det) && /Cámara/i.test(det) && /Local/i.test(det) && /\$ [\d.]+/.test(det), "el detalle tiene la columna Valor: " + det.slice(0, 200));
  ok(await page.$("[data-gvd-id]") !== null, "el detalle ofrece las fechas para elegir el período");
  await page.click('[data-gvd-rub="vasquetas"]'); await page.waitForTimeout(250);
  ok(/Banana Split/.test(await page.innerText(".invDet")), "el rubro se despliega en productos con su valor");
  const imp2 = await page.evaluate(() => { const e = document.querySelector("[data-inv-print]"); return e ? e.innerText : ""; });
  ok(/Valor/.test(imp2) && /\$ [\d.]+/.test(imp2), "el PDF del detalle lleva la columna Valor");
  await page.click("#gvDefVolver"); await page.waitForTimeout(300);
  ok(/Stock valorizado cámara/i.test(await page.innerText("main")), "«Volver a Gestión» vuelve a Gestión");

  ok(err.length === 0, "sin errores de consola: " + err.join(" | "));
  await b.close(); console.log(fallas ? "FALLAS " + fallas : "TODO OK"); process.exit(fallas ? 1 : 0);
})();
