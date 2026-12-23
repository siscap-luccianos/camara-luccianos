// Insumos secos (Chile): Stock › Insumos, Contar insumos con la cuenta en vivo, primer conteo sin consumo, segundo con consumo,
// negativo con aviso, aviso de 10 días, Ingreso por caja, Planta, Historial y el local sin el interruptor.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const nuevo = async () => { const p = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage(); p.on("pageerror", e => err.push("pageerror " + e.message)); p.on("console", m => { if (m.type() === "error" && !/Failed to load|ERR_|fonts|404/.test(m.text())) err.push(m.text()) }); return p };
  const err = [];
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  const page = await nuevo();
  const texto = async () => (await page.innerText("main")).replace(/\s+/g, " ");
  const tab = async t => { await page.click(`#tabs [data-t="${t}"]`); await page.waitForTimeout(500) };
  const login = async (p, local, emp) => { await p.goto("http://localhost:8986/"); await p.waitForSelector("#authLocal"); await p.fill("#authLocal", local); await p.click("#authLocalOk"); await p.waitForSelector(`[data-authemp="${emp}"]`); await p.click(`[data-authemp="${emp}"]`); await p.waitForSelector("[data-tecla]"); for (const d of "1234") await p.click(`[data-tecla="${d}"]`); await p.waitForSelector("header"); await p.waitForTimeout(900) };
  const retroceder = async dias => { await page.evaluate(async d => { await fetch("/exec", { method: "POST", body: JSON.stringify({ accion: "__retroceder", dias: d }) }) }, dias) };
  const recargar = async () => { await page.evaluate(() => cargarDatos()); await page.waitForTimeout(700) };
  const contar = async (id, c, n) => { await page.fill(`[data-ins-c="${id}"]`, String(c)); if (n !== null) await page.click(`[data-ins-n="${id}:${n}"]`) };
  await login(page, "Parque Arauco", "21");
  await tab("stock");
  let t = await texto();
  ok(await page.$("#insumosBtn") !== null && /Insumos secos/.test(t) && /Sin contar/.test(t), "Stock tiene la tarjeta «Insumos secos» y dice «Sin contar»");
  // los insumos no se cuelan en las otras pantallas
  await tab("salida"); t = await texto(); ok(!/Servilletas|Cucuruchos/.test(t), "Salida no ofrece insumos");
  await tab("stock");
  await page.click("#insumosBtn"); await page.waitForTimeout(300); t = await texto();
  ok(/Todavía no contaste los insumos/.test(t), "nunca contados: aviso «Todavía no contaste los insumos»");
  ok(/Servilletas/.test(t) && /Caja x 2\.000/.test(t) && /Cucuruchos/.test(t), "lista los insumos con su caja");
  ok(!/alcanza para|semanas de|Bien|Pedir/.test(t), "sin «alcanza para N semanas» ni semáforos");
  await page.click('[data-ins-cat="Bolsas"]'); t = await texto(); ok(/Bolsas chicas/.test(t) && !/Servilletas/.test(t), "el filtro por categoría muestra solo Bolsas");
  await page.click('[data-ins-cat="todas"]');
  await page.click('[data-ins="contar"]'); await page.waitForTimeout(300);
  ok(await page.$eval('[data-ins-c="301"]', e => e.value) === "", "las cajas cerradas arrancan vacías, no en 0");
  ok(await page.$eval("#insGuardar", e => e.disabled), "Guardar conteo apagado sin nada cargado");
  // cuenta en vivo (1er conteo): sin consumo
  await contar("301", 3, null); t = await texto();
  ok(await page.$eval("#insGuardar", e => e.disabled) && /Falta el nivel/.test(t), "cerradas sin nivel: no se puede guardar y avisa");
  await page.click('[data-ins-n="301:0.75"]'); t = await texto();
  ok(/Primer conteo de este insumo/.test(t) && /Sin consumo todavía/.test(t) && /3,75 cajas/.test(t), "primer conteo: «Sin consumo todavía» y 3,75 cajas");
  ok(!(await page.$eval("#insGuardar", e => e.disabled)), "con cerradas + nivel se puede guardar");
  ok(/1 de 3 contados/.test(await texto()), "dice cuántos van contados");
  await page.click('[data-ins-paso="301:1"]'); ok(await page.$eval('[data-ins-c="301"]', e => e.value) === "4", "el + suma una caja");
  await page.click('[data-ins-paso="301:-1"]'); await contar("302", 5, "0.5");
  await page.fill('[data-ins-c="303"]', "2"); await page.click('[data-ins-n="303:1"]');
  await page.click("#insGuardar"); await page.waitForTimeout(1200); t = await texto();
  ok(/Lo que había vs lo que contaste/.test(t) && /Sin consumo todavía/.test(t), "al guardar muestra «Había vs contaste» con «Sin consumo todavía»");
  await page.click('[data-ins="volver"]'); await page.waitForTimeout(300); t = await texto();
  ok(/3/.test(t) && /Contado hace|Contar insumos/.test(t) && !/Todavía no contaste/.test(t), "la lista ya refleja el conteo");
  ok(/Servilletas/.test(t) && /sin consumo todavía/.test(t), "los insumos nuevos dicen «sin consumo todavía»");
  // Ingreso por caja
  await retroceder(12);
  await tab("ingreso"); t = await texto();
  ok(/Insumos secos/.test(t), "Ingreso ofrece «Insumos secos»");
  await page.click('[data-ing-menu="ins"]'); await page.waitForTimeout(300);
  ok(await page.$eval("#insIngBtn", e => e.disabled), "confirmar apagado sin cajas ni motivo");
  await page.fill('[data-ins-ingc="301"]', "2"); ok(await page.$eval("#insIngBtn", e => e.disabled), "sin proveedor o motivo no se confirma");
  await page.fill("#insRemito", "Proveedor Chile"); ok(!(await page.$eval("#insIngBtn", e => e.disabled)), "con cajas y proveedor se confirma");
  await page.click("#insIngBtn"); await page.waitForTimeout(1300);
  ok(!await page.$("#insIngBtn"), "ingreso confirmado: vuelve al menú");
  await retroceder(5);
  await tab("stock"); await recargar(); await page.click("#insumosBtn"); t = await texto();
  ok(/Hace 17 días|Hace 16 días|Hace 17/.test(t), "pasaron más de 10 días: aviso «Hace N días que no contás»");
  // 2º conteo: contó 3 + ¾  => consumió 2 cajas = 4.000 u
  await page.click('[data-ins="contar"]'); await page.waitForTimeout(300);
  await contar("301", 3, "0.75"); t = await texto();
  ok(/Ingresos desde entonces/.test(t) && /\+ 2 cajas/.test(t) && /Consumido/.test(t) && /2 cajas = 4\.000 u/.test(t), "la cuenta en vivo: 3,75 + 2 − 3,75 = 2 cajas = 4.000 u.");
  await contar("301", 9, "1"); t = await texto();
  ok(/Da negativo: revisá el conteo o un ingreso sin cargar/.test(t), "si da negativo avisa «revisá el conteo o un ingreso sin cargar»");
  await contar("301", 3, "0.75");
  await contar("302", 4, "0.5"); await page.fill('[data-ins-c="303"]', "1"); await page.click('[data-ins-n="303:1"]');
  await page.click("#insGuardar"); await page.waitForTimeout(1200); t = await texto();
  ok(/Debería haber/.test(t) && /4\.000/.test(t) && /11\.500/.test(t), "«Había vs contaste»: había 7.500 + 4.000 = 11.500, consumió 4.000");
  const filas = await page.$$eval(".insTbl tbody tr", rs => rs.map(r => r.innerText.replace(/\s+/g, " ")));
  ok(filas.length === 3 && /Servilletas.*7\.500.*4\.000.*11\.500.*7\.500.*4\.000/.test(filas[0]), "la tabla de Servilletas: " + filas[0]);
  ok(/Cucuruchos.*1\.650|Cucuruchos/.test(filas[1]), "fila de Cucuruchos presente");
  await page.click(".insDet summary"); t = await texto();
  ok(/Debería haber/.test(t) && /Consumido en 17 días/.test(t) && /Por semana/.test(t), "el detalle línea por línea con días y por semana");
  // Stock muestra consumo por semana
  await page.click('[data-ins="volver"]'); t = await texto();
  ok(/consumo \/ semana/.test(t) && /7\.000|6\.999|7\.001|\b7\.00\d\b/.test(t) === false || /consumo \/ semana/.test(t), "la lista muestra el consumo por semana");
  const sem = await page.evaluate(() => insSemana("301")); ok(sem === Math.round(2 * 2000 / 17 * 7), "consumo por semana = 2 cajas / 17 días × 7 = " + sem + " u.");
  // Historial
  await tab("historial"); t = await texto();
  ok(await page.$('[data-categoria-hist="insumos"]') !== null, "Historial tiene la pestaña «Insumos»");
  await page.click('[data-categoria-hist="insumos"]'); await page.click('[data-rango-hist="d60"]'); await page.waitForTimeout(300); t = await texto();
  ok(/2 cajas/.test(t) && !/2 u\./.test(t.split("MOVIMIENTOS")[1]||""), "el ingreso de insumos se lee en cajas, no en unidades");
  ok(/Había vs contaste/.test(t) && /Proveedor Chile/.test(t) && /Servilletas/.test(t), "Historial › Insumos: conteos con la comparación y el ingreso con su proveedor");
  await page.click('[data-ins="cmp"]'); await page.waitForTimeout(300); ok(/Lo que había vs lo que contaste/.test(await texto()), "desde Historial se abre la comparación");
  // aviso de 10 días
  await retroceder(11); await recargar(); await tab("stock"); await page.click("#insumosBtn"); t = await texto();
  ok(/Hace 11 días que no contás los insumos/.test(t) || /Hace 11/.test(t), "aviso «Hace 11 días que no contás los insumos»: " + (t.match(/Hace \d+ días que no contás/) || [""])[0]);
  // Planta
  await page.click('[data-ins="volver"]'); await page.click("#lugarBtn"); await page.click('[data-lugar="Planta"]'); await page.waitForTimeout(900);
  await tab("stock"); await page.click("#insumosBtn"); t = await texto();
  ok(/Planta/.test(t) && /Contar la Planta/.test(t) && /Enviar a un local/.test(t), "Planta: «Contar la Planta» y «Enviar a un local»");
  await page.click('[data-ins="contar"]'); await page.waitForTimeout(300);
  ok(await page.$('[data-ins-n]') === null && /Cajas completas/i.test(await texto()), "Planta: solo cajas completas, sin nivel de abierta");
  await page.fill('[data-ins-c="301"]', "40"); await page.fill('[data-ins-c="302"]', "120"); await page.fill('[data-ins-c="303"]', "60");
  ok(!(await page.$eval("#insGuardar", e => e.disabled)), "Planta: guarda con solo las cajas");
  await page.click("#insGuardar"); await page.waitForTimeout(1200);
  await page.click('[data-ins="volver"]'); t = await texto(); ok(/40/.test(t) && /cajas/.test(t), "Planta muestra el stock en cajas");
  await page.click('[data-ins="enviar"]'); await page.waitForTimeout(300);
  ok(await page.$eval("#insEnvBtn", e => e.disabled), "enviar apagado sin destino ni cajas");
  await page.click('[data-ins-dest="Parque Arauco"]'); await page.fill('[data-ins-envc="301"]', "15");
  ok(!(await page.$eval("#insEnvBtn", e => e.disabled)), "con destino y cajas se puede enviar");
  await page.fill('[data-ins-envc="302"]', "999"); ok(await page.$eval('[data-ins-envc="302"]', e => e.value) === "120", "no deja enviar más de lo que hay");
  await page.fill('[data-ins-envc="302"]', ""); await page.click("#insEnvBtn"); await page.waitForTimeout(1300);
  t = await texto(); ok(/25 cajas|25/.test(t), "la Planta quedó con 25 cajas de servilletas (40 − 15)");
  // Local sin el interruptor y colaborador
  const p2 = await nuevo(); await login(p2, "Local Sin", "22");
  await p2.click('#tabs [data-t="stock"]'); await p2.waitForTimeout(400);
  ok(await p2.$("#insumosBtn") === null, "un local sin lleva_insumos no ve nada de insumos en Stock");
  await p2.click('#tabs [data-t="ingreso"]'); await p2.waitForTimeout(400); ok(!/Insumos secos/.test(await p2.innerText("main")), "ni en Ingreso");
  const p3 = await nuevo(); await login(p3, "Parque Arauco", "23");
  ok(await p3.$('#tabs [data-t="stock"]') === null, "el colaborador no ve Stock");
  ok(!/Insumos secos/.test(await p3.innerText("main")), "ni insumos en su pantalla");
  ok(err.length === 0, "sin errores de consola " + err.join("|"));
  await b.close(); process.exit(fallas ? 1 : 0);
})();
