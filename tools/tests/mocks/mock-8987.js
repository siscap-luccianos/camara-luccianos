// Simulador de Chile: Parque Arauco, Alto Las Condes y la Planta (depósito) con traslados.
const http=require("http"),fs=require("fs"),path=require("path");
const ROOT=path.join(__dirname,"..","..","..");
const sabores=[{id:"5",nombre:"Pistacchio",tipo:"v",familia:"vasquetas",categoria:"Cremas",minimo:6,orden:5,peso:3.1,cantidad_maestra:0},{id:"17",nombre:"Dulce de leche",tipo:"v",familia:"vasquetas",categoria:"Cremas",minimo:6,orden:17,peso:3.1,cantidad_maestra:0},{id:"19",nombre:"Frambuesa",tipo:"v",familia:"vasquetas",categoria:"Frutales",minimo:6,orden:19,peso:3.1,cantidad_maestra:0}];
const locales=[{nombre:"Parque Arauco",grupo:"Franquicias",pais:"Chile"},{nombre:"Alto Las Condes",grupo:"Franquicias",pais:"Chile"},{nombre:"Planta",grupo:"Franquicias",pais:"Chile",deposito:true},{nombre:"Operaciones",grupo:"Gestion",pais:"",operaciones:true,clave:"op2024"}];
const emps={"21":{id:"21",nombre:"Franquiciado Chile",rol:"encargado",local:"Alto Las Condes",locales:["Alto Las Condes","Parque Arauco","Planta"],tienePin:true},"22":{id:"22",nombre:"Resp Parque Arauco",rol:"encargado",local:"Parque Arauco",locales:["Parque Arauco","Planta"],tienePin:true},"23":{id:"23",nombre:"Resp Alto",rol:"encargado",local:"Alto Las Condes",locales:["Alto Las Condes"],tienePin:true}};
const db={n:1,regs:[],traslados:[]};
const T0=Date.now()-86400000;
db.regs.push({id:"1",tipo:"ingreso",subtipo:"",local:"Planta",empleadoId:"21",empleado:"Franquiciado Chile",items:{"5":40,"17":30,"19":24},kilos:{},pesos:{},total:94,ts:T0});
const stk=(l)=>{const s={};db.regs.filter(r=>r.local===l&&!r.anulado_ts).forEach(r=>Object.keys(r.items||{}).forEach(id=>{s[id]=(s[id]||0)+(r.tipo==="ingreso"?1:-1)*(+r.items[id])}));return s};
const pub=t=>({id:t.id,origen:t.origen,destino:t.destino,estado:t.estado,items:t.items,enviadoPor:t.enviadoPor,enviadoTs:t.enviadoTs,recibidos:t.recibidos||{},recibidoPor:t.recibidoPor||"",recibidoTs:t.recibidoTs||0,dif:t.dif||{},difEstado:t.difEstado||"",difMotivo:t.difMotivo||""});
const mover=(local,tipo,items,motivo,emp)=>{const r={id:String(100+db.regs.length),tipo,subtipo:"transferencia",local,empleadoId:emp.id,empleado:emp.nombre,items,kilos:{},pesos:{},total:Object.values(items).reduce((a,b)=>a+b,0),motivo,ts:Date.now()};db.regs.push(r);return r};
function resp(b){
  const a=b.accion; const emp=emps[String((b.token||"").replace("tk",""))]||emps["21"];
  if(a==="localesActivos") return {ok:true,locales:locales.map(x=>({nombre:x.nombre,grupo:x.grupo,pais:x.pais,tieneClave:!!x.clave,esGestion:!!x.operaciones,deposito:!!x.deposito,controlEquipos:false}))};
  if(a==="empleadosLocal") return {ok:true,empleados:Object.values(emps).filter(e=>e.local===b.local)};
  if(a==="login"){ const e=emps[String(b.empleadoId)]; if(!e) return {ok:false,error:"Empleado inexistente."}; if(b.pin!=="1234") return {ok:false,error:"PIN incorrecto."}; return {ok:true,token:"tk"+e.id,empleado:e}; }
  if(a==="datos"){ const l=locales.find(x=>x.nombre===b.local)||{}; if(!emp.locales.includes(b.local)) return {ok:false,error:"No tenés acceso a ese local."};
    const tr=db.traslados.filter(t=>(t.origen===b.local||t.destino===b.local)&&(t.estado==="pendiente"||t.difEstado==="abierta")).map(pub);
    return {ok:true,registros:db.regs.filter(r=>r.local===b.local),stock:null,sabores,excluidos:[],pais:"Chile",fueraDePais:[],produccion:false,produccionRubros:[],produccionSabores:[],ventaDia:false,controlEquipos:false,stockValorizado:false,deposito:!!l.deposito,traslados:tr}; }
  if(a==="trasladoEnviar"){ const st=stk(b.origen); for(const id of Object.keys(b.items)) if((st[id]||0)<b.items[id]) return {ok:false,error:"No hay stock suficiente."};
    const r=mover(b.origen,"salida",b.items,"Traslado a "+b.destino,emp); const t={id:String(db.n++),origen:b.origen,destino:b.destino,items:b.items,estado:"pendiente",enviadoPor:emp.nombre,enviadoTs:Date.now(),regSalida:r.id}; db.traslados.push(t); return {ok:true,id:t.id}; }
  if(a==="trasladoRecibir"){ const t=db.traslados.find(x=>x.id===String(b.trasladoId)); if(!t||t.estado!=="pendiente") return {ok:false,error:"Ya no está pendiente."}; const rec={},dif={}; Object.keys(t.items).forEach(id=>{const q=+b.recibidos[id]||0; if(q>t.items[id]) return; if(q>0) rec[id]=q; if(t.items[id]-q>0) dif[id]=t.items[id]-q});
    if(Object.keys(rec).length) mover(t.destino,"ingreso",rec,"Traslado de "+t.origen,emp); Object.assign(t,{estado:"recibido",recibidos:rec,dif,difEstado:Object.keys(dif).length?"abierta":"",recibidoPor:emp.nombre,recibidoTs:Date.now()}); return {ok:true,diferencia:Object.values(dif).reduce((x,y)=>x+y,0)}; }
  if(a==="trasladoCancelar"){ const t=db.traslados.find(x=>x.id===String(b.trasladoId)); if(!t||t.estado!=="pendiente") return {ok:false,error:"No se puede cancelar."}; db.regs.find(r=>r.id===t.regSalida).anulado_ts=Date.now(); t.estado="cancelado"; return {ok:true}; }
  if(a==="trasladoDiferencia"){ const t=db.traslados.find(x=>x.id===String(b.trasladoId)); if(!t||t.difEstado!=="abierta") return {ok:false,error:"Ya está resuelta."}; if(b.resolucion==="devolver") mover(t.origen,"ingreso",t.dif,"Diferencia devuelta",emp); t.difEstado=b.resolucion==="devolver"?"devuelta":"baja"; t.difMotivo=b.motivo; return {ok:true}; }
  if(a==="traslados"){ const lg=emp.locales; return {ok:true,traslados:db.traslados.filter(t=>t.origen===b.local||t.destino===b.local).map(pub),resumen:lg.length>1?lg.map(l=>({local:l,deposito:l==="Planta",unidades:Object.values(stk(l)).reduce((x,y)=>x+Math.max(0,y),0),enCamino:db.traslados.filter(t=>t.estado==="pendiente"&&t.origen===l).reduce((x,t)=>x+Object.values(t.items).reduce((p,q)=>p+q,0),0),rubros:{vasquetas:Object.values(stk(l)).reduce((x,y)=>x+Math.max(0,y),0)},pendientes:db.traslados.filter(t=>t.estado==="pendiente"&&t.origen===l).map(t=>({destino:t.destino,unidades:Object.values(t.items).reduce((p,q)=>p+q,0),ts:t.enviado_ts||Date.now()-2*86400000}))})):undefined}; }
  if(a==="registrar"){ db.regs.push({id:String(100+db.regs.length),tipo:b.tipo,subtipo:b.subtipo||"",local:b.local,empleadoId:emp.id,empleado:emp.nombre,items:b.items,kilos:{},pesos:{},total:0,ts:Date.now()}); return {ok:true,id:"x"}; }
  return {ok:true,sabores:[],empleados:[],locales:[]};
}
const MIME={".html":"text/html",".js":"text/javascript",".jpg":"image/jpeg",".png":"image/png",".json":"application/json",".wasm":"application/wasm"};
http.createServer((q,r)=>{
  if(q.method==="POST"){let d="";q.on("data",c=>d+=c);q.on("end",()=>{let b={};try{b=JSON.parse(d)}catch(e){}const o=resp(b);o.backendVersion="1.139.0";r.setHeader("Content-Type","application/json");r.end(JSON.stringify(o))});return}
  let p=q.url.split("?")[0];if(p.endsWith("/"))p+="index.html";const f=path.join(ROOT,p);
  fs.readFile(f,(e,x)=>{if(e){r.statusCode=404;r.end("no");return}r.setHeader("Content-Type",MIME[path.extname(f)]||"application/octet-stream");if(p.endsWith("/index.html"))x=Buffer.from(x.toString().replace(/const API_URL = "[^"]+"/,'const API_URL = "/exec"'));r.end(x)});
}).listen(8987,()=>console.log("up87"));
