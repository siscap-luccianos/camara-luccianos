// Reabrir el conteo inicial: el hub abre Cámara y Local aunque ya haya un inicial, con lo ya guardado cargado y lo que faltó en 0.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage();
  const err = []; page.on("pageerror", e => err.push(e.message));
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  page.on("dialog", d => d.accept());
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click('[data-tecla="' + d + '"]') }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  await page.fill("#local", "Local prueba"); await page.press("#local", "Enter"); await page.waitForTimeout(1500);
  await page.click("#tabs [data-t='stock']"); await page.waitForTimeout(300);
  // Estado: ya hay un conteo inicial guardado y supervisión lo reabrió
  const r = await page.evaluate(() => {
    const ids = Object.keys(stockMap()); const idV = ids.find(i => S.saboresPorId[i] && S.saboresPorId[i].tipo === "v");
    S.cobertura = { tipo: "inicial", ts: Date.now() - 3600000 };
    S.inicialMes = { ts: Date.now() - 3600000, tipo: "inicial", cam: 10, loc: 5, tot: 15, emp: "X", camTs: 0, items: { [idV]: 7 } };
    S.conteoBloqueado = true; S.camaraBloqueada = true; S.inicialCargado = true;
    S.pedidoConteo = null; const cerrado = conteoReabierto();
    S.pedidoConteo = { id: 9, tipo: "inicial", reabre: true, rubro: "" };
    return { cerrado, reab: conteoReabierto(), idV };
  });
  ok(r.cerrado === false && r.reab === true, "conteoReabierto() solo con solicitud inicial que reabre");
  await page.evaluate(() => { S.hubInicial = true; S.inv = null; renderApp() }); await page.waitForTimeout(300);
  const tiles = await page.$$eval(".hubTile", e => e.map(x => ({ off: x.classList.contains("stkOff"), t: x.textContent.replace(/\s+/g, " ") })));
  ok(tiles.length >= 2 && tiles.every(x => !x.off), "Cámara y Local quedan abiertos aunque ya haya un inicial: " + tiles.map(x => (x.off ? "OFF " : "ON ") + x.t.slice(0, 40)).join(" | "));
  // Cámara: arranca con lo guardado (stock), el resto en 0
  const c = await page.evaluate(() => { iniciarConteo(false, "todo"); const st = stockMap(); const con = Object.keys(st).filter(i => st[i] > 0); return { n: con.length, iguales: con.every(i => S.conteo[i] === st[i] && S.conteoTocado[i]), ceros: Object.keys(st).filter(i => !(st[i] > 0)).every(i => S.conteo[i] === 0) } });
  ok(c.n > 0 && c.iguales, "la cámara arranca con lo ya guardado y lo marca como contado (" + c.n + " sabores)");
  ok(c.ceros, "lo que no tenía stock aparece en 0");
  // Local: arranca con lo ya guardado
  const l = await page.evaluate(idV => { invIniciar(); return { v: S.inv.items[idV], t: !!S.inv.tocado[idV] } }, r.idV);
  ok(l.v === 7 && l.t, "el local arranca con lo ya guardado (vasqueta con 7 kg)");
  // Sin reabrir: no precarga
  const n = await page.evaluate(idV => { S.pedidoConteo = null; iniciarConteo(false, "todo"); const st = stockMap(); return Object.keys(st).every(i => S.conteo[i] === 0) }, r.idV);
  ok(n, "sin reapertura el conteo sigue arrancando de cero");
  ok(!err.length, "sin errores de consola " + err.join("|"));
  await b.close(); console.log("FALLAS " + fallas); process.exit(fallas ? 1 : 0);
})();
