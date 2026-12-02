// Code.gs: reabrirConteoInicial() — supervisión reabre el conteo inicial; mientras la solicitud esté pendiente el responsable puede contar la cámara y guardar otro inicial.
const vm=require("vm"),fs=require("fs");
const sb={console,Date,Math,JSON,String,Number,Array,Object,isFinite,
 CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})},
 PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},
 SpreadsheetApp:{flush(){},getActiveSpreadsheet:()=>({getSheetByName:()=>({}),insertSheet:()=>({getRange:()=>({setValues:()=>({setFontWeight:()=>({setBackground:()=>({setFontColor(){}})})})}),setFrozenRows(){}})})},
 LockService:{getScriptLock:()=>({tryLock(){},releaseLock(){}})},Utilities:{formatDate:(d,tz,f)=>new Date(d.getTime()-3*3600e3).toISOString().slice(0,f==="yyyy-MM"?7:10)}};
vm.createContext(sb); vm.runInContext(fs.readFileSync(require("path").join(__dirname,"..","..","..","apps-script/Code.gs"),"utf8"),sb);
const locales=[{nombre:"Obelisco CABA",operaciones:"NO"}];
let pedidos=[], audit=[], inv=[{id:"4",local:"Obelisco CABA",tipo:"final",ts:Date.now()-3600e3}];
sb._hojaPedidosConteo=()=>({}); sb._hojaInventarios=()=>({});
sb._leerCrudo=h=>h==="Locales"?locales:h==="PedidosConteo"?pedidos:h==="Inventarios"?inv:[];
sb._escribirCrudo=(h,o)=>{ if(h==="PedidosConteo"){ const x=Object.assign({id:String(pedidos.length+1)},o); pedidos.push(x); return x } return {id:"1"} };
sb._auditar=(...a)=>audit.push(a); sb._candadoActivo=()=>true;
sb._exigirPinAdmin=(e,pin)=>pin==="1234"?null:{ok:false,error:"PIN incorrecto"};
const run=c=>vm.runInContext(c,sb);
let f=0; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA")+" "+m); if(!c)f++};
sb.emp={id:"5",nombre:"Resp",rol:"encargado"};
let r=run(`reabrirConteoInicial("Obelisco CABA","1234","x",emp)`); ok(!r.ok&&/supervisi/i.test(r.error),"un encargado no puede reabrir");
ok(run(`_conteoSueltoBloqueado("Obelisco CABA",emp)`)===true,"sin solicitud, la cámara sigue bloqueada para el responsable (hay un cierre)");
sb.sup={id:"1",nombre:"Gabi",rol:"admin"};
r=run(`reabrirConteoInicial("Obelisco CABA","1234","",sup)`); ok(!r.ok,"pide el motivo");
r=run(`reabrirConteoInicial("Obelisco CABA","9999","error de carga",sup)`); ok(!r.ok&&/PIN/.test(r.error),"pide el PIN correcto");
r=run(`reabrirConteoInicial("Obelisco CABA","1234","error de carga",sup)`);
ok(r.ok&&r.pedido&&r.pedido.tipo==="inicial"&&r.pedido.reabre===true,"el admin reabre: "+JSON.stringify(r.pedido));
ok(pedidos.length===1&&pedidos[0].reabre==="SI"&&pedidos[0].motivo==="error de carga","queda la solicitud con la marca y el motivo");
ok(audit.some(a=>a[0]==="reabrir_conteo_inicial"),"queda en la bitácora");
ok(run(`_conteoSueltoBloqueado("Obelisco CABA",emp)`)===false,"con la solicitud pendiente el responsable puede contar la cámara");
ok(run(`_pedidoInicialPendiente("Obelisco CABA")`)===true,"hay solicitud de inicial pendiente (el hub abre Cámara y Local)");
r=run(`reabrirConteoInicial("Obelisco CABA","1234","otra vez",sup)`); ok(r.ok&&r.repetido&&pedidos.length===1,"reabrir dos veces no duplica la solicitud");
pedidos[0].estado="hecho";
ok(run(`_conteoSueltoBloqueado("Obelisco CABA",emp)`)===true,"al guardarse el conteo se cierra solo: la cámara vuelve a bloquearse");
pedidos.push({id:"2",local:"Obelisco CABA",estado:"pendiente",tipo:"parcial"});
r=run(`reabrirConteoInicial("Obelisco CABA","1234","motivo largo",sup)`); ok(!r.ok&&/Ya hay una solicitud/.test(r.error||""),"con otra solicitud pendiente avisa: "+JSON.stringify(r));
console.log("FALLAS "+f); process.exit(f?1:0);
