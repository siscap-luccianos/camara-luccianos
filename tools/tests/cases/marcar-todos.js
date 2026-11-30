const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(); const page=await (await b.newContext({ viewport: { width: 1100, height: 900 } })).newPage(); const err=[]; let fallas=0;
  const ok=(c,m)=>{console.log((c?"OK    ":"FALLA ")+m); if(!c) fallas++};
  page.on("pageerror",e=>err.push(e.message));
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal","Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave","op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if(await page.waitForSelector("[data-tecla]",{timeout:900}).catch(()=>null)){ for(const d of "1234") await page.click('[data-tecla="'+d+'"]') }
  await page.waitForSelector("header");
  for(const [tab,btn,chk] of [["control","[data-ctl-todos]","[data-ctl-chk]"],["locales","[data-la-todos]","[data-la-ck]"]]){
    await page.click("#tabs [data-t='"+tab+"']").catch(()=>{}); await page.waitForTimeout(1200);
    const n=await page.$$eval(chk,e=>e.length);
    const b1=await page.$(btn);
    ok(!!b1, tab+": hay botón «Marcar todos»");
    if(b1){ await b1.click(); await page.waitForTimeout(300);
      const m=await page.$$eval(chk+":checked",e=>e.length); ok(m===n&&n>0, tab+": marca los "+n+" de la lista ("+m+")");
      const nada=await page.$("[data-ctl-nada],[data-la-nada]"); ok(!!nada, tab+": aparece «Desmarcar todos»/quitar selección") }
  }
  ok(!err.length,"sin errores de consola "+err.join("|"));
  console.log("FALLAS "+fallas); await b.close();
})();
