// Servidor: salida «Evento / Food truck» (solo locales propios, no cuenta como consumo, la devolución la reconoce).
const vm=require("vm"),fs=require("fs");
const sb={console,Date,Math,JSON,String,Number,Array,Object,
 CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})},
 PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},
 SpreadsheetApp:{flush(){}},LockService:{getScriptLock:()=>({tryLock(){},releaseLock(){}})},Utilities:{}};
vm.createContext(sb); vm.runInContext(fs.readFileSync(require("path").join(__dirname,"..","..","..","apps-script/Code.gs"),"utf8"),sb);
const locales=[{nombre:"L propio",grupo:"Propios",venta_dia:"SI",operaciones:"NO"},{nombre:"L franq",grupo:"Franquicias",operaciones:"NO"},{nombre:"Marruecos",grupo:"Propios",pais:"Marruecos",operaciones:"NO"},{nombre:"L comun",venta_dia:"SI",operaciones:"NO",escaner_salida:"SI"},{nombre:"L sinvd",operaciones:"NO"},{nombre:"L kilos",venta_dia:"SI",kilos_reales:"SI",operaciones:"NO"}];
const sabores=[{id:"4",nombre:"Banana Split",tipo:"v",familia:"vasquetas"},{id:"60",nombre:"Frutilla Icepop",tipo:"i",familia:"icepops"},{id:"117",nombre:"Alfajor",tipo:"c",familia:"chocolateria",categoria:"Alfajores"}];
sb._leerCrudo=h=>h==="Locales"?locales:h==="Sabores"?sabores:[];
sb._puedeVerLocal=()=>true; sb._errorPaisItems=()=>null;
sb._escribirCrudo=()=>({id:"1"}); sb._invalidarCacheDatos=()=>{}; sb._leerUltimasFilas=()=>[]; sb._auditar=()=>{};
sb._datosSinCache=()=>({stock:{base:{"4":10,"60":30,"117":12},ts:1},registros:[],sabores});
const emp={id:"1",nombre:"Gabi",rol:"admin"}, col={id:"2",nombre:"Colab",rol:"colaborador"}; sb.emp=emp; sb.col=col;
const run=c=>vm.runInContext(c,sb);
let f=0; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA")+" "+m); if(!c)f++};
let r=run(`registrar("e1","salida","L propio",{"4":2},"",emp,"","evento","Evento: Food truck Costanera")`); ok(r.ok,"propio: evento de helado pasa: "+JSON.stringify(r));
r=run(`registrar("e2","salida","L propio",{"117":2},"",emp,"","evento","Evento: Costanera")`); ok(r.ok,"propio con venta del día: la chocolatería también sale en un evento: "+JSON.stringify(r));
r=run(`registrar("e3","salida","L franq",{"4":1},"",emp,"","evento","Evento: X")`); ok(!r.ok&&/eventos/i.test(r.error),"franquicia: se rechaza: "+r.error);
r=run(`registrar("e4","salida","Marruecos",{"4":1},"",emp,"","evento","Evento: X")`); ok(!r.ok&&/eventos/i.test(r.error),"Marruecos: se rechaza: "+r.error);
r=run(`registrar("e5","salida","L propio",{"4":1},"",col,"","evento","Evento: X")`); ok(!r.ok&&/responsable/i.test(r.error),"colaborador no puede: "+r.error);
r=run(`registrar("e6","salida","L propio",{"4":1},"",emp,"","evento","")`); ok(!r.ok&&/nombre del evento/i.test(r.error),"sin nombre se rechaza: "+r.error);
r=run(`registrar("e7","salida","L propio",{"4":50},"",emp,"","evento","Evento: X")`); ok(!r.ok&&/stock/i.test(r.error),"no deja sacar de más: "+r.error);
r=run(`registrar("e8","ingreso","L propio",{"4":1},"",emp,"","evento","Evento: X")`); ok(!r.ok,"un ingreso no puede ser evento: "+r.error);
ok(run(`_eventoHabilitado("L propio")`)===true&&run(`_eventoHabilitado("L franq")`)===false&&run(`_eventoHabilitado("Marruecos")`)===false,"_eventoHabilitado: propio sí, franquicia y Marruecos no");
console.log(f?"FALLAS "+f:"TODO OK"); process.exit(f?1:0);
