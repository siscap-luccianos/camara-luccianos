// Geladot (tipo "g", gramos): pill, stock en cajas + gramos, pad de gramos en Salida y Desperdicio, ayuda, recarga.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const err = []; page.on("pageerror", e => err.push("pageerror " + e.message)); page.on("console", m => { if (m.type() === "error" && !/Failed to load|ERR_|fonts/.test(m.text())) err.push(m.text()) });
  let fallas = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FALLA") + " " + m); if (!c) fallas++ };
  await page.goto("http://localhost:8999/"); await page.waitForSelector("#authLocal");
  await page.fill("#authLocal", "Operaciones"); await page.click("#authLocalOk");
  await page.fill("#authClave", "op2024"); await page.click("#authClaveOk");
  await page.waitForSelector("[data-authemp]"); await page.click("[data-authemp]"); if (await page.waitForSelector("[data-tecla]", { timeout: 900 }).catch(() => null)) { for (const d of "1234") await page.click('[data-tecla="' + d + '"]') }
  await page.waitForSelector("header"); await page.waitForTimeout(300);
  await page.fill("#local", "Local prueba"); await page.press("#local", "Enter"); await page.waitForTimeout(1500);
  // Historial › Salidas por sabor con mezcla de rubros: Geladot's en su bloque, abreviado en kilos, sin mezclar con unidades
  const r=await page.evaluate(()=>{
    const v=S.sabores.find(x=>x.tipo==="v"&&x.familia!=="chocolateria"), i=S.sabores.find(x=>x.familia==="icepops"&&x.tipo!=="g"), g=S.sabores.filter(x=>x.tipo==="g");
    const ts=Date.now()-3600*1000, it={}; it[v.id]=3; it[i.id]=7; it[g[0].id]=2500; if(g[1]) it[g[1].id]=1250;
    S.regs=(S.regs||[]).concat([{id:"t1",tipo:"salida",local:S.local,items:it,ts,empleado:"x",empleadoId:1}]);
    S.tab="historial"; S.categoriaHist="todas"; S.rangoHist="d7"; renderApp(); return {v:v.nombre,g:g[0].nombre};
  });
  await page.waitForTimeout(400);
  const t=(await page.innerText("main")).replace(/\s+/g," ");
  ok(/GELADOT.?S/i.test(t) && /en kilos/i.test(t), "Historial: bloque de Geladot's «en kilos»");
  ok(/Total unidades/.test(t), "Historial: renglón «Total unidades»");
  ok(/Total Geladot.s \(kg\)/.test(t), "Historial: renglón «Total Geladot's (kg)»");
  const celdas=(await page.$$eval(".tbl table tbody tr:not(.grpFila) td",e=>e.map(x=>x.innerText.trim()))).join("|");
  ok(/\d,\d+ kg/.test(celdas) && !/2\.500|2500/.test(celdas), "Geladot's abreviado en las celdas: 2,5 y no 2500");
  await page.evaluate(()=>{ S.rangoHist="s0"; renderApp() }); await page.waitForTimeout(300);
  const celS=(await page.$$eval(".tbl table tbody tr:not(.grpFila) td",e=>e.map(x=>x.innerText.trim()))).join("|");
  ok(/\d,\d+ kg/.test(celS) && !/2\.500|2500/.test(celS) && (await page.$$eval(".tbl table thead th",e=>e.length))>=10, "semana: días + Total + Kg, Geladot's en kilos");
  ok(await page.$$eval("tr.totalFila",e=>e.length)>=3, "hay subtotales y totales separados");
  ok(err.length===0, "sin errores de consola "+err.join("|"));
  await page.screenshot({path:"/tmp/hist-geladot.png",fullPage:false});
  await b.close(); process.exit(fallas?1:0);
})();
