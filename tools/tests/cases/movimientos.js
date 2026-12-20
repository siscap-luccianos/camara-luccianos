// Operaciones › Movimientos (solo admin): feed único con marcas «Revisar», filtros, detalle, marcar revisado, supervisión, ver más, contraste y celular.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }), page = await ctx.newPage();
  const err = []; page.on("pageerror", e => err.push(e.message)); page.on("console", m => { if (m.type() === "error" && !/Failed to load|ERR_|fonts|404/.test(m.text())) err.push(m.text()) });
  let f = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) f++ };
  const entrar = async (pg, emp) => {
    await pg.addInitScript(() => localStorage.setItem("idioma", "es"));
    await pg.goto("http://localhost:8999/"); await pg.waitForSelector("#authLocal");
    await pg.fill("#authLocal", "Operaciones"); await pg.click("#authLocalOk");
    await pg.fill("#authClave", "op2024"); await pg.click("#authClaveOk");
    await pg.waitForSelector("[data-authemp]"); await pg.click(emp ? `[data-authemp="${emp}"]` : "[data-authemp]");
    if (await pg.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await pg.click('[data-tecla="' + d + '"]') }
    await pg.waitForSelector("header"); await pg.waitForTimeout(400);
  };
  await entrar(page);
  ok(await page.$("#tabs [data-t='movs']") !== null && /Movimientos/.test(await page.innerText("#tabs [data-t='movs']")), "el admin ve la pestaña «Movimientos»");
  ok(await page.$("#tabs [data-t='informe']") === null, "ya no existe la pestaña «Auditoría»");
  await page.click("#tabs [data-t='movs']"); await page.waitForSelector(".movC"); await page.waitForTimeout(300);
  const kp = await page.$$eval(".movK b", e => e.map(x => x.textContent));
  ok(kp.length === 3 && +kp[0] === 64 && +kp[1] === 3 && +kp[2] === 1, "KPIs: 64 movimientos, 3 para revisar, 1 sin cargar " + JSON.stringify(kp));
  ok(await page.$(".movC.grave") !== null && await page.$(".movC.rev") !== null && await page.$(".movC.sup") !== null, "se ven tarjetas grave, revisar y supervisión");
  ok(/Revisar · Un conteo dejó en 0/.test(await page.innerText(".movC.grave")), "la marca explica el motivo");
  ok(await page.$("[data-mov-p='7'][aria-pressed='true']") !== null, "por defecto 7 días");
  ok((await page.$$(".movC")).length === 40, "pagina: muestra 40 y el resto con «Ver más»");
  await page.click("[data-mov-mas]"); await page.waitForTimeout(150);
  ok((await page.$$(".movC")).length === 67, "«Ver más» muestra el resto (" + (await page.$$(".movC")).length + ")");
  // filtros
  await page.click("[data-mov-tipo='revisar']"); await page.waitForTimeout(150);
  ok((await page.$$(".movC")).length === 3 && /Para revisar · 3/.test(await page.innerText("[data-mov-tipo='revisar']")), "«Para revisar · 3» deja solo los 3 marcados");
  await page.click("[data-mov-tipo='anul']"); await page.waitForTimeout(150);
  ok((await page.$$(".movC")).length === 1, "Anulaciones: 1");
  await page.click("[data-mov-tipo='ingresos']"); await page.waitForTimeout(150);
  ok((await page.$$(".movC")).length === 1 && /Remito 00079/.test(await page.innerText(".movC")), "Ingresos: 1 con su remito");
  await page.click("[data-mov-tipo='choco']"); await page.waitForTimeout(150);
  ok(await page.$("[data-mov-tipo='choco']") !== null && /Chocolatería/.test(await page.innerText("[data-mov-tipo='choco']")), "hay un chip «Chocolatería»");
  ok((await page.$$(".movC")).length === 3, "Chocolatería: solo las 3 cargas (" + (await page.$$(".movC")).length + ")");
  const pc = await page.innerText("#movChoco");
  ok(/Quién carga la chocolatería/.test(pc) && /Lucía Benítez · Local prueba · 2 cargas/.test(pc) && /Manuel Di Stasio · Unicenter · 1 carga /.test(pc), "panel: quién carga, local y cantidad");
  ok(/Locales sin cargar en este período:\s*Gallegos Mar del Plata, Obelisco CABA/.test(pc), "panel: locales sin cargar");
  ok(/venta del día/.test(await page.innerText("#movLista")) && /gift card/.test(await page.innerText("#movLista")), "el listado muestra la etiqueta de cada carga");
  await page.fill("#movBuscar", "unicenter"); await page.waitForTimeout(200);
  ok((await page.$$(".movC")).length === 1, "la búsqueda funciona junto al chip");
  await page.fill("#movBuscar", ""); await page.waitForTimeout(100);
  await page.click("[data-mov-tipo='todo']"); ok(!(await page.innerText("#movChoco")).trim(), "fuera del chip no hay panel");
  await page.fill("#movBuscar", "obelisco"); await page.waitForTimeout(200);
  ok((await page.$$(".movC")).length === 2, "el buscador filtra por local sin perder el foco");
  ok(await page.evaluate(() => document.activeElement && document.activeElement.id === "movBuscar"), "el campo de búsqueda mantiene el foco");
  await page.fill("#movBuscar", "zzzz"); await page.waitForTimeout(150);
  ok(/No hay movimientos con esos filtros/.test(await page.innerText("#movLista")), "sin resultados: mensaje claro");
  await page.fill("#movBuscar", ""); await page.waitForTimeout(100);
  // supervisión
  await page.click("[data-mov-tipo='sup']"); await page.waitForTimeout(150);
  ok((await page.$$(".movC")).length === 2 && (await page.$$("[data-mov-pers]")).length === 3, "Supervisión: 2 acciones y chips por persona (Todos + 2)");
  await page.click("[data-mov-pers='Fabricio Mirabelli']"); await page.waitForTimeout(150);
  ok((await page.$$(".movC")).length === 1 && /Reseteó un PIN/.test(await page.innerText(".movC")), "filtra por persona de supervisión");
  // período
  await page.click("[data-mov-p='ayer']"); await page.waitForTimeout(400);
  ok(await page.$("[data-mov-p='ayer'][aria-pressed='true']") !== null, "se elige Ayer y recarga");
  await page.click("[data-mov-p='rango']"); await page.waitForSelector("#movD1");
  await page.fill("#movD1", "2026-01-01"); await page.fill("#movD2", "2026-12-01"); await page.click("[data-mov-aplicar]");
  ok(/hasta 60 días/.test(await page.innerText("#toast")), "más de 60 días: avisa");
  await page.click("[data-mov-p='7']"); await page.waitForTimeout(400);
  // detalle
  await page.click("[data-mov-tipo='revisar']"); await page.waitForTimeout(150);
  await page.click("[data-mov-det='m1']"); await page.waitForSelector(".movPanel");
  const det = await page.innerText(".mov");
  ok(/Local prueba/.test(det) && /Briam Alvarenga/.test(det) && /Por qué se marcó/.test(det) && /Banana Split 8 → 0/.test(det), "el detalle trae local, quién, qué pasó y por qué se marcó");
  ok(await page.$("[data-mov-hist]") !== null, "el detalle ofrece «Ver en el Historial del local»");
  await page.click("[data-mov-volver]"); await page.waitForSelector("#movLista");
  await page.click("[data-mov-det='m1']"); await page.waitForSelector("[data-mov-rev]"); await page.click("[data-mov-rev]"); await page.waitForSelector("#movLista"); await page.waitForTimeout(300);
  const kp2 = await page.$$eval(".movK b", e => e.map(x => x.textContent));
  ok(+kp2[1] === 2, "«Marcar como revisado» baja el contador a 2 " + JSON.stringify(kp2));
  ok((await page.$$(".movC")).length === 2, "y el ítem sale de «Para revisar»");
  await page.click("[data-mov-tipo='todo']"); await page.waitForTimeout(150);
  ok(/Revisado · Gabi Busquets/.test(await page.innerText(".mov")), "en «Todo» queda «Revisado · quién»");
  await page.reload(); await page.waitForSelector("#tabs"); await page.waitForTimeout(500);
  await page.click("#tabs [data-t='movs']"); await page.waitForSelector(".movC"); await page.waitForTimeout(300);
  ok(+(await page.$$eval(".movK b", e => e.map(x => x.textContent)))[1] === 2, "lo revisado sigue después de recargar");
  // Historial del local
  await page.click("[data-mov-tipo='revisar']"); await page.waitForTimeout(100);
  await page.click("[data-mov-det='m2']"); await page.waitForSelector("[data-mov-hist]");
  await page.click("[data-mov-hist]"); await page.waitForSelector("#tabs [data-t='historial'][aria-selected='true']", { timeout: 4000 }).catch(() => {}); await page.waitForTimeout(400);
  ok(await page.$("#tabs [data-t='historial'][aria-selected='true']") !== null, "«Ver en el Historial del local» entra a ese local en Historial");
  // contraste
  await page.click("[data-t='movs']").catch(() => {});
  await page.waitForTimeout(200);
  if (!(await page.$(".mov"))) { await page.evaluate(() => { S.local = null; S.tab = "movs"; renderApp() }); await page.waitForSelector(".mov") }
  const contraste = async nombre => {
    const r = await page.evaluate(() => {
      const num = s => (s.match(/[\d.]+/g) || []).map(Number);
      const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= .03928 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4) }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b) };
      const fondo = el => { for (let e = el; e; e = e.parentElement) { const v = num(getComputedStyle(e).backgroundColor); if (v.length >= 3 && (v.length < 4 || v[3] > .9)) return v.slice(0, 3) } return [244, 238, 228] };
      let n = 0; const malos = [];
      document.querySelectorAll(".mov *").forEach(el => {
        if (![...el.childNodes].some(x => x.nodeType === 3 && x.textContent.trim())) return;
        const cs = getComputedStyle(el); const fg = num(cs.color).slice(0, 3), bg = fondo(el), L1 = lum(fg), L2 = lum(bg), cr = (Math.max(L1, L2) + .05) / (Math.min(L1, L2) + .05);
        n++; if (cr < 4.5) malos.push(el.textContent.trim().slice(0, 28) + " " + cr.toFixed(1));
      });
      return { n, malos };
    });
    ok(r.n > 10 && r.malos.length === 0, "contraste (" + nombre + "): " + r.n + " textos, " + r.malos.length + " flojos " + JSON.stringify(r.malos.slice(0, 5)));
  };
  await page.evaluate(() => { S.mov.tipo = "todo"; S.mov.det = ""; renderApp() }); await page.waitForTimeout(200);
  await contraste("crema");
  await page.evaluate(() => document.documentElement.setAttribute("data-tema", "dorado")); await page.waitForTimeout(200); await contraste("dorado");
  await page.evaluate(() => document.documentElement.removeAttribute("data-tema"));
  // celular + supervisor
  const cel = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); cel.on("pageerror", e => err.push(e.message));
  await entrar(cel); await cel.click("#tabs [data-t='movs']"); await cel.waitForSelector(".movC"); await cel.waitForTimeout(300);
  ok(await cel.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "en el celular no se desborda a los costados");
  await cel.screenshot({ path: "movimientos-celular.png" });
  await b.close();
  const b2 = await chromium.launch(), ctx2 = await b2.newContext({ viewport: { width: 1280, height: 900 } }), sp = await ctx2.newPage(); sp.on("pageerror", e => err.push(e.message));
  const empleados = await (async () => { await sp.goto("http://localhost:8999/"); await sp.waitForSelector("#authLocal"); await sp.fill("#authLocal", "Operaciones"); await sp.click("#authLocalOk"); await sp.fill("#authClave", "op2024"); await sp.click("#authClaveOk"); await sp.waitForSelector("[data-authemp]"); return sp.$$eval("[data-authemp]", e => e.map(x => [x.dataset.authemp, x.textContent])) })();
  const sup = empleados.find(x => /Fabricio|Mirabelli|supervisor/i.test(x[1]));
  if (sup) {
    await sp.click(`[data-authemp="${sup[0]}"]`); if (await sp.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await sp.click('[data-tecla="' + d + '"]') }
    await sp.waitForSelector("#tabs"); await sp.waitForTimeout(300);
    ok(await sp.$("#tabs [data-t='movs']") === null, "el supervisor no ve la pestaña «Movimientos»");
  } else console.log("(sin supervisor en el simulador: se prueba solo con el servidor)");
  await b2.close();
  console.log("errores:", err.length ? err : "ninguno");
  console.log(f || err.length ? "FALLAS " + (f + err.length) : "FALLAS 0"); process.exit(f || err.length ? 1 : 0);
})();
