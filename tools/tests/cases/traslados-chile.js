// Chile: un solo inicio de sesión para Parque Arauco, Alto Las Condes y la Planta (depósito) + traslados con recepción y diferencia.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage();
  const err = []; page.on("pageerror", e => err.push("pageerror " + e.message)); page.on("console", m => { if (m.type() === "error" && !/Failed to load|ERR_|fonts|404/.test(m.text())) err.push(m.text()) });
  page.on("dialog", d => d.accept("Faltó en el camión"));
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  const tipear = async pin => { for (const d of pin) await page.click(`[data-tecla="${d}"]`) };
  const texto = async () => (await page.innerText("main")).replace(/\s+/g, " ");
  const irA = async lugar => { await page.click("#lugarBtn"); await page.click(`[data-lugar="${lugar}"]`); await page.waitForTimeout(900) };
  const tab = async t => { await page.click(`#tabs [data-t="${t}"]`); await page.waitForTimeout(500) };
  // Login: entra una vez como franquiciado de Alto Las Condes
  await page.goto("http://localhost:8987/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Alto Las Condes"); await page.click("#authLocalOk");
  await page.waitForSelector("[data-authemp]"); await page.click('[data-authemp="21"]'); await page.waitForSelector("[data-tecla]"); await tipear("1234");
  await page.waitForSelector("header"); await page.waitForTimeout(800);
  ok(await page.$("#lugarBtn") !== null && await page.$("#local") === null, "el franquiciado ve el desplegable de lugares");
  await page.click("#lugarBtn"); const opciones = await page.$$eval("[data-lugar]", e => e.map(x => x.dataset.lugar)); await page.click("#lugarBtn");
  ok(opciones.length === 3 && opciones.includes("Planta") && opciones.includes("Parque Arauco") && opciones.includes("Alto Las Condes"), "el selector ofrece solo sus 3 lugares: " + opciones.join(", "));
  // Planta: depósito
  await irA("Planta");
  ok((await page.$eval("#lugarBtn", e => e.textContent)).includes("Planta"), "cambia a la Planta sin volver a iniciar sesión");
  ok(await page.$('#tabs [data-t="salida"] span') && /Enviar/.test(await page.innerText('#tabs [data-t="salida"]')), "en la Planta la pestaña Salida pasa a «Enviar»");
  await page.evaluate(()=>{ S.tab="equipo" }); await page.evaluate(()=>renderApp()); await page.waitForTimeout(300);
  ok(await page.$eval("#tabs", e => !/Equipo/.test(e.innerText)) && !/Dar de alta/.test(await texto()), "en la Planta no se ve la pantalla de Equipo aunque estuviera abierta");
  await tab("stock"); let t = await texto();
  ok(!/Pedido sugerido/.test(t), "la Planta no muestra Pedido sugerido");
  ok(/tus lugares/i.test(t) && /Parque Arauco/.test(t), "el franquiciado ve el resumen de sus lugares");
  ok(await page.$(".lgLugar .lgRub") !== null, "cada lugar muestra su stock por rubro");
  // Enviar a Alto Las Condes
  await tab("salida"); t = await texto();
  ok(/Enviar a un local/.test(t) && !/Retiros/.test(t), "pantalla «Enviar a un local» (sin Retiros ni consumo)");
  ok(await page.$eval("#trEnviar", e => e.disabled), "el botón enviar está apagado sin destino ni cantidades");
  await page.click('[data-env-dest="Alto Las Condes"]');
  ok(await page.$eval('[data-env-input="5"]', e => e.value) === "", "la cantidad a enviar arranca vacía, no en 0");
  await page.fill('[data-env-input="5"]', "2"); await page.fill('[data-env-input="17"]', "1"); await page.fill('[data-env-input="19"]', "1");
  ok(/4 unidades/.test(await texto()), "el total se actualiza mientras se escribe");
  await page.press('[data-env-input="19"]', "ArrowUp");
  ok(await page.evaluate(() => document.activeElement.dataset.envInput) === "17", "las flechas suben y bajan entre sabores como en Conteo");
  ok(!(await page.$eval("#trEnviar", e => e.disabled)), "con destino y cantidades se puede enviar");
  await page.click("#trEnviar"); await page.waitForTimeout(400); ok(await page.$("#trEnvConfirmar"), "muestra la previsualización antes de enviar"); await page.click("#trEnvConfirmar"); await page.waitForTimeout(1200);
  t = await texto(); ok(/En camino/.test(t) && /Alto Las Condes/.test(t), "el envío queda «en camino» en la Planta");
  // Alto Las Condes ve el pendiente
  await irA("Alto Las Condes"); await tab("ingreso"); t = await texto();
  ok(/Pendiente de recibir/.test(t) && /Desde Planta/.test(t), "el local ve «Pendiente de recibir · desde Planta»");
  ok(await page.$('#tabs [data-t="ingreso"] .n') !== null, "la pestaña Ingreso muestra el globito del envío por recibir");
  // Recibir con diferencia: baja Pistacchio de 2 a 1
  await page.click("[data-tr-recibir]"); await page.waitForTimeout(400);
  await page.fill('[data-rec-input="5"]', "1"); t = await texto();
  ok(/Hay diferencia/.test(t) && /Confirmar con diferencia/.test(t), "al bajar una cantidad aparece la diferencia");
  await page.click("#trConfirmarRecibo"); await page.waitForTimeout(1500);
  t = await texto(); ok(!/Pendiente de recibir/.test(t), "recibido: ya no figura pendiente");
  // El local suma solo lo recibido (1+1+1 = 3) y la planta quedó descontada
  await tab("stock"); t = await texto();
  ok(/Diferencia en tránsito/.test(t) && /Faltan 1/.test(t), "el local ve la «diferencia en tránsito» (falta 1)");
  // Resolver: devolver a la planta
  await page.click('[data-tr-dif][data-res="devolver"]'); await page.waitForTimeout(1300);
  t = await texto(); ok(!/Diferencia en tránsito/.test(t), "la diferencia resuelta desaparece");
  await irA("Planta"); await tab("stock"); t = await texto();
  ok(/Pistacchio/.test(t), "la Planta recupera lo devuelto");
  // Cancelar un envío pendiente
  await tab("salida"); await page.click('[data-env-dest="Parque Arauco"]'); await page.fill('[data-env-input="19"]', "1"); await page.click("#trEnviar"); await page.waitForTimeout(400); ok(await page.$("#trEnvConfirmar"), "muestra la previsualización antes de enviar"); await page.click("#trEnvConfirmar"); await page.waitForTimeout(1200);
  ok(await page.$("[data-tr-cancelar]") !== null, "el envío pendiente se puede cancelar");
  await page.click("[data-tr-cancelar]"); await page.waitForTimeout(1200);
  ok(await page.$("[data-tr-cancelar]") === null, "cancelado: vuelve al stock de la planta");
  // Un responsable de un solo lugar NO ve el selector
  const page2 = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage();
  page2.on("pageerror", e => err.push("pageerror2 " + e.message));
  await page2.goto("http://localhost:8987/"); await page2.waitForSelector("#authLocal");
  await page2.fill("#authLocal", "Alto Las Condes"); await page2.click("#authLocalOk");
  await page2.waitForSelector('[data-authemp="23"]'); await page2.click('[data-authemp="23"]'); await page2.waitForSelector("[data-tecla]");
  for (const d of "1234") await page2.click(`[data-tecla="${d}"]`);
  await page2.waitForSelector("header"); await page2.waitForTimeout(800);
  ok(await page2.$("#local") === null, "quien maneja un solo local no ve selector");
  ok(err.length === 0, "sin errores de consola " + err.join("|"));
  await b.close(); process.exit(fallas ? 1 : 0);
})();
