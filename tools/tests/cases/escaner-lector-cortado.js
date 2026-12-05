// Lector de mano que manda el código de la caja (28) en dos tandas con una pausa: se lee completo, sin error rojo ni confundirlo con una vasqueta (20).
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage();
  const err = []; page.on("pageerror", e => err.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/ERR_|404/.test(m.text())) err.push(m.text()) });
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  const E = (f, a) => page.evaluate(f, a);
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Local prueba"); await page.waitForTimeout(300); await page.click("#authLocalOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]:has-text('Luc')"); await page.waitForSelector("[data-tecla]");
  for (const d of "1234") await page.click('[data-tecla="' + d + '"]');
  await page.waitForSelector("header"); await page.waitForTimeout(1200);
  const caja = "99" + "0004" + "000355" + "00778" + "131025" + "21" + "057"; // Banana Split, 7,78 kg
  await page.click("#tabs [data-t='salida']"); await page.waitForTimeout(400); await page.click(".menuHero"); await page.waitForTimeout(500);
  await page.click("#irEscaner"); await page.waitForSelector("#escanerOv");
  const msg = () => E(() => (S.escaner && S.escaner.msg) ? S.escaner.msg.tipo + ": " + S.escaner.msg.t : "");

  // 1) 20 dígitos, pausa de 300 ms (lector Bluetooth lento) y los 8 que faltan + Enter: se lee como CAJA completa
  await page.focus("#escCodigo");
  await page.keyboard.type(caja.slice(0, 20), { delay: 5 });
  await page.waitForTimeout(300);
  await page.keyboard.type(caja.slice(20), { delay: 5 });
  await page.keyboard.press("Enter"); await page.waitForTimeout(700);
  ok((await E(() => S.cart.salida["4"] || 0)) === 2, "caja leída en dos tandas: suma 2 vasquetas");
  ok(!/^err/.test(await msg()), "sin error rojo: " + (await msg()).slice(0, 80));

  // 2) 12 dígitos, pausa de 200 ms y los 16 que faltan + Enter: no muestra error y lee la caja
  await E(() => { S.cart.salida = {}; S.pesos.salida = {}; S.escItems = []; S.escaneadas = []; S.escaner.msg = null });
  await page.focus("#escCodigo");
  await page.keyboard.type(caja.slice(0, 12), { delay: 5 });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  await page.keyboard.type(caja.slice(12), { delay: 5 });
  await page.waitForTimeout(700);
  ok((await E(() => S.cart.salida["4"] || 0)) === 2 && !/^err/.test(await msg()), "12 dígitos + Enter y el resto llega enseguida: lee la caja sin error");

  // 3) un código realmente incompleto sí avisa, pero con un instante de espera
  await E(() => { S.escaner.msg = null });
  await page.focus("#escCodigo");
  await page.keyboard.type("123456789012", { delay: 5 }); await page.keyboard.press("Enter");
  await page.waitForTimeout(900);
  ok(/^err/.test(await msg()) && /Leyó 12 números/.test(await msg()), "un código que de verdad está incompleto sí muestra el aviso: " + (await msg()).slice(0, 70));
  ok(err.length === 0, "sin errores de consola " + err.join("|"));
  await b.close(); process.exit(fallas ? 1 : 0);
})();
