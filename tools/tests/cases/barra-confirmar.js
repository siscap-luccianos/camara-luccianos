const { chromium } = require("playwright");
// La barra de confirmar queda baja (resumen por rubro + botones), con detalle plegable fuera de Salida.
(async () => {
  const b = await chromium.launch();
  const fallos=[], err=[]; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA")+" "+m); if(!c) fallos.push(m)};
  for (const [w,h] of [[390,844],[820,1180],[1280,800]]) {
    const page = await (await b.newContext({ viewport: { width: w, height: h } })).newPage();
    page.on("pageerror",e=>err.push(e.message)); page.on("dialog",d=>d.accept());
    await page.goto("http://localhost:8995/"); await page.waitForSelector("#authLocal");
    await page.fill("#authLocal","Operaciones"); await page.click("#authLocalOk");
    await page.fill("#authClave","op2024"); await page.click("#authClaveOk");
    await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if(await page.waitForSelector("[data-tecla]",{timeout:900}).catch(()=>null)){ for(const d of "1234") await page.click('[data-tecla="'+d+'"]') }
    await page.waitForSelector("header"); await page.waitForTimeout(400);
    await page.fill("#local","Local prueba"); await page.press("#local","Enter"); await page.waitForTimeout(900);
    const tag=w+"px";
    // —— Ingreso: la barra es el lugar del detalle
    await page.click("#tabs [data-t='ingreso']"); await page.waitForTimeout(300);
    await page.click("[data-ing-menu='merc']"); await page.waitForTimeout(300);
    const nIds = await page.evaluate(()=>{ S.kilosReales=false; const fam=[["v","vasquetas"],["i","icepops"],["v","vasquetas"]]; for(let i=0;i<30;i++){ const f=fam[i%3]; const sb={id:9000+i,nombre:"Sabor de prueba "+(i+1),tipo:f[0],familia:f[1],categoria:"Frutales",minimo:0,peso:3.5,activo:"SI",cantidad_maestra:0,paises:"",orden:900+i}; S.sabores.push(sb); S.saboresPorId[sb.id]=sb } const ids=S.sabores.slice(-30).map(s=>s.id); S.cart.ingreso={}; ids.forEach((id,i)=>S.cart.ingreso[id]=2+i%5); S.remito="R-1"; renderApp(); return ids.length });
    ok(nIds>=25, tag+" hay 25+ sabores para cargar ("+nIds+")");
    await page.waitForSelector("#go"); await page.click("#go"); await page.waitForTimeout(400);
    const rect = async sel => page.$eval(sel, e=>{ const r=e.getBoundingClientRect(); return {t:r.top,b:r.bottom,h:r.height,l:r.left,r:r.right} });
    let bar = await rect("#bar");
    ok(bar.h < h*0.40, tag+" barra baja ("+Math.round(bar.h)+" de "+h+")");
    for (const id of ["#ok","#volver"]) { const r=await rect(id); ok(r.t>=0 && r.b<=h && r.r<=w+1, tag+" "+id+" dentro de la pantalla"); }
    ok(await page.$(".confChip")!==null, tag+" hay chips por rubro");
    ok(await page.$("#confDet")===null, tag+" detalle cerrado de entrada");
    await page.click("#confDetBtn"); await page.waitForTimeout(200);
    const filas = await page.$$eval("#confDet .confFila", e=>e.length);
    ok(filas===nIds, tag+" Ver detalle lista todos ("+filas+"/"+nIds+")");
    const d = await rect("#confDet"); ok(d.h <= Math.max(160,h*0.40)+2, tag+" detalle con alto máximo ("+Math.round(d.h)+")");
    for (const id of ["#ok","#volver"]) { const r=await rect(id); ok(r.t>=0 && r.b<=h, tag+" "+id+" visible con detalle abierto"); }
    await page.click("#confDetBtn"); await page.waitForTimeout(200);
    ok(await page.$("#confDet")===null, tag+" Ocultar cierra el detalle");
    await page.click("#volver"); await page.waitForTimeout(300);
    ok(await page.$("#confDetBtn")===null, tag+" al volver no queda el botón de detalle");
    // —— Salida: el detalle sigue en la página
    await page.evaluate(()=>{ S.cart.ingreso={}; S.remito=""; renderApp() });
    await page.click("#tabs [data-t='salida']"); await page.waitForTimeout(300);
    await page.click("[data-sal-menu='comun']").catch(()=>{}); await page.waitForTimeout(200);
    await page.evaluate(()=>{ const ids=S.sabores.slice(-30).map(s=>s.id); S.cart.salida={}; ids.forEach(id=>S.cart.salida[id]=1); S.pesos.salida={}; renderApp() });
    await page.waitForSelector("#go"); await page.click("#go"); await page.waitForTimeout(500);
    ok(await page.$(".revProd")!==null, tag+" Salida: el detalle está en la página");
    ok(await page.$("#confDetBtn")===null, tag+" Salida: sin «Ver detalle» en la barra");
    bar = await rect("#bar"); ok(bar.h < h*0.40, tag+" Salida: barra baja ("+Math.round(bar.h)+")");
    const r2=await rect("#volver"); ok(r2.t>=0 && r2.b<=h, tag+" Salida: botones visibles");
    // Lo último de la página no queda tapado por la barra: al llegar al final se puede tocar
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight)); await page.waitForTimeout(250);
    const tapado = await page.evaluate(()=>{ const bar=document.getElementById("bar").getBoundingClientRect(); const els=[...document.querySelectorAll(".revProd,.revGrupo")]; const u=els[els.length-1]; if(!u) return null; return Math.round(u.getBoundingClientRect().bottom-bar.top) });
    ok(tapado!==null && tapado<=1, tag+" Salida: lo último de la lista queda arriba de la barra (solape "+tapado+" px)");
    // Igual en Ingreso con el detalle abierto
    await page.screenshot({path:"barra-confirmar-"+w+".png"});
    await page.close();
  }
  console.log("errores:",err.length?err:"ninguno"); console.log(fallos.length||err.length?"FALLAS":"TODO OK"); await b.close();
})();
