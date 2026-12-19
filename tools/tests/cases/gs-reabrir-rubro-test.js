// Code.gs 1.129.0: reabrirConteoInicial() — supervisión reabre por 24 h. El conteo inicial NO se modifica: la CÁMARA se ajusta por diferencia
// (conteoParcial marcado como reconteo) y el LOCAL se corrige en la misma fila de Inventarios (corregirInventarioLote). Cada parte se cierra sola.
const vm=require("vm"),fs=require("fs");
let NOW=Date.parse("2026-12-05T12:00:00-03:00"); class FDate extends Date{ static now(){ return NOW } }
const props={};
const sb={console,Date:FDate,Math,JSON,String,Number,Array,Object,isFinite,RegExp,
 CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})},
 PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]===undefined?null:props[k],setProperty:(k,v)=>{props[k]=String(v)},deleteProperty:k=>{delete props[k]}})},
 SpreadsheetApp:{flush(){},getActiveSpreadsheet:()=>({getSheetByName:()=>({}),insertSheet:()=>({getRange:()=>({setValues:()=>({setFontWeight:()=>({setBackground:()=>({setFontColor(){}})})})}),setFrozenRows(){}})})},
 LockService:{getScriptLock:()=>({tryLock(){},releaseLock(){}})},Utilities:{formatDate:(d,tz,f)=>new Date(d.getTime()-3*3600e3).toISOString().slice(0,f==="yyyy-MM"?7:10)}};
vm.createContext(sb); vm.runInContext(fs.readFileSync(require("path").join(__dirname,"..","..","..","apps-script/Code.gs"),"utf8"),sb);
const locales=[{nombre:"Obelisco CABA",operaciones:"NO",activo:"SI",kilos_reales:"SI"},{nombre:"Sin Baldes",operaciones:"NO",activo:"SI",lleva_baldes:"NO"}];
const sabores=[{id:"4",nombre:"Banana Split",tipo:"v",familia:"vasquetas",peso:"3,5"},{id:"5",nombre:"Cheesecake",tipo:"v",familia:"vasquetas",peso:"3"},{id:"49",nombre:"Frutilla icepop",tipo:"i",familia:"icepops"},{id:"117",nombre:"Alfajor",tipo:"c",familia:"chocolateria"}];
const T0=NOW-3600e3;
let inv=[{id:"4",local:"Obelisco CABA",tipo:"inicial",ts:T0,empleado:"Resp",items:'{"4":10}',camara:'{"4":{"u":5,"k":17.5},"49":{"u":10}}',cambios:"[]",desbloqueado_hasta:0}];
let pedidos=[], regs=[], audit=[], stock={"4":5,"5":0,"49":10,"117":0};
sb._hojaPedidosConteo=()=>({}); sb._hojaInventarios=()=>({});
sb._leerCrudo=h=>h==="Locales"?locales:h==="Sabores"?sabores:h==="PedidosConteo"?pedidos:h==="Inventarios"?inv:h==="Registros"?regs:[];
sb._escribirCrudo=(h,o)=>{ if(h==="Registros"){ const x=Object.assign({id:String(regs.length+1)},o); regs.push(x); return x } const x=Object.assign({id:String(pedidos.length+1)},o); pedidos.push(x); return x };
sb._actualizarCrudo=(h,id,c)=>{ const f=inv.filter(x=>x.id===String(id))[0]; Object.assign(f,c); return {ok:true} };
sb._leerUltimasFilas=()=>regs.slice(-50);
sb._stockActualLocal=()=>Object.assign({},stock);
sb._puedeVerLocal=()=>true;
sb._auditar=(...a)=>audit.push(a); sb._candadoActivo=()=>true;
sb._exigirPinAdmin=(e,pin)=>pin==="1234"?null:{ok:false,error:"PIN incorrecto"};
const run=c=>vm.runInContext(c,sb);
let f=0; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA")+" "+m); if(!c)f++};
sb.emp={id:"5",nombre:"Resp",rol:"encargado"}; sb.sup={id:"1",nombre:"Gabi",rol:"admin"};
sb.emp={id:"5",nombre:"Resp",rol:"encargado"}; sb.sup={id:"1",nombre:"Gabi",rol:"admin"};
let r=run(`reabrirConteoInicial("Obelisco CABA","1234","xyz",sup,undefined,"helados")`); ok(!r.ok&&/no existe/.test(r.error),"rubro inexistente rechazado "+JSON.stringify(r));
r=run(`reabrirConteoInicial("Sin Baldes","1234","xyz",sup,undefined,"baldes")`); ok(!r.ok&&/no lleva/i.test(r.error),"rubro apagado rechazado "+JSON.stringify(r));
r=run(`reabrirConteoInicial("Obelisco CABA","1234","faltó cargar",sup,undefined,"vasquetas")`);
ok(r.ok&&r.reapertura.camara.rubro==="vasquetas"&&r.reapertura.local.rubro==="vasquetas","reabre solo Vasquetas: el estado lleva el rubro en cámara y local");
ok(inv[0].desbloqueo_rubro==="vasquetas"&&JSON.parse(inv[0].desbloqueo)[0].rubro==="vasquetas"&&JSON.parse(inv[0].desbloqueo)[0].rea===1,"queda en desbloqueo_rubro y en el log");
ok(audit.some(a=>a[0]==="reabrir_conteo_inicial"&&/solo Vasquetas/.test(a[3])),"la auditoría dice «solo Vasquetas»");
stock={"4":5,"5":0,"49":10,"117":0};
r=run(`conteoParcial("c1","Obelisco CABA","icepops",{"49":12},emp,undefined,undefined,undefined,undefined,true)`); ok(!r.ok&&/solo de Vasquetas/.test(r.error),"cámara: otro rubro rechazado: "+r.error);
r=run(`conteoParcial("c2","Obelisco CABA","vasquetas",{"4":7},emp,{"4":24.5},{"4":7},undefined,undefined,true)`); ok(r.ok&&r.cambios===1,"cámara: vasquetas aceptado");
r=run(`corregirInventarioLote("Obelisco CABA","4",{"49":12},"",false,emp)`); ok(!r.ok&&/solo de Vasquetas/.test(r.error),"local: un producto de otro rubro rechazado: "+r.error);
r=run(`corregirInventarioLote("Obelisco CABA","4",{"4":12,"5":3},"",true,emp)`); ok(r.ok&&r.cambios===2,"local: vasquetas aceptado");
run(`cerrarReapertura("Obelisco CABA","todo",emp)`);
// multi rubro y sin rubro (como antes)
r=run(`reabrirConteoInicial("Obelisco CABA","1234","dos",sup,undefined,"icepops,vasquetas")`); ok(r.ok&&r.reapertura.camara.rubro==="vasquetas,icepops","varios rubros, normalizados y en orden");
r=run(`conteoParcial("c3","Obelisco CABA","icepops",{"49":12},emp,undefined,undefined,undefined,undefined,true)`); ok(r.ok,"con varios rubros, ambos entran");
r=run(`conteoParcial("c4","Obelisco CABA","chocolateria",{"117":3},emp,undefined,undefined,undefined,undefined,true)`); ok(!r.ok,"el que no está en la lista, no");
run(`cerrarReapertura("Obelisco CABA","todo",emp)`);
r=run(`reabrirConteoInicial("Obelisco CABA","1234","todo",sup)`); ok(r.ok&&!r.reapertura.camara.rubro&&!r.reapertura.local.rubro,"sin rubro: todo el local como antes");
r=run(`conteoParcial("c5","Obelisco CABA","icepops",{"49":14},emp,undefined,undefined,undefined,undefined,true)`); ok(r.ok,"sin rubro cualquier rubro entra");
r=run(`corregirInventarioLote("Obelisco CABA","4",{"117":2},"",true,emp)`); ok(r.ok,"sin rubro el local acepta cualquier producto");
// (1.147.0) cerrarConteoAbierto: supervisión cierra a mano, sin PIN
run(`cerrarReapertura("Obelisco CABA","todo",emp)`);
r=run(`cerrarConteoAbierto("Obelisco CABA","4",sup)`); ok(!r.ok&&/nada abierto/.test(r.error),"sin nada abierto rechaza: "+JSON.stringify(r));
run(`reabrirConteoInicial("Obelisco CABA","1234","abrir",sup,undefined,"vasquetas")`);
r=run(`cerrarConteoAbierto("Obelisco CABA","4",emp)`); ok(!r.ok&&/supervisi/i.test(r.error),"el responsable no puede cerrar");
ok(!!run(`_reaperturaEstado("Obelisco CABA")`),"sigue abierto tras el intento rechazado");
r=run(`cerrarConteoAbierto("Obelisco CABA","4",sup)`); ok(r.ok&&!r.reapertura,"supervisión cierra: queda cerrado "+JSON.stringify(r));
ok(inv[0].desbloqueado_hasta===0&&!props["camaraDesb:Obelisco CABA"],"cámara y local cerrados");
ok(audit.some(a=>a[0]==="cerrar_conteo_abierto"),"audita el cierre");
inv[0].desbloqueado_hasta=NOW+3600e3; inv[0].desbloqueo_rubro="vasquetas"; // habilitar reconteo (sin reapertura)
r=run(`cerrarConteoAbierto("Obelisco CABA","4",sup)`); ok(r.ok&&inv[0].desbloqueado_hasta===0,"cierra también un reconteo habilitado");
console.log(f?"FALLAS: "+f:"TODO OK"); process.exit(f?1:0);
