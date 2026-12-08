// Code.gs 1.130.0: con kilos_reales=SI los BALDES van en kilos también en Salida, Desperdicio, Ingreso, Devolución y remito (no solo en los conteos).
const vm=require("vm"),fs=require("fs");
const sb={console,Date,Math,JSON,String,Number,Array,Object,isFinite,
 CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})},
 PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},
 SpreadsheetApp:{flush(){}},LockService:{getScriptLock:()=>({tryLock(){},releaseLock(){}})},
 Utilities:{formatDate:()=>"2026-12-02"}};
vm.createContext(sb); vm.runInContext(fs.readFileSync(require("path").join(__dirname,"..","..","..","apps-script/Code.gs"),"utf8"),sb);
const locales=[{nombre:"Con kilos",kilos_reales:"SI",operaciones:"NO"},{nombre:"Sin kilos",operaciones:"NO"}];
const sabores=[
 {id:"4",nombre:"Banana Split",tipo:"v",familia:"vasquetas",peso:3.5},
 {id:"108",nombre:"Choco torta",tipo:"b",familia:"vasquetas",peso:6},
 {id:"109",nombre:"Dulce con dulce",tipo:"b",familia:"vasquetas",peso:6},
 {id:"49",nombre:"Frutilla icepop",tipo:"i",familia:"icepops"}];
let escritos=[], filas=[];
sb._leerCrudo=h=>h==="Locales"?locales:h==="Sabores"?sabores:h==="Inventarios"?filas:[];
sb._puedeVerLocal=()=>true; sb._errorPaisItems=()=>null; sb._errorRubroItems=()=>null;
sb._escribirCrudo=(h,o)=>{escritos.push({h,o});const f=Object.assign({},o,{id:String(escritos.length)});if(h==="Inventarios")filas.push(f);return {id:f.id}};
sb._invalidarCacheDatos=()=>{};
sb._datosSinCache=()=>({stock:{base:{"4":10,"108":10,"109":10,"49":50},ts:1},registros:[],sabores:sabores});
sb._stockActualLocal=()=>({"4":10,"108":10,"109":10,"49":50});
sb._leerUltimasFilas=()=>[]; sb._auditar=()=>{}; sb._hojaInventarios=()=>({}); sb._coberturaMes=()=>null; sb._conteoSueltoBloqueado=()=>false;
const hojaStock={getDataRange:()=>({getValues:()=>[["local","base","ts","empleado"]]}),getLastRow:()=>1,getRange:()=>({})};
sb._sheet=()=>hojaStock; sb._escribirCeldaSinAdivinar=()=>{};
const emp={id:"1",nombre:"Gabi",rol:"admin"}; sb.emp=emp;
const run=c=>vm.runInContext(c,sb);
let f=0; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA")+" "+m); if(!c)f++};
let r;
ok(/^1\.1([3-9][0-9]|[3-9])\./.test(run("BACKEND_VERSION")),"BACKEND_VERSION 1.130 o más");
// ---- Salida / Desperdicio: cada balde se pesa
r=run(`registrar("f1","salida","Con kilos",{"108":2},"",emp,"","",undefined,{},{},{"108":[5.5,6.1]})`); ok(r.ok,"salida de 2 baldes pesados pasa: "+JSON.stringify(r).slice(0,90));
ok(escritos.length&&JSON.parse(escritos[escritos.length-1].o.pesos)["108"].length===2,"la salida guarda los pesos de cada balde");
r=run(`registrar("f2","salida","Con kilos",{"108":2},"",emp,"","",undefined,{},{},{"108":[5.5]})`); ok(!r.ok&&/Falta pesar cada vasqueta o balde de: Choco torta/.test(r.error),"salida con un balde sin pesar se rechaza: "+r.error);
r=run(`registrar("f3","salida","Con kilos",{"108":1},"",emp,"","",undefined,{},{},{"108":[15.5]})`); ok(!r.ok&&/no puede pesar más de 15 kg/.test(r.error),"un balde de 15,5 kg es imposible: "+r.error);
r=run(`registrar("f4","salida","Con kilos",{"108":1},"",emp,"","",undefined,{},{},{"108":[15]})`); ok(r.ok,"un balde de 15 kg pasa (12 o más es solo aviso en pantalla)");
r=run(`registrar("f5","salida","Con kilos",{"108":1},"",emp,"","desperdicio","Rotura",{},{},{"108":[4.2]})`); ok(r.ok,"desperdicio de un balde pesado pasa: "+JSON.stringify(r).slice(0,90));
r=run(`registrar("f6","salida","Con kilos",{"108":1},"",emp,"","desperdicio","Rotura",{},{},{})`); ok(!r.ok&&/Falta pesar/.test(r.error),"desperdicio de balde sin peso se rechaza");
// ---- Ingreso / remito: cantidad + kilos totales
r=run(`registrar("g1","ingreso","Con kilos",{"108":3},"R1",emp,"","",undefined,{"108":17.4},{},{})`); ok(r.ok,"ingreso de 3 baldes con 17,4 kg pasa: "+JSON.stringify(r).slice(0,90));
r=run(`registrar("g2","ingreso","Con kilos",{"108":3},"R1",emp,"","",undefined,{},{},{})`); ok(!r.ok&&/Faltan los kilos totales de: Choco torta/.test(r.error),"ingreso de baldes sin kilos se rechaza: "+r.error);
r=run(`registrar("g3","ingreso","Con kilos",{"108":2},"R1",emp,"","",undefined,{"108":31},{},{})`); ok(!r.ok&&/no pueden pesar 31 kg/.test(r.error),"2 baldes con 31 kg (15,5 c/u) es imposible: "+r.error);
r=run(`registrar("g4","ingreso","Con kilos",{"108":2},"R1",emp,"","",undefined,{"108":24},{},{})`); ok(r.ok,"2 baldes con 24 kg (12 c/u, raro) pasa: el aviso es de pantalla");
r=run(`registrar("g5","ingreso","Con kilos",{"108":2},"R1",emp,"","",undefined,{"108":1},{},{})`); ok(r.ok,"sin mínimo por balde: 2 baldes con 1 kg pasan");
r=run(`registrar("g6","ingreso","Con kilos",{"4":2},"R1",emp,"","",undefined,{"4":2},{},{})`); ok(!r.ok&&/con 2 kg/.test(r.error),"la vasqueta mantiene su mínimo de 1,5 kg");
// ---- Devolución
r=run(`registrar("h1","ingreso","Con kilos",{"108":1},"",emp,"","devolucion","",{"108":5.4},{},{"108":[5.4]})`); ok(r.ok||/devolver más de lo que se sacó/.test(r.error),"devolución de baldes con peso: pasa las reglas de kilos (el tope de lo sacado depende de los registros): "+(r.error||"ok"));
r=run(`registrar("h2","ingreso","Con kilos",{"108":1},"",emp,"","devolucion","",{},{},{})`); ok(!r.ok&&/Faltan los kilos totales de: Choco torta/.test(r.error),"devolución de balde sin kilos se rechaza: "+r.error);
// ---- Sin kilos reales todo sigue por unidad
r=run(`registrar("i1","salida","Sin kilos",{"108":2},"",emp,"","",undefined,{},{},{})`); ok(r.ok,"sin kilos reales: salida de baldes por unidad");
r=run(`registrar("i2","ingreso","Sin kilos",{"108":2},"R1",emp,"","",undefined,{},{},{})`); ok(r.ok,"sin kilos reales: ingreso de baldes por unidad, sin kilos");
// ---- Cambio de sabor entre baldes con kilos reales
r=run(`cambioSabor("j1","Con kilos","108","109",1,6.2,"mal rotulado",emp)`); ok(r.ok,"cambio balde por balde con kilos pasa: "+JSON.stringify(r).slice(0,80));
r=run(`cambioSabor("j2","Con kilos","108","4",1,6.2,"mal rotulado",emp)`); ok(!r.ok&&/otro balde/.test(r.error),"balde por vasqueta se rechaza: "+r.error);
// ---- Remito: kilos del renglón de balde
ok(run(`_esKgSab(_tagKR([_leerCrudo("Sabores")[1]],true)[0])`)===true && run(`_esKgSab(_tagKR([_leerCrudo("Sabores")[1]],false)[0])`)===false,"el balde cuenta como kilos en el remito solo con kilos reales");
console.log(f?"RESULTADO: "+f+" fallo(s)":"RESULTADO: todo OK"); process.exit(f?1:0);
