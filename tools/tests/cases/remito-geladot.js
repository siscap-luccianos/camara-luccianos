// Lector de remitos: renglones de GELADOT'S (cajas -> gramos) en la pantalla de revisión y carga al carrito de Ingreso.
const { chromium } = require("playwright");
let f=0; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA ")+m); if(!c) f++};
(async()=>{
  const b=await chromium.launch(); const page=await (await b.newContext({viewport:{width:390,height:900}})).newPage();
  const err=[]; page.on("pageerror",e=>err.push(e.message)); page.on("console",m=>{if(m.type()==="error"&&!/ERR_|404|Failed to load/.test(m.text())) err.push(m.text())});
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal","Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave","op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if(await page.waitForSelector("[data-tecla]",{timeout:900}).catch(()=>null)){ for(const d of "1234") await page.click('[data-tecla="'+d+'"]') }
  await page.waitForSelector("header"); await page.waitForTimeout(400);
  await page.fill("#local","Local prueba"); await page.press("#local","Enter"); await page.waitForTimeout(1200);
  await page.click("#tabs [data-t='ingreso']"); await page.waitForTimeout(300); await page.click("[data-ing-menu='merc']"); await page.waitForTimeout(200);
  await page.evaluate(()=>{
    const g=(id,nom,b)=>({nombreDetectado:"GELADOT´S - "+nom+" - GELADOT´S",bultos:b,cantidad:b*2500,saborId:id,nombreSabor:S.saboresPorId[id].nombre,confianza:"alta",kilos:null});
    S.lectorRemito={items:[g("194","FRUTILLA",1),g("195","KING BIANCO",3),{nombreDetectado:"GELADOT´S - OTRO - GELADOT´S",bultos:1,cantidad:1,saborId:null,nombreSabor:null,confianza:"sin_match"}],remitos:["00079-00030438"],fotoUrls:[],paginasLeidas:1,paso:"revision",bultosLeidosSabores:0,bultosLeidosBaldes:0,bultosLeidosPalitos:0,bultosLeidosGeladot:5};
    renderApp();
  });
  await page.waitForTimeout(200);
  const html=await page.innerText("#app");
  ok(/Geladot's/.test(html),"hay un grupo «Geladot's»");
  ok(await page.$$eval("p.sec",e=>e.map(x=>x.textContent.trim())).then(l=>l.indexOf("Geladot's")>=0&&l.indexOf("Sin identificar (1)")>=0&&l.indexOf("Sin identificar (1)")<l.indexOf("Geladot's")),"«Sin identificar» arriba y «Geladot's» como grupo propio");
  ok(/2\.500 g · 1 caja = 2\.500 g/.test(html),"muestra 2.500 g con la nota 1 caja = 2.500 g");
  ok(/7\.500 g · 1 caja = 2\.500 g/.test(html),"3 cajas = 7.500 g");
  ok(/1 unidades en total \+ 10\.000 g de Geladot/.test(html),"el resumen no mezcla gramos con unidades");
  const q=await page.$$eval("input[data-remito-qty]",e=>e.map(x=>x.value));
  ok(q.join()==="1,2500,7500","cantidades en gramos en los campos ("+q+")");
  // elegir a mano el sabor del renglón sin identificar: 1 caja -> 2500 g
  await page.selectOption("[data-remito-elegir='2']","195"); await page.waitForTimeout(150);
  ok(await page.evaluate(()=>S.lectorRemito.items[2].cantidad)===2500,"elegir a mano un Geladot recalcula bultos × 2500");
  await page.click("#remitoCargar"); await page.waitForTimeout(300);
  const cart=await page.evaluate(()=>JSON.stringify(S.cart.ingreso));
  ok(cart===JSON.stringify({"194":2500,"195":10000}),"carrito de ingreso en gramos: "+cart);
  ok(err.length===0,"sin errores de consola"+(err.length?": "+err.join("|"):""));
  console.log(f?f+" FALLAS":"TODO OK"); await b.close(); process.exit(f?1:0);
})();
