// Hub del Conteo inicial: con la cámara ya contada (sin inicial todavía) la cámara queda con candado y el Conteo local sigue disponible.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const err = []; page.on("pageerror", e => err.push(e.message)); page.on("console", m => { if (m.type() === "error" && !/Failed to load|ERR_|fonts/.test(m.text())) err.push(m.text()) });
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click("[data-tecla='" + d + "']"); }
  await page.waitForSelector("header"); await page.waitForTimeout(400);
  await page.fill("#local", "Local prueba"); await page.press("#local", "Enter"); await page.waitForTimeout(1500);
  const h = await page.evaluate(() => { S.camaraBloqueada = true; S.conteoBloqueado = false; S.cobertura = null; return conteoInicialHubHTML() });
  ok((h.match(/stkOff/g) || []).length === 1 && /cámara<\/b>/i.test(h) && /Hecho · 🔒/.test(h), "la cámara ya contada queda apagada (🔒)");
  ok(/id="invBtn"/.test(h), "el Conteo local sigue disponible");
  const h2 = await page.evaluate(() => { S.camaraBloqueada = false; S.conteoBloqueado = false; return conteoInicialHubHTML() });
  ok(/id="conteoBtn"/.test(h2) && !/id="invBtn"/.test(h2) && /Primero contá la cámara/.test(h2), "sin candado ni cámara hecha: la cámara va primero y el local espera");
  const h3 = await page.evaluate(() => { S.camaraBloqueada = false; S.conteoBloqueado = false; S.inicialMes = null; S.camaraContada = true; const r = conteoInicialHubHTML(); S.camaraContada = false; return r });
  ok(/id="invBtn"/.test(h3), "con la cámara hecha, el local se habilita");
  const h4 = await page.evaluate(() => { const r0 = S.empleado.rol, l0 = S.local; S.local = "Recoleta CABA"; S.empleado.rol = "encargado"; S.pedidoConteo = null; S.camaraBloqueada = false; S.conteoBloqueado = false; S.inicialMes = null; S.camaraContada = false; const sin = conteoInicialHubHTML(); S.pedidoConteo = { id: 1, tipo: "inicial" }; const con = conteoInicialHubHTML(); S.pedidoConteo = null; S.empleado.rol = r0; S.local = l0; return { sin, con } });
  ok(/Lo pide supervisión/.test(h4.sin) && !/id="conteoBtn"/.test(h4.sin), "responsable sin solicitud: no puede arrancar el conteo inicial (Lo pide supervisión)");
  ok(/id="conteoBtn"/.test(h4.con) && !/Lo pide supervisión/.test(h4.con), "con la solicitud de conteo inicial sí puede contar");
  const h5 = await page.evaluate(() => { const r0 = S.empleado.rol, l0 = S.local; S.local = "Recoleta CABA"; S.empleado.rol = "admin"; S.pedidoConteo = null; S.camaraBloqueada = false; S.conteoBloqueado = false; S.inicialMes = null; S.camaraContada = false; const h = conteoInicialHubHTML(); S.empleado.rol = r0; S.local = l0; return h });
  ok(/Lo pide supervisión/.test(h5), "el admin dentro de un local real también necesita la solicitud");
  console.log("errores:", err.length ? err : "ninguno"); await b.close();
  console.log(fallas || err.length ? "FALLAS " + (fallas + err.length) : "FALLAS 0"); process.exit(fallas || err.length ? 1 : 0);
})();
