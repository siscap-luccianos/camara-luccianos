// «¿No lo lee? Cargar por sabor»: si un rótulo no se lee, se elige el sabor desde el escáner y se abre «¿Cuánto pesa?».
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const err = []; page.on("pageerror", e => err.push("pageerror " + e.message)); page.on("console", m => { if (m.type() === "error" && !/Failed to load|ERR_|fonts/.test(m.text())) err.push(m.text()) });
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]");
  if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click('[data-tecla="' + d + '"]') }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  await page.fill("#local", "Local prueba"); await page.press("#local", "Enter"); await page.waitForTimeout(1500);

  await page.evaluate(() => { S.tab = "salida"; renderApp(); abrirEscaner(); });
  await page.waitForTimeout(300);
  ok(await page.$("[data-esc-sabor]") !== null, "el escáner tiene el botón «¿No lo lee? Cargar por sabor»");
  await page.click("[data-esc-sabor]"); await page.waitForTimeout(200);
  ok(await page.$("#escBusca") !== null && (await page.$$("[data-esc-pick]")).length > 0, "muestra el buscador y la lista de vasquetas con stock");
  const nombre = await page.evaluate(() => document.querySelector("[data-esc-pick]").textContent.trim());
  await page.fill("#escBusca", nombre.slice(0, 4)); await page.waitForTimeout(200);
  ok((await page.$$("[data-esc-pick]")).length >= 1, "el buscador filtra por nombre");
  await page.click("[data-esc-pick]"); await page.waitForTimeout(400);
  ok(await page.$("#escanerOv") === null && await page.$("#kilosOv") !== null, "cierra el escáner y abre «¿Cuánto pesa?» de ese sabor");
  ok(err.length === 0, "sin errores de consola " + err.join("|"));
  await b.close(); process.exit(fallas ? 1 : 0);
})();
