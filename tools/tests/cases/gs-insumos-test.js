// Code.gs 1.151.0: insumos secos (por caja y por unidad) (Chile). Conteo por cajas, comparación contra el conteo anterior, ingreso, planta y rechazos.
const vm=require("vm"),fs=require("fs");
const sb={console,Date,Math,JSON,String,Number,Array,Object,parseFloat,isFinite,CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})},PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},SpreadsheetApp:{flush(){}},LockService:{getScriptLock:()=>({tryLock(){},releaseLock(){}})},Utilities:{}};
vm.createContext(sb); vm.runInContext(fs.readFileSync(require("path").join(__dirname,"..","..","..","apps-script/Code.gs"),"utf8"),sb);
let f=0; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA")+" "+m); if(!c) f++};
const run=c=>vm.runInContext(c,sb);
const AHORA=Date.now(), DIA=864e5;
function montar(){
  sb.T={
    Locales:[{nombre:"PA",activo:"SI",pais:"Chile",lleva_insumos:"SI"},{nombre:"Planta",activo:"SI",pais:"Chile",lleva_insumos:"SI",deposito:"SI"},{nombre:"Sin",activo:"SI",pais:"Chile"},{nombre:"Arg",activo:"SI",lleva_insumos:"SI"}],
    Sabores:[
      {id:1,nombre:"Chocolate",tipo:"v",activo:"SI",familia:"vasquetas",orden:1},
      {id:301,nombre:"Servilletas",tipo:"c",activo:"SI",familia:"insumos",categoria:"Descartables",cantidad_maestra:2000,orden:2,paises:"Chile"},
      {id:302,nombre:"Cucuruchos",tipo:"c",activo:"SI",familia:"insumos",categoria:"Cucuruchos",cantidad_maestra:300,orden:3,paises:"Chile"},
      {id:303,nombre:"Bolsa térmica",tipo:"c",activo:"SI",familia:"insumos",categoria:"Térmicos y potes",cantidad_maestra:0,orden:4,paises:"Chile"}],
    Stock:[], Registros:[], Inventarios:[], ConteosInsumos:[]};
  sb.nextId=100;
  vm.runInContext(`
   _hojaConteosInsumos=function(){return {}}; _hojaInventarios=function(){return {}}; _hojaPedidosConteo=function(){return {}};
   _leerCrudo=function(n){return (T[n]||[]).map(r=>Object.assign({},r))};
   _leerCrudoCache=_leerCrudo;
   _leerUltimasFilas=function(n,k){return (T[n]||[]).slice(-k).map(r=>Object.assign({},r))};
   _auditar=function(){}; _invalidarCacheDatos=function(){};
   _escribirCrudo=function(n,o){var id=nextId++; T[n]=T[n]||[]; T[n].push(Object.assign({id:id},o)); return {ok:true,id:id}};
   _puedeVerLocal=function(){return true};
  `,sb);
}
sb.ana={id:"e1",nombre:"Ana",rol:"encargado",local:"PA"}; sb.cola={id:"e2",nombre:"Col",rol:"colaborador",local:"PA"};
montar();
ok(run("BACKEND_VERSION").split(".")[1]*1>=151||run("BACKEND_VERSION").split(".")[0]*1>1,"BACKEND_VERSION >= 1.151.0");

// datos(): los insumos van aparte y no aparecen entre los sabores
let d=run("_datosSinCache('PA',ana)");
ok(d.sabores.length===1&&d.sabores[0].id==="1","datos: sabores sin insumos");
ok(d.insumos&&d.insumos.lista.length===3&&d.insumos.lista[0].caja===2000&&d.insumos.lista[0].tipoCuenta==="caja"&&d.insumos.lista[2].caja===0&&d.insumos.lista[2].tipoCuenta==="unidad","datos: payload de insumos con la caja y el tipo (por caja / por unidad)");
ok(run("_datosSinCache('Sin',ana)").insumos===null,"local sin lleva_insumos: sin insumos");
ok(run("_datosSinCache('Arg',ana)").insumos.lista.length===0,"local argentino: los insumos de Chile no se ven (país)");
ok(run("_datosSinCache('Sin',ana)").excluidos.includes("301"),"local sin insumos: quedan excluidos");
ok(run("datos('PA',cola)").insumos===null,"colaborador: sin insumos en datos()");

// rechazos
sb.i0={301:{c:3,n:.75}};
let r=run("conteoInsumos('c0','Sin',i0,ana)"); ok(!r.ok&&/no lleva insumos/.test(r.error),"conteo en local sin interruptor se rechaza");
r=run("conteoInsumos('c0','PA',i0,cola)"); ok(!r.ok&&/responsable/.test(r.error),"colaborador no cuenta");
sb.i1={301:{c:3,n:.3}}; r=run("conteoInsumos('c1','PA',i1,ana)"); ok(!r.ok&&/nivel/.test(r.error),"nivel fuera de pasos de .25 se rechaza");
sb.i2={301:{c:-1,n:0}}; r=run("conteoInsumos('c2','PA',i2,ana)"); ok(!r.ok,"cajas negativas se rechazan");
sb.i3={301:{c:2.5,n:0}}; r=run("conteoInsumos('c3','PA',i3,ana)"); ok(!r.ok,"cajas no enteras se rechazan");
sb.i4={1:{c:2,n:0}}; r=run("conteoInsumos('c4','PA',i4,ana)"); ok(!r.ok&&/no se usa/.test(r.error),"un sabor que no es insumo se rechaza");
sb.i5={301:{c:2,n:0}}; r=run("ingresoInsumos('g0','Sin',{301:2},'Prov',ana)"); ok(!r.ok,"ingreso en local sin interruptor se rechaza");
r=run("ingresoInsumos('g1','PA',{301:2},'',ana)"); ok(r.ok,"ingreso sin proveedor ni motivo se acepta (ya no se exige): "+(r.error||""));
sb.T.Registros.length=0; sb.T.ConteosInsumos.length=0;
r=run("ingresoInsumos('g1b','PA',{303:50},'',ana)"); ok(r.ok&&sb.T.Registros[0].items.indexOf("303")>=0,"ingreso de un insumo «por unidad»: 50 unidades");
sb.T.Registros.length=0;
// por unidad: sin nivel de abierta
sb.iu={303:{c:160,n:.5}}; r=run("conteoInsumos('u1','PA',iu,ana)"); ok(r.ok&&r.cmp[303].con===160,"por unidad: el nivel se ignora y cuenta 160 unidades");
sb.iu2={303:{c:2.5,n:0}}; r=run("conteoInsumos('u2','PA',iu2,ana)"); ok(!r.ok&&/unidades/.test(r.error),"por unidad: tiene que ser entero");
sb.T.ConteosInsumos.length=0;
r=run("ingresoInsumos('g2','PA',{301:1.5},'P',ana)"); ok(!r.ok,"ingreso con cajas no enteras se rechaza");
r=run("ingresoInsumos('g3','PA',{301:2},'P',cola)"); ok(!r.ok,"colaborador no carga ingreso");

// 1er conteo: fija la base, sin consumo
r=run("conteoInsumos('k1','PA',i0,ana)");
ok(r.ok&&r.cmp[301].hab===null&&r.cmp[301].cons===null&&r.cmp[301].con===3.75,"1er conteo: base 3,75 cajas y 'sin consumo todavía'");
ok(run("conteoInsumos('k1','PA',i0,ana)").repetido===true,"mismo clienteId no duplica");
ok(T_n("ConteosInsumos")===1,"una sola fila de conteo");
function T_n(h){ return sb.T[h].length }
// stock después del conteo = 3,75
d=run("_datosSinCache('PA',ana)");
ok(d.insumos.stock[301]===3.75,"stock = último conteo (3,75)");
ok(d.insumos.conteos.length===1&&d.insumos.ultimoTs>0,"conteos guardados en el payload");
// retrocedo el conteo 12 días para simular el tiempo
sb.T.ConteosInsumos[0].ts=AHORA-12*DIA;
// ingreso de 2 cajas (hace 5 días)
r=run("ingresoInsumos('g4','PA',{301:2},'Proveedor Chile',ana)"); ok(r.ok,"ingreso de 2 cajas: "+(r.error||""));
sb.T.Registros[0].ts=AHORA-5*DIA;
d=run("_datosSinCache('PA',ana)");
ok(d.insumos.stock[301]===5.75&&d.insumos.ing[301]===2,"stock = conteo + ingresos (5,75)");
ok(d.registros.some(x=>x.subtipo==="insumos"),"el ingreso aparece en los registros (Historial)");
ok(!("301" in d.sabores.reduce((a,s)=>(a[s.id]=1,a),{})),"y el insumo sigue sin estar en sabores");
// 2º conteo: contó 3 cerradas + 3/4  => consumo = 3,75 + 2 - 3,75 = 2 cajas = 4000 u
sb.i6={301:{c:3,n:.75},302:{c:5,n:.5}};
r=run("conteoInsumos('k2','PA',i6,ana)");
ok(r.ok&&r.cmp[301].deb===5.75&&r.cmp[301].cons===2&&r.cmp[301].dias===12,"2º conteo: debería haber 5,75, consumo 2 cajas en 12 días");
ok(r.cmp[302].hab===null&&r.cmp[302].cons===null,"un insumo nuevo (302) en su primer conteo no tiene consumo");
// negativo
sb.T.ConteosInsumos.forEach(c=>c.ts=AHORA-20*DIA); sb.T.Registros.forEach(x=>x.ts=AHORA-10*DIA);
sb.i7={301:{c:9,n:0}};
r=run("conteoInsumos('k3','PA',i7,ana)");
ok(r.ok&&r.cmp[301].cons<0&&r.cmp[301].neg===true,"consumo negativo queda marcado: "+r.cmp[301].cons);
// planta: solo cajas completas; sin abierta
sb.p1={301:{c:40,n:.5}};
r=run("conteoInsumos('p1','Planta',p1,ana)");
ok(r.ok&&r.cmp[301].con===40,"planta: el nivel de abierta se ignora (40 cajas)");
// planta envía por traslado (registrar salida transferencia) y baja el stock de insumos
run("_esDeposito=function(l){return l==='Planta'}; _TRASLADO_INTERNO=true");
r=run("registrar('e1','salida','Planta',{301:15},'',ana,'','transferencia','Traslado a PA')");
ok(r.ok,"traslado: salida de 15 cajas desde la planta: "+(r.error||""));
d=run("_datosSinCache('Planta',ana)"); ok(d.insumos.stock[301]===25,"planta: 40 − 15 enviadas = 25");
r=run("registrar('e2','salida','Planta',{301:30},'',ana,'','transferencia','Traslado a PA')");
ok(!r.ok&&/stock/i.test(r.error),"planta no puede enviar más de lo que tiene: "+(r.error||"").slice(0,60));
run("_TRASLADO_INTERNO=false");
// recibir en el local: ingreso transferencia suma
r=run("registrar('e3','ingreso','PA',{301:15},'',ana,'','transferencia','Traslado de Planta')");
ok(r.ok,"el local recibe: "+(r.error||""));
// insumos en un local que no los lleva por registrar
r=run("registrar('e4','ingreso','Sin',{301:1},'R',ana)"); ok(!r.ok&&/no lleva insumos/.test(r.error),"registrar rechaza insumos en local sin el interruptor");
// panel de Locales
run("T.Locales[0].lleva_insumos='SI'");
let o=run("_opcionesDeLocal(T.Locales[2])"); ok(o.lleva_insumos===false&&o.lleva_icepops===true,"panel: insumos arranca apagado, el resto de los rubros prendido");
ok(run("LOCAL_OPCIONES").includes("lleva_insumos"),"panel: lleva_insumos es una opción editable");
console.log(f?("\n"+f+" FALLAS"):"\nTODO OK"); process.exit(f?1:0);
