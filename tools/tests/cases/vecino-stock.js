// Stock de un local vecino (traslado_con): botón solo lectura para responsables, no para colaborador.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const err = []; let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  const entrar = async emp => {
    const page = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage();
    page.on("pageerror", e => err.push("pageerror " + e.message)); page.on("console", m => { if (m.type() === "error" && !/Failed to load|ERR_|fonts|404/.test(m.text())) err.push(m.text()) });
    await page.goto("http://localhost:8987/"); await page.waitForSelector("#authLocal");
    await page.fill("#authLocal", "Alto Las Condes"); await page.click("#authLocalOk");
    await page.waitForSelector(`[data-authemp="${emp}"]`); await page.click(`[data-authemp="${emp}"]`); await page.waitForSelector("[data-tecla]");
    for (const d of "1234") await page.click(`[data-tecla="${d}"]`);
    await page.waitForSelector("header"); await page.waitForTimeout(800);
    await page.click('#tabs [data-t="stock"]').catch(() => {}); await page.waitForTimeout(600);
    return page;
  };
  const p = await entrar("23");
  ok(await p.$('[data-vecino="Parque Arauco"]') !== null, "encargado ve el botón «Ver el stock de Parque Arauco»");
  ok(/solo lectura/i.test(await p.innerText('[data-vecino="Parque Arauco"]')), "el botón dice «solo lectura»");
  await p.click('[data-vecino="Parque Arauco"]'); await p.waitForSelector("#volverVecino"); await p.waitForTimeout(500);
  const t = (await p.innerText("main")).replace(/\s+/g, " ");
  ok(/Stock de Parque Arauco/.test(t), "abre la vista del otro local");
  ok(/Pistacchio/.test(t) && /Dulce de leche/.test(t) && !/Frambuesa/.test(t), "lista los sabores con stock");
  const nums = await p.$$eval(".rows .row .big", e => e.map(x => x.textContent.trim()));
  ok(nums.includes("7") && nums.includes("3"), "muestra las cantidades 7 y 3: " + nums.join(","));
  ok(/Solo lectura/.test(t) && !await p.$("[data-add],[data-env-input]"), "es de solo lectura, sin controles de carga");
  await p.click("#volverVecino"); await p.waitForTimeout(500);
  ok(await p.$("#volverVecino") === null && await p.$('[data-vecino="Parque Arauco"]') !== null, "volver regresa a Stock");
  const c = await entrar("24");
  ok(await c.$('[data-vecino]') === null, "colaborador no ve el botón");
  ok(err.length === 0, "sin errores de consola " + err.join("|"));
  await b.close(); process.exit(fallas ? 1 : 0);
})();
