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
  const info=await page.evaluate(()=>{ const s=S.sabores.find(x=>x.familia==="chocolateria"), v=S.sabores.find(x=>(x.tipo==="v")&&x.familia!=="chocolateria"); return {id:String(s.id), vid:String(v.id), st:stockMap()[s.id], vst:stockMap()[v.id]} });
  ok(info.st>0,"hay stock de cámara de chocolatería: "+info.st);
  // 1) sin inventario del local: solo la cámara
  let r=await page.evaluate(i=>({t:stockMap()[i.id],c:stockMapCamara()[i.id]}),info); ok(r.t===info.st&&r.c===info.st,"sin inventario: total = cámara");
  // 2) con inventario del local vigente: suma 20 a chocolatería y no toca helado
  r=await page.evaluate(i=>{ S.chocoLocal={ts:Date.now(),tipo:"inicial",items:{[i.id]:20,[i.vid]:50}}; return {t:stockMap()[i.id],c:stockMapCamara()[i.id],v:stockMap()[i.vid]} },info);
  ok(r.t===info.st+20,"con inventario del local el total suma 20: "+r.t);
  ok(r.c===info.st,"stockMapCamara no suma el local");
  ok(r.v===info.vst,"las vasquetas no suman el local");
  // 3) Registrar consumo: se puede cargar hasta el total (cámara + local) y no más
  await page.evaluate(()=>{ S.tab="salida"; S.salidaElegida=true; S.filtroFamilia="chocolateria"; renderApp() }); await page.waitForTimeout(200);
  await page.click("#irVentaDia2").catch(()=>{}); await page.waitForTimeout(400);
  const campo=`input[data-vd="${info.id}"]`;
  if(await page.$(campo)){
    await page.fill(campo,String(info.st+15)); await page.dispatchEvent(campo,"input"); await page.waitForTimeout(200);
    const v=await page.$eval(campo,e=>+e.value); ok(v===info.st+15,"deja cargar más que la cámara pero dentro del total: "+v);
    await page.fill(campo,String(info.st+999)); await page.dispatchEvent(campo,"input"); await page.waitForTimeout(200);
    const v2=await page.$eval(campo,e=>+e.value); ok(v2===info.st+20,"se frena en el total (cámara + local): "+v2);
  } else ok(false,"no se encontró el campo de Registrar consumo");
  // 4) inventario anterior a un conteo físico de la cámara: no suma doble
  r=await page.evaluate(i=>{ S.chocoLocal={ts:Date.now()-5000,tipo:"inicial",items:{[i.id]:20}}; S.stock=Object.assign({},S.stock,{ts:Date.now()}); return {t:stockMap()[i.id],c:stockMapCamara()[i.id]} },info);
  ok(r.t===r.c,"un conteo de la cámara posterior al inventario lo reemplaza: "+r.t+" = "+r.c);
  // 5) el historial no suma un inventario que todavía no existía
  r=await page.evaluate(i=>{ S.chocoLocal={ts:Date.now(),tipo:"inicial",items:{[i.id]:20}}; S.stock=Object.assign({},S.stock,{ts:Date.now()-60000}); return {antes:stockMapHasta(Date.now()-1000)[i.id],ahora:stockMap()[i.id]} },info);
  ok(r.ahora-r.antes===20,"stockMapHasta no suma un inventario posterior a ese momento");
  console.log("errores:",JSON.stringify(err)); if(err.length) f++;
  await b.close(); process.exit(f?1:0);
})();
