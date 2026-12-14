// (1.135.0) «Kilos solo en conteos» (Locales.kilos_conteo=SI, piloto Oroño): el día a día va por vasqueta y los kilos se cargan en los conteos.
const vm=require("vm"),fs=require("fs");
const sb={console,Date,Math,JSON,String,Number,Array,Object,
 CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})},
 PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},
 SpreadsheetApp:{flush(){}},LockService:{getScriptLock:()=>({tryLock(){},releaseLock(){}})},Utilities:{}};
vm.createContext(sb); vm.runInContext(fs.readFileSync(require("path").join(__dirname,"..","..","..","apps-script/Code.gs"),"utf8"),sb);
const locales=[{nombre:"Oroño",kilos_conteo:"SI",operaciones:"NO"},{nombre:"Ambos",kilos_conteo:"SI",kilos_reales:"SI",operaciones:"NO"},{nombre:"Obelisco CABA",operaciones:"NO"}];
const sabores=[{id:"4",nombre:"Chocolate",tipo:"v",familia:"vasquetas",peso:4.5},{id:"108",nombre:"Choco torta",tipo:"b",familia:"vasquetas",peso:6},{id:"49",nombre:"Frutilla icepop",tipo:"i",familia:"icepops"}];
let escritos=[], regs=[];
sb._leerCrudo=h=>h==="Locales"?locales:h==="Sabores"?sabores:h==="Registros"?regs:[];
sb._puedeVerLocal=()=>true; sb._errorPaisItems=()=>null;
sb._escribirCrudo=(h,o)=>{escritos.push(o);return {id:"1"}}; sb._invalidarCacheDatos=()=>{};
sb._leerUltimasFilas=()=>[]; sb._auditar=()=>{};
const hojaStock={getDataRange:()=>({getValues:()=>[["local","base","ts","empleado"]]}),getLastRow:()=>1,getRange:()=>({})};
sb._sheet=()=>hojaStock; sb._escribirCeldaSinAdivinar=()=>{};
const emp={id:"1",nombre:"Gabi",rol:"admin"}; sb.emp=emp;
const run=c=>vm.runInContext(c,sb);
let f=0; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA")+" "+m); if(!c)f++};
let r;
ok(run(`_kilosSoloConteo({kilos_conteo:"SI"})`)===true,"kilos_conteo=SI prende el modo");
ok(run(`_kilosSoloConteo({kilos_conteo:"SI",kilos_reales:"SI"})`)===false,"con kilos_reales manda kilos_reales");
ok(run(`LOCAL_OPCIONES.indexOf("kilos_conteo")!==-1`),"el panel de Locales tiene la opción");
// salida sin pesar e ingreso sin kilos: pasan (como antes de los kilos)
sb._datosSinCache=()=>({stock:{base:{"4":10},ts:1},registros:[],sabores:sabores});
r=run(`registrar("s1","salida","Oroño",{"4":2},"",emp,"","",undefined,{},{},{})`); ok(r.ok,"salida de vasquetas sin pesar pasa: "+JSON.stringify(r));
r=run(`registrar("i1","ingreso","Oroño",{"4":4},"R1",emp,"","",undefined,{},{},{})`); ok(r.ok,"ingreso sin kilos pasa (los kilos son un dato opcional)");
r=run(`registrar("i2","ingreso","Oroño",{"4":4},"R2",emp,"","",undefined,{"4":15.2},{},{})`); ok(r.ok && JSON.parse(escritos[escritos.length-1].kilos)["4"]===15.2,"ingreso con kilos del remito los guarda");
// conteo completo: pide kilos de vasquetas, no de baldes
r=run(`conteo("k1","Oroño",{"4":3},emp,{},{})`); ok(!r.ok&&/Faltan los kilos totales de: Chocolate/.test(r.error),"conteo sin kilos de vasquetas se rechaza: "+(r.error||""));
r=run(`conteo("k2","Oroño",{"4":3,"108":2},emp,{},{"4":12.3})`); ok(!r.ok&&/Choco torta/.test(r.error||""),"(1.137.0) los baldes también piden kilos: "+(r.error||""));
r=run(`conteo("k3","Oroño",{"4":3,"108":2},emp,{},{"4":12.3,"108":11})`); ok(r.ok && JSON.parse(escritos[escritos.length-1].kilos)["108"]===11,"conteo con kilos de vasquetas y baldes pasa: "+JSON.stringify(r));
r=run(`conteo("k4","Oroño",{"108":1},emp,{},{"108":20})`); ok(!r.ok,"un balde de 20 kg es imposible");
// conteo parcial: guarda los kilos contados como registro
sb._stockActualLocal=()=>({"4":5});
r=run(`conteoParcial("p1","Oroño","vasquetas",{"4":5},emp,{})`); ok(!r.ok&&/Faltan los kilos totales/.test(r.error||""),"conteo parcial sin kilos se rechaza");
r=run(`conteoParcial("p2","Oroño","vasquetas",{"4":5},emp,{"4":21})`); ok(r.ok && JSON.parse(escritos[escritos.length-1].kilos)["4"]===21,"conteo parcial guarda los kilos contados: "+JSON.stringify(r));
// peso promedio ponderado: (kg inicial + kg remitos) ÷ (vasq. inicial + vasq. remitos)
const cat={"4":sabores[0],"108":sabores[1]};
const inicial={ts:100,camara:JSON.stringify({"4":{u:20,k:82}}),items:JSON.stringify({"4":3.5})};
regs=[{local:"Oroño",tipo:"ingreso",ts:200,items:JSON.stringify({"4":10}),kilos:JSON.stringify({"4":38})},
      {local:"Oroño",tipo:"ingreso",ts:250,items:JSON.stringify({"4":4}),kilos:""},
      {local:"Oroño",tipo:"salida",ts:300,items:JSON.stringify({"4":6})}];
sb.__ini=inicial; sb.__cat=cat;
const prom=run(`_pesoPromedioConteo(__ini, 1000, "Oroño", __cat, null)`);
ok(prom["4"]===4,"peso promedio de Chocolate = (82+38)÷(20+10) = 4 kg: "+prom["4"]);
ok(Object.keys(run(`_pesoPromedioConteo(__ini, 1000, "Obelisco CABA", __cat, null)`)).length===0,"un local sin el modo no usa promedio");
const esp=run(`_esperadoTotal(__ini, 1000, "Oroño", __cat, null)`)["4"];
ok(esp.sal===24,"las 6 vasquetas que salieron se estiman en 24 kg: "+esp.sal);
ok(esp.ing===38+16,"el ingreso sin kilos se estima con el promedio (4×4=16) y el del remito usa sus 38 kg: "+esp.ing);
const vq=run(`_vasqCamaraEsperada(__ini, 1000, "Oroño", __cat, null)`);
ok(vq["4"]===20+10+4-6,"vasquetas que debería haber en la cámara = 20+10+4−6 = 28: "+vq["4"]);
// baldes: mismo promedio y diferencia en unidades
sb.__ini2={ts:100,camara:JSON.stringify({"108":{u:2,k:12}}),items:"{}"};
regs=[{local:"Oroño",tipo:"ingreso",ts:200,items:JSON.stringify({"108":2}),kilos:JSON.stringify({"108":14})},{local:"Oroño",tipo:"salida",ts:300,items:JSON.stringify({"108":1})}];
ok(run(`_pesoPromedioConteo(__ini2, 1000, "Oroño", __cat, null)`)["108"]===6.5,"peso promedio del balde = (12+14)÷(2+2) = 6,5");
ok(run(`_vasqCamaraEsperada(__ini2, 1000, "Oroño", __cat, null)`)["108"]===3,"baldes que debería haber = 2+2−1 = 3");
// (1.138.0) cada retiro guarda el peso promedio por sabor de ese momento (Registros.kg_prom)
const invs=[{local:"Oroño",tipo:"inicial",ts:100,camara:JSON.stringify({"4":{u:20,k:82}}),items:"{}"}];
regs=[{local:"Oroño",tipo:"ingreso",ts:200,items:JSON.stringify({"4":10}),kilos:JSON.stringify({"4":38})}];
sb._leerCrudo=h=>h==="Locales"?locales:h==="Sabores"?sabores:h==="Registros"?regs:h==="Inventarios"?invs:[];
const hojaReg={getLastColumn:()=>2,getRange:()=>({getValues:()=>[["id","kg_prom"]],setValue(){return this},setFontWeight(){return this}})};
sb.SpreadsheetApp.getActiveSpreadsheet=()=>({getSheetByName:n=>n==="Inventarios"?{}:n==="Registros"?hojaReg:null});
sb._datosSinCache=()=>({stock:{base:{"4":10,"49":5},ts:1},registros:[],sabores:sabores});
r=run(`registrar("s9","salida","Oroño",{"4":2,"49":1},"",emp,"","",undefined,{},{},{})`);
ok(r.ok && JSON.parse(escritos[escritos.length-1].kg_prom||"{}")["4"]===4 && JSON.parse(escritos[escritos.length-1].kg_prom||"{}")["49"]===undefined,"el retiro guarda el peso promedio de Chocolate (4 kg) y no el del icepop: "+escritos[escritos.length-1].kg_prom);
r=run(`registrar("s10","salida","Obelisco CABA",{"4":1},"",emp,"","",undefined,{},{},{})`);
ok(r.ok && !escritos[escritos.length-1].kg_prom,"un local sin el modo no guarda promedio");
r=run(`registrar("i9","ingreso","Oroño",{"4":2},"R9",emp,"","",undefined,{},{},{})`);
ok(r.ok && !escritos[escritos.length-1].kg_prom,"un ingreso no guarda promedio");
ok(run(`_registroPublico({items:"{}",kg_prom:'{"4":4.2}'}).kg_prom["4"]`)===4.2,"el historial recibe kg_prom");
console.log(f?"FALLAS "+f:"FALLAS 0"); process.exit(f?1:0);
