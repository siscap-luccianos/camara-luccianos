// El navegador solo debe ofrecer guardar la contraseña de OPERACIONES (#authClave dentro de #formClave). Ningún otro campo de PIN/clave es type=password.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage();
  const err = []; page.on("pageerror", e => err.push(e.message));
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.waitForSelector("#authClave");
  const op = await page.evaluate(() => { const i = document.querySelector("#authClave"); return { tipo: i.type, form: !!i.closest("#formClave"), pw: [...document.querySelectorAll('input[type="password"]')].length } });
  ok(op.tipo === "password" && op.form && op.pw === 1, "la contraseña de Operaciones sigue siendo type=password dentro de #formClave (único campo password)");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click('[data-tecla="' + d + '"]') }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  await page.fill("#local", "Local prueba"); await page.press("#local", "Enter"); await page.waitForTimeout(1500);
  await page.evaluate(() => { abrirCambiarPin() });
  await page.evaluate(() => { document.getElementById("pinOv").remove(); S.empleado.tienePin = true; abrirCambiarPin() });
  const cam = await page.evaluate(() => [...document.querySelectorAll("#pinOv input")].map(i => ({ id: i.id, tipo: i.type, ac: i.autocomplete, masked: i.classList.contains("inputMasked"), lp: i.dataset.lpignore, p1: i.hasAttribute("data-1p-ignore"), bw: i.hasAttribute("data-bwignore"), ft: i.dataset.formType, form: !!i.closest("form") })));
  ok(cam.length === 3 && cam.every(x => x.tipo === "text" && x.ac === "off" && x.masked && x.lp === "true" && x.p1 && x.bw && x.ft === "other" && !x.form), "«Cambiar mi PIN»: 3 campos text + .inputMasked + autocomplete off + ignorar gestores, fuera de un <form>");
  await page.evaluate(() => { document.getElementById("pinOv").remove(); ctlDesbloquear("1", "Local prueba", null, "reabrir") }); await page.waitForSelector("#ctlOv");
  const ctl = await page.evaluate(() => [...document.querySelectorAll("#ctlOv input")].map(i => ({ id: i.id, tipo: i.type, ac: i.autocomplete, masked: i.classList.contains("inputMasked"), ph: i.placeholder, nm: i.name, form: !!i.closest("form") })));
  const pin = ctl.find(x => x.id === "ctlPin");
  ok(pin && pin.tipo === "text" && pin.ac === "off" && pin.masked && !pin.form && !/pin|pass|clave|code|codigo/i.test(pin.ph + pin.nm), "el PIN de reabrir/desbloquear: text + .inputMasked + autocomplete off, sin tokens en name/placeholder");
  ok(ctl.every(x => x.tipo !== "password" && !x.form), "el diálogo no tiene ningún password ni <form>");
  const todos = await page.evaluate(() => [...document.querySelectorAll('input[type="password"]')].filter(i => !i.closest("#formClave")).length);
  ok(todos === 0, "no queda ningún input type=password fuera de #formClave");
  // En el código fuente: ningún type="password" salvo el de authClave
  const fuente = require("fs").readFileSync(require("path").join(__dirname, "..", "..", "..", "index.html"), "utf8");
  const pw = (fuente.match(/<input[^>]*type="password"[^>]*>/g) || []);
  ok(pw.length === 1 && /id="authClave"/.test(pw[0]), "en index.html el único <input type=\"password\"> es #authClave: " + pw.length);
  ok(!err.length, "sin errores de consola " + err.join("|"));
  await b.close(); console.log("FALLAS " + fallas); process.exit(fallas ? 1 : 0);
})();
