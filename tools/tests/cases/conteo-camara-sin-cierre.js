// «Guardar definitivo» en la cámara cambia el stock pero NO cierra el rubro: se puede volver a contar hasta que se guarde el conteo inicial (cámara + local).
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage();
  await page.clock.setFixedTime(new Date("2026-12-02T15:00:00-03:00")); // el candado ya rige: igual la cámara no cierra el rubro
  const err = []; page.on("pageerror", e => err.push(e.message));
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  let msg = ""; page.on("dialog", d => { msg = d.message(); d.accept() });
  await page.goto("http://localhost:8998/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click('[data-tecla="' + d + '"]') }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  await page.fill("#local", "Local prueba"); await page.press("#local", "Enter"); await page.waitForTimeout(1200);
  await page.click("#tabs [data-t='stock']"); await page.waitForTimeout(400);
  await (await page.$("#conteoInicialBtn"))?.click(); await page.click("#conteoBtn"); await page.waitForTimeout(500);
  const acla = await page.innerText(".cntAcla");
  ok(/Guardar definitivo/.test(acla) && /cambia el stock en el momento/.test(acla) && /salí tranquilo/.test(acla), "el aviso explica: definitivo cambia el stock y, si te tenés que ir, el avance queda en el equipo");
  ok(!/seguir contando/i.test(acla.replace(/Seguir contando/g, "")), "ya no existe «Guardar y seguir contando»");
  const cargar = async (id, v, kg) => { await page.fill(`[data-c="${id}"]`, String(v)); await page.dispatchEvent(`[data-c="${id}"]`, "input"); await page.fill(`[data-kc="${id}"]`, kg); await page.dispatchEvent(`[data-kc="${id}"]`, "input") };
  const revisar = async () => { await page.click("#go"); await page.waitForTimeout(400); for (let i = 0; i < 10 && await page.$(".rcOk:not(.on)"); i++) { await page.click(".rcOk:not(.on)"); await page.waitForTimeout(100) } };
  const stock4 = () => page.evaluate(() => stockMap()["4"]);
  const acla0 = await page.innerText(".cntAcla");
  ok(/Podés volver a contar la cámara hasta que guardes el conteo inicial/.test(acla0) && !/ya no se puede volver a contar/.test(acla0), "el aviso dice que se puede recontar hasta guardar el conteo inicial");
  const antes = await stock4();
  await cargar(4, 30, "117"); await revisar();
  await page.click("#ok"); await page.waitForTimeout(1500);
  ok(!/no vas a poder volver a contar/.test(msg), "la confirmación no promete cerrar el rubro");
  ok(await stock4() === 30, "el stock de Banana Split quedó en 30");
  ok(await page.evaluate(() => !(S.rubrosCerrados || []).includes("vasquetas")), "Vasquetas NO queda cerrado al guardar la cámara");
  await page.click("#tabs [data-t='stock']"); await page.waitForTimeout(300);
  await (await page.$("#conteoInicialBtn"))?.click(); await page.click("#conteoBtn"); await page.waitForTimeout(500);
  ok(!/cerrado este mes/.test(await page.innerText("main")) && await page.$("[data-c='4']") !== null, "al volver, Vasquetas se puede contar de nuevo");
  console.log("errores:", err.length ? err : "ninguno");
  console.log(fallas || err.length ? "FALLAS " + (fallas + err.length) : "FALLAS 0"); await b.close(); process.exit(fallas || err.length ? 1 : 0);
})();
