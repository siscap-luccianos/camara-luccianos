const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(); const page=await (await b.newContext({ viewport: { width: 1100, height: 900 } })).newPage(); const err=[];
  page.on("pageerror",e=>err.push(e.message));
  await page.goto("http://localhost:8993/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal","Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave","op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if(await page.waitForSelector("[data-tecla]",{timeout:900}).catch(()=>null)){ for(const d of "1234") await page.click('[data-tecla="'+d+'"]') }
  await page.waitForSelector("header");
  await page.fill("#local","Obelisco CABA"); await page.press("#local","Enter"); await page.waitForTimeout(1000);
  await page.click("#tabs [data-t='historial']"); await page.waitForTimeout(600);
  await page.evaluate(()=>{ const m=document.querySelector("main"); m.insertAdjacentHTML("afterbegin",'<div class="avisoNovedad">Novedad X</div>') });
  await page.emulateMedia({media:"print"});
  const d=await page.evaluate(()=>getComputedStyle(document.querySelector(".avisoNovedad")).display);
  console.log(d==="none"?"OK aviso oculto al imprimir":"FALLA aviso visible: "+d);
  await page.emulateMedia({media:"screen"});
  const hay=await page.$("[data-categoria-hist='produccion']");
  if(hay){ await hay.click(); await page.waitForTimeout(300);
    const t1=await page.$("[data-prod-vista='total']");
    if(t1){ await t1.click(); await page.waitForTimeout(300); const th=await page.$$eval(".tbl th",e=>e.map(x=>x.textContent).join("|")); console.log(/Día/.test(th)?"FALLA total con Día":"OK total sin columna Día") } else console.log("(sin datos de producción en el mock)") }
  else console.log("(sin pestaña producción en el mock)");
  console.log("errores:", err.length?"FALLA "+err.join("||"):"ninguno");
  await b.close();
})();
