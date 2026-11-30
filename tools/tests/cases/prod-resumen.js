const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(); const page=await (await b.newContext({ viewport: { width: 1100, height: 900 } })).newPage(); const err=[];
  page.on("pageerror",e=>err.push(e.message));
  await page.goto("http://localhost:8993/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal","Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave","op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if(await page.waitForSelector("[data-tecla]",{timeout:900}).catch(()=>null)){ for(const d of "1234") await page.click('[data-tecla="'+d+'"]') }
  await page.waitForSelector("header");
  await page.fill("#local","Marruecos"); await page.press("#local","Enter"); await page.waitForTimeout(1000);
  const r=await page.evaluate(async()=>{ const out=[]; for(const [id,kg,u] of [["5",40,10],["5",20,5],["20",30,8]]){ out.push(await api("registrar",{clienteId:"t"+Math.random(),local:"Marruecos",tipo:"ingreso",subtipo:"produccion",items:{[id]:u},kilos:{[id]:kg}})) } return JSON.stringify(out) });
  console.log(r.slice(0,200));
  await page.evaluate(()=>cargarDatos&&cargarDatos()); await page.waitForTimeout(800);
  await page.click("#tabs [data-t='historial']"); await page.waitForTimeout(600);
  await page.click("[data-categoria-hist='produccion']"); await page.waitForTimeout(300);
  await page.click("[data-prod-vista='resumen']"); await page.waitForTimeout(300);
  const txt=await page.$eval(".prodKpis",e=>e.innerText.replace(/\s+/g," "));
  console.log(txt);
  console.log(/90/.test(txt)&&/23/.test(txt)?"OK kpis":"FALLA kpis");
  const th=await page.$$eval(".tbl th",e=>e.map(x=>x.textContent).join("|")); console.log(th);
  await page.screenshot({path:"prod-resumen.png"});
  console.log("errores:", err.length?"FALLA "+err.join("||"):"ninguno");
  await b.close();
})();
