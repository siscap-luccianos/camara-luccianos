// Chocolatería: el stock es UN solo total, cámara + local (lo contado en el Local del último inventario vigente).
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 900 } })).newPage();
  const err=[]; page.on("pageerror",e=>err.push(e.message)); page.on("console",m=>{if(m.type()==="error"&&!/ERR_|404/.test(m.text())) err.push(m.text())});
  let f=0; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA")+" "+m); if(!c) f++};
  await page.goto("http://localhost:8998/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal","Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave","op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if(await page.waitForSelector("[data-tecla]",{timeout:900}).catch(()=>null)){ for(const d of "1234") await page.click('[data-tecla="'+d+'"]') }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  await page.fill("#local","Local prueba"); await page.press("#local","Enter"); await page.waitForTimeout(1000);
  // Aviso de una sola vez: aparece en Salida/Stock con chocolatería, «Entendido» lo cierra y no vuelve
  await page.evaluate(()=>{ S.tab="salida"; renderApp() }); await page.waitForTimeout(300);
  ok(!!(await page.$("#avisoChocoTotal")) && /suma la cámara y el local/i.test(await page.innerText("#avisoChocoTotal")), "Salida: aparece el aviso de chocolatería");
  await page.evaluate(()=>{ S.tab="stock"; renderApp() }); await page.waitForTimeout(300);
  ok(!!(await page.$("#avisoChocoTotal")), "Stock: también aparece");
  await page.evaluate(()=>{ S.tab="historial"; renderApp() }); await page.waitForTimeout(300);
  ok(!(await page.$("#avisoChocoTotal")), "Historial: no aparece");
  await page.evaluate(()=>{ S.tab="salida"; renderApp() }); await page.waitForTimeout(300);
  await page.click("#avisoChocoOk"); await page.waitForTimeout(300);
  ok(!(await page.$("#avisoChocoTotal")), "«Entendido» lo cierra");
  await page.evaluate(()=>{ S.tab="stock"; renderApp() }); await page.waitForTimeout(300);
  ok(!(await page.$("#avisoChocoTotal")), "no vuelve a aparecer en Stock");
  await page.reload(); await page.waitForSelector("header"); await page.waitForTimeout(800);
  ok(!(await page.$("#avisoChocoTotal")), "después de recargar tampoco");
  ok(err.length===0,"sin errores de consola "+err.join("|"));
  await b.close(); process.exit(f?1:0);
})();
