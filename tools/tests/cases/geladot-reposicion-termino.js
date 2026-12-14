// Reposición de Geladot: «Se terminó la caja abierta» usa todo lo que quedaba sin pesar.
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
  await page.evaluate(() => { window.stockMap = () => ({ "195": 3130 }); abrirReposicion("195") }); await page.waitForSelector("#repOv");
  ok(await page.$('[data-rep-caja="todaab"]') !== null, "hay opción «Se terminó la caja abierta»");
  await page.click('[data-rep-caja="abierta"]'); await page.click('[data-rep-tecla="6"]'); await page.click('[data-rep-tecla="3"]'); await page.click('[data-rep-tecla="0"]');
  ok(/no se usó nada: escribí cuánto QUEDÓ/.test(await page.innerText("#repOv")) && await page.$eval("[data-rep-ok]", b => b.disabled), "tipear 630 en la abierta de 630 avisa que se escribe lo que QUEDÓ");
  await page.click('[data-rep-caja="todaab"]'); await page.waitForTimeout(100);
  ok(!(await page.$eval("[data-rep-ok]", b => b.disabled)) && /Usaste 0,63 kg/.test(await page.innerText("#repOv")) && /queda: 2,5 kg/.test(await page.innerText("#repOv")), "«Se terminó la caja abierta»: usa 0,63 kg, queda 2,5 kg, sin pesar");
  ok(err.length === 0, "sin errores de consola " + err.join("|"));
  await b.close(); process.exit(fallas ? 1 : 0);
})();
