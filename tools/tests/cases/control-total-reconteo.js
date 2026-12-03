// Control › detalle: el Total de cada producto incluye el reconteo de la cámara (inicial 0 + reconteo +60 + local 12 = 72), y la cámara sigue mostrando el inicial con «(reconteo +60)».
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 1000, height: 900 } })).newPage();
  const err = []; page.on("pageerror", e => err.push(e.message));
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  const set = o => page.evaluate(o => fetch("http://localhost:8999/", { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ accion: "__set", set: o }) }), o);
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]");
  if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click('[data-tecla="' + d + '"]'); }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  await set({ recCamM: { "49": { n: 1, u: 60, kg: 0, ts: Date.now(), q: "Marta" } }, recCamL: [{ ts: Date.now(), q: "Marta", mot: "Faltó carga", prods: [{ id: "49", nombre: "Frutilla icepop", u: 60 }] }] });
  await page.click("#tabs [data-t='control']"); await page.waitForSelector("[data-ctl-chk]");
  await page.click("button[data-ctl-ver='Local prueba']"); await page.waitForSelector(".ctlFranja"); await page.waitForTimeout(300);
  await page.click("[data-ctl-sel='7']"); await page.waitForTimeout(500);
  if (await page.$("[data-ctl-desg]")) { await page.click("[data-ctl-desg]"); await page.waitForTimeout(200) }
  await page.click("[data-ctl-verg='icepops']"); await page.waitForSelector(".ctlPr"); await page.waitForTimeout(300);
  const fila = await page.$$eval(".ctlPr", e => e.map(x => x.innerText.replace(/\s+/g, " ")).find(t => /Frutilla icepop/.test(t)) || "");
  ok(/1\.?240 u\./.test(fila) && /reconteo \+60/.test(fila), "la cámara muestra el inicial y «(reconteo +60)»: " + fila);
  ok(/1\.?396 u\./.test(fila), "el Total suma el reconteo (1.240 + 60 + 96 = 1.396): " + fila);
  ok(!/1\.?336 u\./.test(fila.replace(/Cámara.*$/, "")) || /1\.?396/.test(fila), "ya no queda el total sin el reconteo");
  ok(!err.length, "sin errores de consola " + err.join("|"));
  await b.close(); console.log("FALLAS " + fallas); process.exit(fallas ? 1 : 0);
})();
