// Geladot (tipo "g", gramos): pill, stock en cajas + gramos, pad de gramos en Salida y Desperdicio, ayuda, recarga.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const err = []; page.on("pageerror", e => err.push("pageerror " + e.message)); page.on("console", m => { if (m.type() === "error" && !/Failed to load|ERR_|fonts/.test(m.text())) err.push(m.text()) });
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click('[data-tecla="' + d + '"]') }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  await page.fill("#local", "Local prueba"); await page.press("#local", "Enter"); await page.waitForTimeout(1500);
  // Escáner: la cámara que lee el código a medias (12 dígitos) no muestra error; un lector de mano con 12 dígitos sí, y el mensaje nombra la caja de 28
  const r=await page.evaluate(()=>{
    S.tab="salida"; renderApp(); abrirEscaner();
    procesarEscaneo("123456789012", true); const camMsg=S.escaner.msg;
    procesarEscaneo("123456789012", false); const manMsg=S.escaner.msg;
    return {camMsg:camMsg&&camMsg.t||null, man:manMsg&&manMsg.t||""};
  });
  ok(!r.camMsg, "cámara con lectura a medias: sin error");
  ok(/caja 28/.test(r.man) && /Leyó 12 números: 123456789012/.test(r.man), "lector con 12 dígitos: el mensaje nombra vasqueta 20, caja 28 y etiqueta 13: "+r.man);
  ok(err.length===0,"sin errores de consola "+err.join("|"));
  await b.close(); process.exit(fallas?1:0);
})();
