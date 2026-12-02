// Code.gs 1.128.0: con Locales.kilos_reales=SI los BALDES (tipo "b") van en kilos como las vasquetas (registrar, conteo, conteoParcial,
// guardarInventario, cambioSabor y el lector de remitos), con límites propios (más de 15 kg por balde = imposible, sin mínimo).
// En un local SIN kilos reales no cambia nada.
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
ok(run("BACKEND_VERSION")==="1.128.0","BACKEND_VERSION 1.128.0");
// ---- helpers
ok(run(`_esBaldeKg(_tagKR(_leerCrudo("Sabores"),true)[1])`)===true && run(`_esBaldeKg(_tagKR(_leerCrudo("Sabores"),false)[1])`)===false,"_tagKR marca los baldes solo con kilos reales");
ok(run(`_tagKR(_leerCrudo("Sabores"),true)[1]!==_leerCrudo("Sabores")[1] && _leerCrudo("Sabores")[1]._kr===undefined`),"_tagKR copia: no ensucia las filas originales");
// ---- registrar: ingreso
r=run(`registrar("b1","ingreso","Con kilos",{"108":3},"R1",emp,"","",undefined,{},{},{})`); ok(!r.ok&&/Faltan los kilos totales de: Choco torta/.test(r.error),"ingreso de baldes sin kilos se rechaza: "+r.error);
r=run(`registrar("b2","ingreso","Con kilos",{"108":3},"R1",emp,"","",undefined,{"108":19.5},{},{})`); ok(r.ok,"ingreso de baldes con kilos pasa: "+JSON.stringify(r).slice(0,100));
ok(JSON.parse(escritos[escritos.length-1].o.kilos)["108"]===19.5,"guarda Registros.kilos del balde");
r=run(`registrar("b3","ingreso","Con kilos",{"108":2},"R1",emp,"","",undefined,{"108":31},{},{})`); ok(!r.ok&&/no pueden pesar 31 kg/.test(r.error)&&/baldes/.test(r.error),"2 baldes con 31 kg (15,5 c/u) se rechaza: "+r.error);
r=run(`registrar("b4","ingreso","Con kilos",{"108":2},"R1",emp,"","",undefined,{"108":30},{},{})`); ok(r.ok,"2 baldes con 30 kg (15 c/u) pasa");
r=run(`registrar("b5","ingreso","Con kilos",{"108":2},"R1",emp,"","",undefined,{"108":1},{},{})`); ok(r.ok,"sin mínimo: 2 baldes con 1 kg pasa");
r=run(`registrar("b6","ingreso","Con kilos",{"4":2},"R1",emp,"","",undefined,{"4":2},{},{})`); ok(!r.ok&&/con 2 kg/.test(r.error),"la vasqueta mantiene su mínimo de 1,5 kg: "+r.error);
r=run(`registrar("b7","ingreso","Con kilos",{"4":1},"R1",emp,"","",undefined,{"4":13},{},{})`); ok(!r.ok,"la vasqueta mantiene su máximo de 12 kg");
// ---- registrar: salida
r=run(`registrar("s1","salida","Con kilos",{"108":2},"",emp,"","",undefined,{},{},{"108":[6.5]})`); ok(!r.ok&&/Falta pesar cada vasqueta o balde de: Choco torta/.test(r.error),"salida de baldes con menos pesos se rechaza: "+r.error);
r=run(`registrar("s2","salida","Con kilos",{"108":1},"",emp,"","",undefined,{},{},{})`); ok(!r.ok&&/Falta pesar/.test(r.error),"salida de balde sin pesos se rechaza");
r=run(`registrar("s3","salida","Con kilos",{"108":1},"",emp,"","",undefined,{},{},{"108":[16]})`); ok(!r.ok&&/no puede pesar más de 15 kg/.test(r.error),"balde de 16 kg en una salida se rechaza: "+r.error);
r=run(`registrar("s4","salida","Con kilos",{"108":2},"",emp,"","",undefined,{},{},{"108":[6.5,15]})`); ok(r.ok,"salida con dos baldes pesados pasa: "+JSON.stringify(r).slice(0,100));
ok(JSON.parse(escritos[escritos.length-1].o.pesos)["108"].join(",")==="6.5,15","guarda los pesos de cada balde");
r=run(`registrar("s5","salida","Con kilos",{"49":2,"4":1},"",emp,"","",undefined,{},{},{"4":[3.6]})`); ok(r.ok,"icepops no piden peso y la vasqueta sí lo tiene: "+JSON.stringify(r));
// ---- local sin kilos reales: nada cambia
r=run(`registrar("n1","ingreso","Sin kilos",{"108":3},"R1",emp,"","",undefined,{},{},{})`); ok(r.ok,"sin kilos reales: ingreso de baldes sin kilos pasa");
r=run(`registrar("n2","ingreso","Sin kilos",{"108":2},"R1",emp,"","",undefined,{"108":300},{},{})`); ok(r.ok,"sin kilos reales: no se controlan los kilos de los baldes");
r=run(`registrar("n3","salida","Sin kilos",{"108":2},"",emp,"","",undefined,{},{},{})`); ok(r.ok,"sin kilos reales: salida de baldes sin pesar pasa");
// ---- conteo cámara
r=run(`conteo("c1","Con kilos",{"108":3},emp,{},{})`); ok(!r.ok&&/Faltan los kilos totales de: Choco torta/.test(r.error),"conteo de baldes sin kilos se rechaza: "+r.error);
r=run(`conteo("c2","Con kilos",{"108":2},emp,{},{"108":31})`); ok(!r.ok&&/no pueden pesar 31 kg/.test(r.error),"conteo: 2 baldes con 31 kg es imposible: "+r.error);
r=run(`conteo("c3","Con kilos",{"108":2},emp,{},{"108":13},{"108":[16,2]})`); ok(!r.ok&&/no puede pesar 16 kg/.test(r.error),"conteo: una pesada de balde de 16 kg es imposible: "+r.error);
r=run(`conteo("c4","Con kilos",{"108":2},emp,{},{"108":13})`); ok(r.ok,"conteo de 2 baldes con 13 kg pasa: "+JSON.stringify(r).slice(0,100));
ok(JSON.parse(escritos[escritos.length-1].o.kilos)["108"]===13,"el conteo guarda los kilos del balde");
r=run(`conteo("c5","Sin kilos",{"108":3},emp,{},{})`); ok(r.ok,"conteo sin kilos reales: baldes por unidad, sin kilos");
r=run(`conteo("c6","Sin kilos",{"108":600},emp,{},{})`); ok(r.ok,"conteo sin kilos reales: 600 baldes no tiene tope de vasquetas (por unidad)");
r=run(`conteo("c7","Con kilos",{"108":600},emp,{},{"108":600})`); ok(!r.ok&&/no puede ser/.test(r.error),"con kilos reales: más de 500 baldes de un sabor no puede ser: "+r.error);
// ---- conteoParcial (rubro baldes)
sb._rubrosCerrados=()=>[]; sb._soloSupervision=()=>true;
r=run(`conteoParcial("p1","Con kilos","baldes",{"108":3},emp,{},{})`); ok(!r.ok&&/Faltan los kilos totales de: Choco torta/.test(r.error),"parcial de baldes sin kilos se rechaza: "+r.error);
r=run(`conteoParcial("p2","Con kilos","baldes",{"108":2},emp,{"108":31},{})`); ok(!r.ok&&/no pueden pesar 31 kg/.test(r.error),"parcial: 31 kg en 2 baldes es imposible: "+r.error);
r=run(`conteoParcial("p3","Con kilos","baldes",{"108":2},emp,{"108":13},{})`); console.log("   parcial válido:",JSON.stringify(r).slice(0,160));
r=run(`conteoParcial("p4","Sin kilos","baldes",{"108":2},emp,{},{})`); ok(r.ok||/ya|rubro|hay/i.test(r.error||""),"parcial sin kilos reales no pide kilos: "+JSON.stringify(r).slice(0,120));
// ---- cambio de sabor
r=run(`cambioSabor("x1","Con kilos","108","109",1,0,"error de fábrica",emp)`); ok(!r.ok&&/Faltan los kilos/.test(r.error),"cambio balde→balde pide kilos con kilos reales: "+r.error);
r=run(`cambioSabor("x2","Con kilos","108","109",1,6.2,"error de fábrica",emp)`); ok(r.ok,"cambio balde→balde con kilos pasa: "+JSON.stringify(r).slice(0,100));
r=run(`cambioSabor("x3","Con kilos","108","49",1,6.2,"error",emp)`); ok(!r.ok,"balde→icepop no se permite con kilos reales: "+r.error);
// ---- inventario del local
const inv=(local,items,camara)=>run(`guardarInventario("${local}-${Math.random()}","${local}",${JSON.stringify(items)},${JSON.stringify(camara||{})},emp)`);
r=inv("Con kilos",{"108":7.5,"109":2.25}); ok(r.ok&&r.inventario.items["108"]===7.5&&r.inventario.items["109"]===2.25,"inventario local: baldes con decimales (kilos) con kilos reales: "+JSON.stringify(r).slice(0,120));
r=inv("Sin kilos",{"108":7.5}); ok(!r.ok&&/inválidas/.test(r.error),"inventario local sin kilos reales: balde por unidad entera");
r=inv("Sin kilos",{"108":7}); ok(r.ok,"inventario local sin kilos reales: 7 baldes pasa");
r=inv("Con kilos",{"108":301}); ok(!r.ok&&/kilos del local|error de tipeo/.test(r.error),"inventario local: más de 300 kg de un sabor de balde se rechaza: "+r.error);
r=inv("Con kilos",{"108":2},{"108":{k:21,ap:0}}); ok(r.ok&&r.inventario.camara["108"].k===21&&r.inventario.camara["108"].u===10,"la cámara del balde guarda unidades del servidor + kilos del cliente: "+JSON.stringify(r.inventario&&r.inventario.camara));
r=inv("Sin kilos",{"4":2},{"108":{k:21}}); ok(r.ok&&r.inventario.camara["108"].k===undefined,"sin kilos reales la cámara del balde queda en unidades (no guarda kilos)");
// ---- _invEsKg según el catálogo marcado
ok(run(`_invEsKg(_tagKR(_leerCrudo("Sabores"),true)[1])`)===true && run(`_invEsKg(_tagKR(_leerCrudo("Sabores"),false)[1])`)===false,"_invEsKg: balde en kilos solo con kilos reales");
ok(run(`_invEsKg(_leerCrudo("Sabores")[0])`)===true,"_invEsKg: vasqueta siempre en kilos");
// ---- lector de remitos: kilos del renglón
r=run(`_kgVasqImposible("",{"108":2},{"108":31},_tagKR(_leerCrudo("Sabores"),true))`); ok(/baldes no pueden pesar/.test(r||""),"_kgVasqImposible: 31 kg en 2 baldes: "+r);
r=run(`_kgVasqImposible("",{"108":2},{"108":1},_tagKR(_leerCrudo("Sabores"),true))`); ok(r===null,"_kgVasqImposible: sin mínimo para baldes");
r=run(`_kgVasqImposible("",{"108":2},{"108":31},_tagKR(_leerCrudo("Sabores"),false))`); ok(r===null,"_kgVasqImposible: sin kilos reales no controla baldes");
console.log(f?"RESULTADO: "+f+" fallo(s)":"RESULTADO: todo OK");
process.exit(f?1:0);
