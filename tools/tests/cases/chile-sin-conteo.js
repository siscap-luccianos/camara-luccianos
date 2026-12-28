// Chile carga todo desde Ingreso: Stock sin «Conteo inicial» ni «Último conteo» y ayuda sin los temas de conteo. Otro país sigue igual.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(), page = await (await b.newContext({ viewport: { width: 900, height: 900 } })).newPage();
  const err = []; page.on("pageerror", e => err.push("pageerror " + e.message));
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  await page.goto("http://localhost:8987/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Alto Las Condes"); await page.click("#authLocalOk");
  await page.waitForSelector("[data-authemp]"); await page.click('[data-authemp="21"]'); await page.waitForSelector("[data-tecla]");
  for (const d of "1234") await page.click(`[data-tecla="${d}"]`);
  await page.waitForSelector("header"); await page.waitForTimeout(900);
  const mirar = async prep => {
    await page.evaluate(f => { S.pedidoConteo = null; S.paisLocal = "Chile"; S.tab = "stock"; S.hubInicial = false; S.conteo = null; S.ajustesPedido = undefined; eval(f); renderApp() }, prep);
    return page.evaluate(() => ({ tarjeta: !!document.querySelector("#conteoInicialBtn"), ancho: !!document.querySelector(".stkAcc2.solo #verPedidoBtn"), linea: /Último conteo|Sin conteo todavía/.test(document.querySelector("main").innerText), temas: ayudaTemas().map(t => t.id) }));
  };
  const deConteo = r => ["inventario", "parcial", "conteo"].filter(t => r.temas.includes(t)).length;
  let r = await mirar("");
  ok(!r.tarjeta && !r.linea, "Chile: sin tarjeta Conteo inicial ni línea de último conteo");
  ok(r.ancho, "Chile: Pedido sugerido ocupa todo el ancho");
  ok(deConteo(r) === 0 && r.temas.includes("pedido") && r.temas.includes("remito"), "Chile: la ayuda no tiene los temas de conteo y conserva los demás");
  r = await mirar('S.paisLocal="Argentina"');
  ok(r.tarjeta && r.linea && !r.ancho && deConteo(r) === 3, "Argentina: tarjeta, línea y ayuda siguen igual");
  r = await mirar('S.pedidoConteo={id:1,tipo:"final",rubro:""}');
  ok(r.tarjeta && deConteo(r) === 3, "Chile: si supervisión solicita un conteo, la tarjeta vuelve a aparecer");
  r = await mirar('S.paisLocal="Marruecos"; S.ajustesPedido=true; S.sabores.length||0');
  ok(!r.tarjeta && !r.linea && deConteo(r) === 0 && r.temas.includes("ajuste") && await page.evaluate(() => /Solicitar ajuste/.test(document.querySelector("main").innerText)), "otro país con la opción prendida: sin conteo inicial y con «Solicitar ajuste»");
  r = await mirar('S.paisLocal="Marruecos"; S.ajustesPedido=false');
  ok(r.tarjeta && deConteo(r) === 3 && r.temas.includes("ajuste"), "con la opción apagada: conteo inicial como siempre (y, desde 1.158.0, también «Solicitar ajuste de cámara»)");
  await page.evaluate(() => { S.ajustesPedido = undefined });
  await page.reload(); await page.waitForSelector("header"); await page.waitForTimeout(900);
  await page.evaluate(() => { S.tab = "stock"; renderApp() });
  ok(!(await page.$("#conteoInicialBtn")), "tras recargar la página sigue sin la tarjeta");
  ok(!err.length, "sin errores de página " + err.join(" | "));
  await b.close(); console.log("FALLAS " + fallas); process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
