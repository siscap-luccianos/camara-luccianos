// Simulador de Chile con INSUMOS SECOS: Parque Arauco y la Planta llevan insumos; "Local Sin" no.
const http=require("http"),fs=require("fs"),path=require("path");
const ROOT=path.join(__dirname,"..","..","..");
const sabores=[{id:"5",nombre:"Pistacchio",tipo:"v",familia:"vasquetas",categoria:"Cremas",minimo:6,orden:5,peso:3.1,cantidad_maestra:0}];
const INS=[{id:"301",nombre:"Bolsa PYA chica",categoria:"Bolsas",caja:1000,orden:2},{id:"302",nombre:"Bolsa PYA grande",categoria:"Bolsas",caja:500,orden:3},{id:"303",nombre:"Bolsa térmica p/2 Ice Pop",categoria:"Térmicos y potes",caja:0,orden:4},{id:"304",nombre:"Cucuruchos",categoria:"Cucuruchos",caja:300,orden:5},{id:"305",nombre:"Vaso 8 oz",categoria:"Vasos y tapas",caja:50,orden:6}];
const locales=[{nombre:"Parque Arauco",grupo:"Franquicias",pais:"Chile",insumos:true},{nombre:"Planta",grupo:"Franquicias",pais:"Chile",deposito:true,insumos:true},{nombre:"Local Sin",grupo:"Franquicias",pais:"Chile"},{nombre:"Local Dos",grupo:"Franquicias",pais:"Chile",insumos:true},{nombre:"Operaciones",grupo:"Gestion",pais:"",operaciones:true}];
const emps={"21":{id:"21",nombre:"Franquiciado Chile",rol:"encargado",local:"Parque Arauco",locales:["Parque Arauco","Planta"],tienePin:true},"22":{id:"22",nombre:"Resp Sin",rol:"encargado",local:"Local Sin",locales:["Local Sin"],tienePin:true},"24":{id:"24",nombre:"Resp Dos",rol:"encargado",local:"Local Dos",locales:["Local Dos"],tienePin:true},"23":{id:"23",nombre:"Colab PA",rol:"colaborador",local:"Parque Arauco",locales:["Parque Arauco"],tienePin:true}};
const db={n:1,regs:[],conteos:[],traslados:[]};
const R2=n=>Math.round(n*100)/100;
function insumosDe(local){
  const l=locales.find(x=>x.nombre===local); if(!l||!l.insumos) return null;
  const todos=db.conteos.filter(c=>c.local===local).sort((a,b)=>b.ts-a.ts), conteos=todos.filter(c=>c.tipo!=="base");
  const ult={}; todos.forEach(c=>Object.keys(c.cajas).forEach(id=>{ if(!ult[id]) ult[id]={ts:c.ts,cajas:c.cajas[id],base:c.tipo==="base"} }));
  const ing={},sal={},ing1={},ingTodos={};
  db.regs.filter(r=>r.local===local&&!r.anulado_ts).forEach(r=>Object.keys(r.items||{}).forEach(id=>{ if(!INS.find(i=>i.id===id)) return; if(r.tipo==="ingreso") ingTodos[id]=(ingTodos[id]||0)+r.items[id]; if(ult[id]&&r.ts<=ult[id].ts) return; if(r.tipo==="ingreso"){ ing[id]=(ing[id]||0)+r.items[id]; if(!ing1[id]||r.ts<ing1[id]) ing1[id]=r.ts } else sal[id]=(sal[id]||0)+r.items[id] }));
  const stock={}; INS.forEach(i=>stock[i.id]=R2((ult[i.id]?ult[i.id].cajas:0)+(ing[i.id]||0)-(sal[i.id]||0)));
  const cargas=todos.filter(c=>c.tipo==="base").map(c=>({id:c.id,ts:c.ts,empleado:c.empleado,items:c.items,cajas:c.cajas,corregidoPor:c.corregidoPor||"",corregidoTs:c.corregidoTs||0}));
  return {lista:INS,stock,ing,sal,ult,ing1,ingTodos,cargas,puedeCorregir:!l.deposito&&!conteos.length&&cargas.length>0,conteos:conteos.slice(0,12),deposito:!!l.deposito,ultimoTs:conteos.length?conteos[0].ts:0};
}
function resp(b){
  const a=b.accion; const emp=emps[String((b.token||"").replace("tk",""))]||emps["21"];
  if(a==="localesActivos") return {ok:true,locales:locales.map(x=>({nombre:x.nombre,grupo:x.grupo,pais:x.pais,tieneClave:false,esGestion:!!x.operaciones,deposito:!!x.deposito,controlEquipos:false}))};
  if(a==="empleadosLocal") return {ok:true,empleados:Object.values(emps).filter(e=>e.local===b.local)};
  if(a==="login"){ const e=emps[String(b.empleadoId)]; if(!e) return {ok:false,error:"Empleado inexistente."}; if(b.pin!=="1234") return {ok:false,error:"PIN incorrecto."}; return {ok:true,token:"tk"+e.id,empleado:e}; }
  if(a==="datos"){ const l=locales.find(x=>x.nombre===b.local)||{}; if(!emp.locales.includes(b.local)) return {ok:false,error:"No tenés acceso a ese local."};
    const ins=emp.rol==="colaborador"?null:insumosDe(b.local);
    return {ok:true,registros:db.regs.filter(r=>r.local===b.local),stock:null,sabores,insumos:ins,excluidos:[],pais:"Chile",fueraDePais:[],produccion:false,produccionRubros:[],produccionSabores:[],ventaDia:false,controlEquipos:false,stockValorizado:false,deposito:!!l.deposito,traslados:db.traslados.filter(t=>t.origen===b.local||t.destino===b.local),trasladoCon:[],verStockDe:[],rol:emp.rol}; }
  if(a==="conteoInsumos"){ const l=locales.find(x=>x.nombre===b.local); if(!l||!l.insumos) return {ok:false,error:"Este local no lleva insumos secos."}; if(emp.rol==="colaborador") return {ok:false,error:"El conteo de insumos lo hace un responsable."};
    const info=insumosDe(b.local), now=Date.now(), cajas={}, cmp={}, items={};
    for(const id of Object.keys(b.items)){ const it=b.items[id]; const ins=INS.find(x=>x.id===id); const n=(l.deposito||!(ins&&ins.caja>0))?0:it.n; items[id]={c:it.c,n}; cajas[id]=R2(it.c+n);
      const u=info.ult[id], ing=info.ing[id]||0, sal=info.sal[id]||0, arr=!u&&ing>0, hab=u?u.cajas:(arr?0:null), deb=hab===null?null:R2(hab+ing-sal), cons=deb===null?null:R2(deb-cajas[id]), desde=u?u.ts:(arr?info.ing1[id]:0);
      cmp[id]={hab,ing,sal,deb,con:cajas[id],cons,dias:desde?Math.max(1,Math.round((now-desde)/864e5)):0,neg:cons!==null&&cons<0,desde}; if(arr) cmp[id].ini=true; if(u&&u.base) cmp[id].base=true; }
    const c={id:String(db.n++),local:b.local,ts:now,empleado:emp.nombre,items,cajas,cmp,dias:info.ultimoTs?Math.max(1,Math.round((now-info.ultimoTs)/864e5)):0}; db.conteos.push(c); return {ok:true,id:c.id,ts:now,cmp}; }
  if(a==="ingresoInsumos"){ const l=locales.find(x=>x.nombre===b.local); if(!l||!l.insumos) return {ok:false,error:"Este local no lleva insumos secos."};
    const ab=b.abiertas||{}, info=insumosDe(b.local), ts=Date.now();
    for(const id of Object.keys(ab)){ if(info.ult[id]||info.ingTodos[id]) return {ok:false,error:"La carga inicial solo vale la primera vez."} }
    if(Object.keys(b.items).length) db.regs.push({id:String(100+db.regs.length),tipo:"ingreso",subtipo:"insumos",local:b.local,empleadoId:emp.id,empleado:emp.nombre,items:b.items,remito:b.remito,kilos:{},pesos:{},total:Object.values(b.items).reduce((a,x)=>a+x,0),ts});
    if(Object.keys(ab).length){ const items={},cajas={}; Object.keys(ab).forEach(id=>{ const c=b.items[id]||0; items[id]={c,n:ab[id]}; cajas[id]=R2(c+ab[id]) }); db.conteos.push({id:String(db.n++),local:b.local,ts,empleado:emp.nombre,items,cajas,cmp:{},dias:0,tipo:"base"}) }
    return {ok:true,id:"x"}; }
  if(a==="corregirCargaInicial"){ const l=locales.find(x=>x.nombre===b.local); if(!l||!l.insumos) return {ok:false,error:"Este local no lleva insumos secos."}; if(emp.rol==="colaborador") return {ok:false,error:"La carga inicial la corrige un responsable."};
    const info=insumosDe(b.local); if(!info.cargas.length||!info.puedeCorregir) return {ok:false,error:"Ya hay un conteo de insumos: la carga inicial quedó fija."};
    const cg=db.conteos.find(c=>c.id===String(b.cargaId)&&c.local===b.local&&c.tipo==="base"); if(!cg) return {ok:false,error:"No se encontró esa carga inicial."};
    for(const id of Object.keys(b.items)){ if(!cg.items[id]) return {ok:false,error:"Ese insumo no figura en la carga inicial."}; const it=b.items[id]; cg.items[id]={c:it.c,n:it.n}; cg.cajas[id]=R2(it.c+it.n);
      const rg=db.regs.find(r=>r.local===b.local&&r.subtipo==="insumos"&&r.ts===cg.ts&&!r.anulado_ts); if(rg){ if(it.c>0) rg.items[id]=it.c; else delete rg.items[id]; rg.total=Object.values(rg.items).reduce((a,x)=>a+x,0) } else if(it.c>0) db.regs.push({id:String(100+db.regs.length),tipo:"ingreso",subtipo:"insumos",local:b.local,empleadoId:emp.id,empleado:emp.nombre,items:{[id]:it.c},remito:"",kilos:{},pesos:{},total:it.c,ts:cg.ts}) }
    cg.corregidoPor=emp.nombre; cg.corregidoTs=Date.now(); return {ok:true,id:cg.id}; }
  if(a==="trasladoEnviar"){ const st=insumosDe(b.origen).stock; for(const id of Object.keys(b.items)) if((st[id]||0)<b.items[id]) return {ok:false,error:"No hay stock suficiente."};
    db.regs.push({id:String(100+db.regs.length),tipo:"salida",subtipo:"transferencia",local:b.origen,empleadoId:emp.id,empleado:emp.nombre,items:b.items,kilos:{},pesos:{},total:0,motivo:"Traslado a "+b.destino,ts:Date.now()}); const id=String(db.traslados.length+1); db.traslados.push({id,origen:b.origen,destino:b.destino,estado:"pendiente",items:b.items,enviadoPor:emp.nombre,enviadoTs:Date.now(),recibidos:{},dif:{},difEstado:""}); return {ok:true,id}; }
  if(a==="trasladoRecibir"){ const t=db.traslados.find(x=>x.id===String(b.trasladoId)); if(!t) return {ok:false,error:"No se encontró el traslado."}; const rec={},dif={};
    Object.keys(t.items).forEach(id=>{ const q=b.recibidos[id]!=null?b.recibidos[id]:0; if(q>0) rec[id]=q; if(t.items[id]-q>0) dif[id]=t.items[id]-q });
    if(Object.keys(rec).length) db.regs.push({id:String(100+db.regs.length),tipo:"ingreso",subtipo:"transferencia",local:t.destino,empleadoId:emp.id,empleado:emp.nombre,items:rec,kilos:{},pesos:{},total:0,motivo:"Traslado de "+t.origen,ts:Date.now()});
    Object.assign(t,{estado:"recibido",recibidos:rec,dif,difEstado:Object.keys(dif).length?"abierta":"",recibidoTs:Date.now()}); return {ok:true,id:t.id,diferencia:Object.keys(dif).length}; }
  if(a==="traslados") return {ok:true,traslados:[],resumen:[]};
  return {ok:true,sabores:[],empleados:[],locales:[]};
}
const MIME={".html":"text/html",".js":"text/javascript",".jpg":"image/jpeg",".png":"image/png",".json":"application/json",".wasm":"application/wasm"};
// para el test: poder fijar conteos/ingresos con fecha pasada
http.createServer((q,r)=>{
  if(q.method==="POST"){let d="";q.on("data",c=>d+=c);q.on("end",()=>{let b={};try{b=JSON.parse(d)}catch(e){}
    if(b.accion==="__retroceder"){ db.conteos.forEach(c=>c.ts-=b.dias*864e5); db.regs.forEach(x=>x.ts-=b.dias*864e5); r.setHeader("Content-Type","application/json"); return r.end('{"ok":true}') }
    const o=resp(b);o.backendVersion="1.151.0";r.setHeader("Content-Type","application/json");r.end(JSON.stringify(o))});return}
  let p=q.url.split("?")[0];if(p.endsWith("/"))p+="index.html";const f=path.join(ROOT,p);
  fs.readFile(f,(e,x)=>{if(e){r.statusCode=404;r.end("no");return}r.setHeader("Content-Type",MIME[path.extname(f)]||"application/octet-stream");if(p.endsWith("/index.html"))x=Buffer.from(x.toString().replace(/const API_URL = "[^"]+"/,'const API_URL = "/exec"'));r.end(x)});
}).listen(8986,()=>console.log("up86"));
