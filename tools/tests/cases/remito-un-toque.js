// "Leer remito con una foto": un solo toque tiene que abrir el selector de archivo (no dos).
const { chromium } = require("playwright");
let f=0; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA ")+m); if(!c) f++};
(async()=>{
  const b=await chromium.launch();
  for(const cfg of [{n:"celular",vp:{width:390,height:844},touch:true},{n:"celular bajo",vp:{width:390,height:560},touch:true},{n:"PC",vp:{width:1280,height:800},touch:false}]){
    const ctx=await b.newContext({viewport:cfg.vp,hasTouch:cfg.touch,isMobile:cfg.touch}); const page=await ctx.newPage();
    const err=[]; page.on("pageerror",e=>err.push(e.message)); page.on("console",m=>{if(m.type()==="error"&&!/ERR_|404/.test(m.text())) err.push(m.text())});
    await page.goto("http://localhost:8996/"); await page.waitForSelector("#authLocal");
    await page.fill("#authLocal","Operaciones"); await page.click("#authLocalOk");
    await page.fill("#authClave","op2024"); await page.click("#authClaveOk");
    await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if(await page.waitForSelector("[data-tecla]",{timeout:900}).catch(()=>null)){ for(const d of "1234") await page.click('[data-tecla="'+d+'"]') }
    await page.waitForSelector("header"); await page.waitForTimeout(400);
    await page.fill("#local","Local prueba"); await page.press("#local","Enter"); await page.waitForTimeout(900);
    await page.click("#tabs [data-t='ingreso']"); await page.waitForTimeout(300); await page.click("[data-ing-menu='merc']"); await page.waitForTimeout(300);
    const toque=async(sel)=>{ // un solo toque; devuelve si abrió el selector
      let abrio=0; const h=()=>{abrio++}; page.on("filechooser",h);
      if(cfg.touch) await page.tap(sel); else await page.click(sel);
      await page.waitForTimeout(700); page.off("filechooser",h); return abrio===1 };
    ok((await page.$$("#inputRemitoFoto")).length===1,cfg.n+": un solo #inputRemitoFoto en el DOM");
    // el disparador es la etiqueta nativa del input: no depende de un .click() de JS dentro del gesto (Safari lo ignora a veces)
    ok(await page.$eval("#btnLeerRemitoFoto",e=>e.tagName==="LABEL"&&e.htmlFor==="inputRemitoFoto"),cfg.n+": «Leer remito» es un label nativo ligado al input");
    ok(await toque("#btnLeerRemitoFoto"),cfg.n+": 1er toque recién entrado abre el selector");
    await page.click("#remito"); await page.keyboard.type("0007-123");
    ok(await toque("#btnLeerRemitoFoto"),cfg.n+": 1er toque tras tipear en el remito abre el selector");
    await page.focus("#remito"); await page.keyboard.type("4");
    ok(await toque("#btnLeerRemitoFoto"),cfg.n+": 1er toque con el foco todavía en el campo");
    ok(err.length===0,cfg.n+": sin errores de consola"+(err.length?": "+err.join("|"):""));
    await ctx.close();
  }
  console.log(f?f+" FALLAS":"TODO OK"); await b.close(); process.exit(f?1:0);
})();
