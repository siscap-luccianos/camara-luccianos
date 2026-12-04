// Code.gs 1.132.0: en CHOCOLATERÍA el stock es UN solo total, cámara + local (lo contado en el Local del último inventario vigente).
const vm=require("vm"),fs=require("fs");
const sb={console,Date,Math,JSON,String,Number,Array,Object,parseFloat,isFinite,CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})},PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},SpreadsheetApp:{flush(){}},LockService:{getScriptLock:()=>({tryLock(){},releaseLock(){}})},Utilities:{formatDate:()=>"2026-12-04"}};
vm.createContext(sb); vm.runInContext(fs.readFileSync(require("path").join(__dirname,"..","..","..","apps-script/Code.gs"),"utf8"),sb);
let f=0; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA")+" "+m); if(!c) f++};
const AHORA=Date.now(), DIA=864e5;
function montar(inv,stockTs){
  sb.T={
    Locales:[{nombre:"L1",activo:"SI"},{nombre:"L2",activo:"SI",venta_dia:"SI"}],
    Sabores:[{id:117,nombre:"Alfajor",tipo:"c",activo:"SI",familia:"chocolateria",orden:1},{id:4,nombre:"Banana",tipo:"v",activo:"SI",familia:"vasquetas",orden:2},{id:49,nombre:"Frutilla ice",tipo:"i",activo:"SI",familia:"icepops",orden:3}],
    Stock:[{local:"L1",base:JSON.stringify({117:10,4:5,49:6}),ts:stockTs||AHORA-3*DIA},{local:"L2",base:JSON.stringify({117:10}),ts:stockTs||AHORA-3*DIA}],
    Registros:[{id:1,tipo:"ingreso",local:"L1",empleadoId:"e1",empleado:"Ana",items:JSON.stringify({117:5}),ts:AHORA-2*DIA}],
    Inventarios:inv||[]};
  sb.nextId=100;
  vm.runInContext(`
   _hojaInventarios=function(){return {}};
   _leerCrudo=function(n){return (T[n]||[]).map(r=>Object.assign({},r))};
   _leerUltimasFilas=function(n,k){return T[n].slice(-k).map(r=>Object.assign({},r))};
   _auditar=function(){}; _invalidarCacheDatos=function(){};
   _escribirCrudo=function(n,o){var id=nextId++; T[n].push(Object.assign({id:id},o)); return {ok:true,id:id}};`,sb);
}
const run=c=>vm.runInContext(c,sb);
sb.ana={id:"e1",nombre:"Ana",rol:"encargado",local:"L1"};
const inv=(o)=>Object.assign({id:1,local:"L1",ts:AHORA-1*DIA,tipo:"inicial",items:JSON.stringify({117:20,4:7,49:9})},o);

// a) sin inventario: solo la cámara (10 + 5 = 15)
montar([]); let st=run("_stockActualLocal('L1')");
ok(st[117]===15,"sin inventario del local el stock es solo la cámara: "+st[117]);
// b) con inventario inicial posterior al conteo de cámara: 15 + 20 local = 35; helados e icepops intactos
montar([inv()]); st=run("_stockActualLocal('L1')");
ok(st[117]===35,"chocolatería = cámara + local: "+st[117]);
ok(st[4]===5&&st[49]===6,"vasquetas e icepops NO suman el local: "+st[4]+"/"+st[49]);
ok(run("_stockActualLocal('L1',true)")[117]===15,"soloCamara no suma el local");
// c) la venta supera la cámara pero entra en el total: pasa; supera el total: se rechaza
sb.v1={117:30}; let r=run("registrar('c1','salida','L1',v1,'',ana)"); ok(r.ok,"salida de 30 con cámara 15 + local 20 entra: "+JSON.stringify(r).slice(0,80));
sb.v2={117:6}; r=run("registrar('c2','salida','L1',v2,'',ana)"); ok(!r.ok&&/No hay stock suficiente/.test(r.error),"después de sacar 30 quedan 5: 6 se rechaza");
montar([inv()]); sb.v3={117:36}; r=run("registrar('c3','salida','L1',v3,'',ana)"); ok(!r.ok,"más que el total (36 > 35) se rechaza");
// d) inventario ANTERIOR a un conteo físico de la cámara: no suma doble
montar([inv({ts:AHORA-5*DIA})],AHORA-3*DIA); st=run("_stockActualLocal('L1')");
ok(st[117]===15,"inventario anterior al conteo de la cámara no suma doble: "+st[117]);
// e) parcial y anulados se ignoran; gana el más reciente
montar([inv({id:1,items:JSON.stringify({117:20})}),inv({id:2,tipo:"parcial",ts:AHORA-0.5*DIA,items:JSON.stringify({117:99})}),inv({id:3,ts:AHORA-0.4*DIA,anulado_ts:AHORA,items:JSON.stringify({117:77})})]);
st=run("_stockActualLocal('L1')"); ok(st[117]===35,"parcial y anulado ignorados: "+st[117]);
montar([inv({id:1,items:JSON.stringify({117:20})}),inv({id:2,ts:AHORA-0.5*DIA,items:JSON.stringify({117:12})})]);
st=run("_stockActualLocal('L1')"); ok(st[117]===27,"gana el inventario más reciente: "+st[117]);
// f) cierre: se guarda el inventario y enseguida se aplica el stock (unos segundos después): sigue sumando
montar([inv({tipo:"final",ts:AHORA-60000})],AHORA-30000); st=run("_stockActualLocal('L1')");
ok(st[117]===30,"conteo de cierre: el local sigue sumando con la cámara aplicada segundos después: "+st[117]);
// g) otro local no se mezcla
montar([inv()]); ok(run("_stockActualLocal('L2')")[117]===10,"el inventario de L1 no suma en L2");
// h) venta del día (venta_dia) usa el total
montar([inv({local:"L2"})]); sb.ana2={id:"e1",nombre:"Ana",rol:"encargado",local:"L2"}; sb.v4={117:25};
r=run("registrar('c4','salida','L2',v4,'Venta',ana2,'','venta')"); ok(r.ok,"venta del día de 25 con cámara 10 + local 20: "+JSON.stringify(r).slice(0,100));
// i) datos() devuelve el término
montar([inv()]); const d=run("_datosSinCache('L1')"); ok(d.chocoLocal&&d.chocoLocal.items[117]===20&&!d.chocoLocal.items[4],"datos trae chocoLocal solo de chocolatería: "+JSON.stringify(d.chocoLocal));
montar([]); ok(run("_datosSinCache('L1')").chocoLocal===null,"sin inventario chocoLocal es null");
// j) anular un ingreso de chocolatería no deja negativo si el total del local lo cubre
montar([inv()]); sb.v5={117:30}; run("registrar('c5','salida','L1',v5,'',ana)");
ok(run("_negativosSiSeQuita('L1','ingreso',{117:5},"+(AHORA-2*DIA)+")").length===0,"anular el ingreso de 5 con 5 en el total: queda en 0, no en negativo");
ok(run("_negativosSiSeQuita('L1','ingreso',{117:6},"+(AHORA-2*DIA)+")").length===1,"anular 6 con 5 en el total deja negativo y se frena");
process.exit(f?1:0);
