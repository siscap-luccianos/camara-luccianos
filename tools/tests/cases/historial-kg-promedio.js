// «Kilos solo en conteos»: en Historial › «Salidas por sabor» la columna Kg muestra el peso promedio (kg prom.) = unidades × promedio guardado en cada retiro.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
  const err = []; page.on("pageerror", e => err.push(e.message)); page.on("console", m => { if (m.type() === "error" && !/Failed to load|ERR_|fonts/.test(m.text())) err.push(m.text()) });
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click('[data-tecla="' + d + '"]') }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  await page.fill("#local", "Local prueba"); await page.press("#local", "Enter"); await page.waitForTimeout(1500);
  const id = await page.evaluate(() => {
    const v = S.sabores.find(s => s.tipo === "v"); const id = String(v.id);
    S.regs = (S.regs || []).concat([{ id: "kp1", tipo: "salida", local: S.local, items: { [id]: 2 }, kg_prom: { [id]: 4.2 }, ts: Date.now() - 3600000, empleadoId: S.empleado.id, empleado: "X" }]);
    S.tab = "historial"; S.categoriaHist = "todas"; S.rangoHist = "d7"; renderApp(); return id;
  });
  await page.waitForTimeout(400);
  const txt = (await page.innerText("#app")).replace(/\s+/g, " ");
  ok(/kg prom\./i.test(txt), "la columna se llama «Kg prom.»");
  ok(/≈ 8,4/.test(txt), "2 vasquetas × 4,20 = «≈ 8,4» en la fila del sabor");
  ok(err.length === 0, "sin errores de consola " + err.join("|"));
  await b.close(); process.exit(fallas ? 1 : 0);
})();
