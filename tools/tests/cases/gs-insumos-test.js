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
   _actualizarCrudo=function(n,id,c){var f=(T[n]||[]).filter(function(x){return String(x.id)===String(id)})[0]; if(!f) return {ok:false,error:"no id"}; Object.assign(f,c); return {ok:true}};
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
// Traslado completo Planta → local con trasladoEnviar/trasladoRecibir (insumos, de punta a punta)
sb.T.Traslados=[]; sb.ana2={id:"e1",nombre:"Ana",rol:"admin",local:"PA"};
run(`_leerTraslados=function(){return T.Traslados.map(function(x){return Object.assign({},x)})}; _hojaTraslados=function(){return {}};
 _actualizarCrudo=function(n,id,c){var t=T[n].filter(function(x){return String(x.id)===String(id)})[0]; Object.assign(t,c); return {ok:true}}`);
const ant=T_n("Registros");
r=run("trasladoEnviar('t1','Planta','PA',{301:10},ana2)"); ok(r.ok,"envío de insumos Planta → local: "+(r.error||"")); sb.tid=r.id;
d=run("_datosSinCache('Planta',ana2)"); ok(d.insumos.stock[301]===15,"envío: la planta descuenta las cajas (25 − 10 = 15)");
r=run("trasladoEnviar('t2','Planta','PA',{301:99},ana2)"); ok(!r.ok&&/stock/i.test(r.error),"envío que supera el stock de la planta se rechaza: "+(r.error||"").slice(0,50));
r=run("trasladoEnviar('t3','Planta','Sin',{301:1},ana2)"); ok(!r.ok&&/no lleva insumos|destino/i.test(r.error),"un destino que no lleva insumos no recibe el envío: "+(r.error||"").slice(0,60));
d=run("_datosSinCache('PA',ana2)"); const antesPA=d.insumos.stock[301];
r=run("trasladoRecibir(tid,{301:9},ana2)"); ok(r.ok&&r.diferencia===1,"recibir con 1 caja de menos de un insumo: diferencia 1");
d=run("_datosSinCache('PA',ana2)"); ok(d.insumos.stock[301]===antesPA+9,"el local suma lo recibido a su stock de insumos ("+antesPA+" → "+d.insumos.stock[301]+")");
ok(d.registros.some(x=>x.subtipo==="transferencia"&&x.tipo==="ingreso"),"la recepción queda como ingreso (transferencia) en el Historial del local");
r=run("trasladoDiferencia(tid,'devolver','No llegó',ana2)"); ok(r.ok,"la diferencia de un insumo se devuelve a la planta: "+(r.error||""));
d=run("_datosSinCache('Planta',ana2)"); ok(d.insumos.stock[301]===16,"planta: tras devolver la caja que faltó, 15 + 1 = 16");
run("T.Locales.forEach(function(l){ if(l.nombre==='Planta') l.lleva_insumos='SI' })");
// resumen de lugares: los insumos (cajas) no se suman a las unidades de helado
run("_localesDe=function(){return ['PA','Planta']}");
r=run("trasladosLista('PA',ana2)"); ok(r.ok&&r.resumen&&r.resumen.filter(function(x){return x.local==='Planta'})[0].unidades===0,"resumen de lugares: las cajas de insumos no cuentan como unidades de helado");
// insumos en un local que no los lleva por registrar
r=run("registrar('e4','ingreso','Sin',{301:1},'R',ana)"); ok(!r.ok&&/no lleva insumos/.test(r.error),"registrar rechaza insumos en local sin el interruptor");
// panel de Locales
run("T.Locales[0].lleva_insumos='SI'");
let o=run("_opcionesDeLocal(T.Locales[2])"); ok(o.lleva_insumos===false&&o.lleva_icepops===true,"panel: insumos arranca apagado, el resto de los rubros prendido");
ok(run("LOCAL_OPCIONES").includes("lleva_insumos"),"panel: lleva_insumos es una opción editable");

// ---- 1.154.0: carga inicial (primer ingreso con la caja abierta) y primer conteo contra ingresos
montar(); sb.T.Locales.forEach(function(l){ l.deposito=undefined }); run("_esDeposito=function(l){return l==='Planta'}");
r=run("ingresoInsumos('b1','PA',{301:2},'',ana,{301:.75})");
ok(r.ok&&sb.T.Registros.length===1&&sb.T.ConteosInsumos.length===1&&sb.T.ConteosInsumos[0].tipo==="base","primer ingreso con abierta: guarda el ingreso y un punto de partida (base)");
ok(JSON.parse(sb.T.ConteosInsumos[0].cajas)[301]===2.75&&sb.T.ConteosInsumos[0].ts===sb.T.Registros[0].ts,"la base = cerradas que llegan + abierta (2,75), con el mismo ts del ingreso");
d=run("_datosSinCache('PA',ana)");
ok(d.insumos.stock[301]===2.75&&!d.insumos.ing[301],"stock = base 2,75 (el ingreso no se suma dos veces)");
ok(d.insumos.conteos.length===0&&d.insumos.ultimoTs===0,"la base NO es un conteo: sin «último conteo» ni movimientos de conteo");
ok(d.insumos.ult[301]&&d.insumos.ult[301].base===true,"ult marca el punto de partida como base");
r=run("ingresoInsumos('b2','PA',{301:1},'',ana,{301:.5})"); ok(!r.ok&&/primera vez/.test(r.error),"la carga inicial solo vale la primera vez: "+(r.error||"").slice(0,70));
r=run("ingresoInsumos('b3','PA',{303:5},'',ana,{303:.5})"); ok(!r.ok&&/por caja/.test(r.error),"abierta en un insumo por unidad se rechaza");
r=run("ingresoInsumos('b4','Planta',{302:5},'',ana,{302:.5})"); ok(!r.ok&&/por caja/.test(r.error),"abierta en la Planta se rechaza");
r=run("ingresoInsumos('b5','PA',{302:5},'',ana,{302:.4})"); ok(!r.ok&&/nivel/.test(r.error),"nivel inválido se rechaza");
r=run("ingresoInsumos('b6','PA',{},'',ana,{302:0})"); ok(r.ok&&sb.T.Registros.length===1&&JSON.parse(sb.T.ConteosInsumos[1].cajas)[302]===0,"solo nivel (Vacía), sin cajas: base 0 y sin ingreso vacío");
r=run("ingresoInsumos('b1','PA',{301:2},'',ana,{301:.75})"); ok(r.repetido===true||!r.ok,"mismo clienteId no duplica");
sb.T.ConteosInsumos.forEach(function(c){ c.ts=AHORA-10*DIA }); sb.T.Registros.forEach(function(x){ x.ts=AHORA-10*DIA });
r=run("ingresoInsumos('b7','PA',{301:1},'',ana)"); ok(r.ok,"siguiente ingreso: solo cajas"); sb.T.Registros[sb.T.Registros.length-1].ts=AHORA-4*DIA;
sb.q1={301:{c:3,n:.25}};
r=run("conteoInsumos('q1','PA',q1,ana)");
ok(r.ok&&r.cmp[301].hab===2.75&&r.cmp[301].ing===1&&r.cmp[301].deb===3.75&&r.cmp[301].con===3.25&&r.cmp[301].cons===.5&&r.cmp[301].base===true&&r.cmp[301].dias===10,"1er conteo contra la base: había 2,75 + 1 = 3,75, contó 3,25 → consumo 0,5 en 10 días");
// sin base: solo ingresos
montar(); run("_esDeposito=function(l){return l==='Planta'}");
run("ingresoInsumos('s1','PA',{301:2},'',ana)"); sb.T.Registros[0].ts=AHORA-8*DIA; run("ingresoInsumos('s2','PA',{301:1},'',ana)"); sb.T.Registros[1].ts=AHORA-3*DIA;
sb.q2={301:{c:2,n:.5}};
r=run("conteoInsumos('q2','PA',q2,ana)");
ok(r.ok&&r.cmp[301].hab===0&&r.cmp[301].ing===3&&r.cmp[301].deb===3&&r.cmp[301].cons===.5&&r.cmp[301].ini===true&&r.cmp[301].dias===8&&r.cmp[301].desde===sb.T.Registros[0].ts,"1er conteo contra ingresos (sin base): había 0 + 3 = 3, contó 2,5 → consumo 0,5 en 8 días");
sb.q3={301:{c:5,n:0}}; montar(); run("ingresoInsumos('n1','PA',{301:2},'',ana)"); sb.T.Registros[0].ts=AHORA-5*DIA;
r=run("conteoInsumos('q3','PA',q3,ana)"); ok(r.ok&&r.cmp[301].neg===true&&r.cmp[301].cons===-3,"si el consumo da negativo se marca");
montar(); r=run("conteoInsumos('q4','PA',q3,ana)"); ok(r.ok&&r.cmp[301].hab===null&&r.cmp[301].cons===null&&!r.cmp[301].ini,"sin ingresos ni base: sigue siendo «primer conteo» (sin consumo)");
d=run("_datosSinCache('PA',ana)"); ok(d.insumos.conteos.length===1&&d.insumos.ultimoTs>0,"un conteo real sí figura como último conteo");

// ---- 1.157.0: primer ingreso SIN marcar nivel = base con nivel 0 (sin caja abierta)
montar(); run("_esDeposito=function(l){return l==='Planta'}");
r=run("ingresoInsumos('z0','PA',{301:10,302:10},'',ana,{301:0,302:0})");
ok(r.ok&&sb.T.ConteosInsumos.length===1&&sb.T.ConteosInsumos.every(function(c){return c.tipo==="base"})&&JSON.parse(sb.T.ConteosInsumos[0].cajas)[301]===10&&JSON.parse(sb.T.ConteosInsumos[0].items)[301].n===0,"primer ingreso con nivel 0: base de 10 cajas sin abierta");
run("ingresoInsumos('z1','PA',{301:1},'',ana)"); sb.T.Registros.forEach(function(x,k){ x.ts=AHORA-(k?3:10)*DIA }); sb.T.ConteosInsumos.forEach(function(c){ c.ts=AHORA-10*DIA });
sb.qz={301:{c:10,n:.5}};
r=run("conteoInsumos('qz','PA',qz,ana)");
ok(r.ok&&r.cmp[301].hab===10&&r.cmp[301].ing===1&&r.cmp[301].deb===11&&r.cmp[301].con===10.5&&r.cmp[301].cons===.5&&r.cmp[301].base===true,"conteo: Stock inicial 10 + ingreso 1 = debería haber 11 vs contó 10,5 → consumo 0,5");
run("ingresoInsumos('z2','PA',{301:1},'',ana,{301:0})"); // ya tiene datos: no es carga inicial
r=run("ingresoInsumos('z3','PA',{301:1},'',ana,{301:0})"); ok(!r.ok&&/primera vez/.test(r.error),"con nivel 0 tampoco vale la carga inicial si ya hay conteo o ingresos");
// compat: base con nivel previo y mixto (302 base nivel 0, 303 por unidad sin abiertas)
montar(); run("_esDeposito=function(l){return l==='Planta'}");
r=run("ingresoInsumos('z4','PA',{301:2,303:5},'',ana,{301:.75})"); ok(r.ok&&sb.T.ConteosInsumos.length===1&&JSON.parse(sb.T.ConteosInsumos[0].cajas)[301]===2.75,"ingreso mixto: base solo para el insumo por caja; el por unidad queda como ingreso");

// ---- 1.155.0: la carga inicial se ve (cargas) y se corrige mientras no haya conteo
montar(); run("_esDeposito=function(l){return l==='Planta'}");
sb.sup={id:"e9",nombre:"Sup",rol:"supervisor"}; sb.tur={id:"e8",nombre:"Tur",rol:"turno",local:"PA"};
run("ingresoInsumos('k1','PA',{301:2,302:1},'',ana,{301:.75})"); // 301 con base (2+¾); 302 solo ingreso
d=run("_datosSinCache('PA',ana)");
ok(d.insumos.cargas.length===1&&d.insumos.cargas[0].cajas[301]===2.75&&d.insumos.cargas[0].empleado==="Ana"&&d.insumos.puedeCorregir===true,"carga inicial: aparece en insumos.cargas y puedeCorregir=true");
ok(d.insumos.conteos.length===0&&d.insumos.ultimoTs===0,"la carga inicial sigue sin ser conteo ni «último conteo»");
const cid=sb.T.ConteosInsumos[0].id;
sb.k1={301:{c:5,n:.5}};
r=run("corregirCargaInicial('PA',"+cid+",k1,cola)"); ok(!r.ok&&/responsable/.test(r.error),"colaborador no corrige");
r=run("corregirCargaInicial('Sin',"+cid+",k1,ana)"); ok(!r.ok&&/no lleva insumos/.test(r.error),"local sin insumos se rechaza");
sb.k2={301:{c:5,n:.3}}; r=run("corregirCargaInicial('PA',"+cid+",k2,ana)"); ok(!r.ok&&/nivel/.test(r.error),"nivel fuera de pasos de .25 se rechaza");
sb.k3={301:{c:-1,n:0}}; r=run("corregirCargaInicial('PA',"+cid+",k3,ana)"); ok(!r.ok,"cajas negativas se rechazan");
sb.k4={301:{c:2.5,n:0}}; r=run("corregirCargaInicial('PA',"+cid+",k4,ana)"); ok(!r.ok,"cajas no enteras se rechazan");
sb.k5={302:{c:1,n:0}}; r=run("corregirCargaInicial('PA',"+cid+",k5,ana)"); ok(!r.ok&&/no figura/.test(r.error),"un insumo que no estaba en la carga inicial se rechaza");
sb.k6={303:{c:1,n:0}}; r=run("corregirCargaInicial('PA',"+cid+",k6,ana)"); ok(!r.ok,"insumo «por unidad» no se corrige acá");
r=run("corregirCargaInicial('PA',999,k1,ana)"); ok(!r.ok&&/No se encontró/.test(r.error),"carga inexistente se rechaza");
r=run("corregirCargaInicial('Planta',"+cid+",k1,ana)"); ok(!r.ok,"Planta se rechaza");
run("AUD=[]; _auditar=function(a){AUD.push(a)}"); r=run("corregirCargaInicial('PA',"+cid+",k1,tur)"); ok(r.ok&&run("AUD").indexOf("corregir_carga_inicial")>=0,"auditoría: corregir_carga_inicial; ")&&ok(r.ok,"responsable de turno corrige: "+(r.error||""));
ok(JSON.parse(sb.T.ConteosInsumos[0].cajas)[301]===5.5&&JSON.parse(sb.T.ConteosInsumos[0].items)[301].c===5&&sb.T.ConteosInsumos[0].corregido_por==="Tur"&&sb.T.ConteosInsumos[0].corregido_ts>0,"la base queda en 5,5 con quién y cuándo corrigió");
ok(JSON.parse(sb.T.ConteosInsumos[0].items_original)[301].c===2,"se conserva el original");
ok(JSON.parse(sb.T.Registros[0].items)[301]===5&&JSON.parse(sb.T.Registros[0].items)[302]===1&&sb.T.Registros[0].total===6,"el ingreso asociado se ajusta (301=5) y no toca el resto (302=1)");
d=run("_datosSinCache('PA',ana)"); ok(d.insumos.stock[301]===5.5&&d.insumos.stock[302]===1&&d.insumos.cargas[0].corregidoPor==="Tur","stock recalculado: 5,5 (sin sumar el ingreso dos veces)");
sb.k7={301:{c:0,n:.25}}; r=run("corregirCargaInicial('PA',"+cid+",k7,sup)"); ok(r.ok&&JSON.parse(sb.T.Registros[0].items)[301]===undefined&&sb.T.Registros[0].total===1,"supervisor corrige a 0 cerradas: se saca el renglón del ingreso");
ok(JSON.parse(sb.T.ConteosInsumos[0].items_original)[301].c===2,"el original sigue siendo el primero");
// conteo posterior contra la base corregida
sb.T.ConteosInsumos.forEach(function(c){ c.ts=AHORA-10*DIA }); sb.T.Registros.forEach(function(x){ x.ts=AHORA-10*DIA });
sb.k8={301:{c:0,n:0}}; r=run("conteoInsumos('kq','PA',k8,ana)"); ok(r.ok&&r.cmp[301].hab===.25&&r.cmp[301].cons===.25,"el primer conteo compara contra la base corregida (había 0,25)");
r=run("corregirCargaInicial('PA',"+cid+",k1,ana)"); ok(!r.ok&&/fija/.test(r.error),"después del primer conteo el servidor rechaza la corrección");
d=run("_datosSinCache('PA',ana)"); ok(d.insumos.puedeCorregir===false,"después del primer conteo puedeCorregir=false");
// ingreso asociado inexistente (solo nivel) → se crea si suben las cerradas
montar(); run("_esDeposito=function(l){return l==='Planta'}"); run("ingresoInsumos('z1','PA',{},'',ana,{302:.5})");
ok(sb.T.Registros.length===0,"solo nivel: sin ingreso"); sb.z1={302:{c:3,n:.5}};
r=run("corregirCargaInicial('PA',"+sb.T.ConteosInsumos[0].id+",z1,ana)"); ok(r.ok&&sb.T.Registros.length===1&&JSON.parse(sb.T.Registros[0].items)[302]===3&&sb.T.Registros[0].ts===sb.T.ConteosInsumos[0].ts,"si la carga no tenía ingreso y suben las cerradas, se crea con el mismo ts");
d=run("_datosSinCache('PA',ana)"); ok(d.insumos.stock[302]===3.5,"stock = 3,5 sin duplicar");

// ===== 1.156.0: anular / eliminar un INGRESO de insumos =====
vm.runInContext("_eliminarCrudo=function(n,id){var a=T[n]; var i=a.findIndex(function(x){return String(x.id)===String(id)}); if(i<0) return {ok:false,error:'no'}; a.splice(i,1); return {ok:true}}",sb);
sb.adm={id:"a1",nombre:"Adm",rol:"admin"};
// (a) ingreso anterior al último conteo de insumos: no se bloquea (el conteo ya reemplazó el stock)
montar(); run("ingresoInsumos('e1','PA',{301:5},'',ana)"); sb.T.Registros[0].ts=AHORA-5*DIA;
sb.T.ConteosInsumos.push({id:900,local:"PA",ts:AHORA-2*DIA,items:JSON.stringify({301:{c:1,n:0}}),cajas:JSON.stringify({301:1}),tipo:""});
ok(run("_negativosSiSeQuita('PA','ingreso',{301:5},"+(AHORA-5*DIA)+")").length===0,"ingreso anterior al conteo de insumos: no se bloquea");
r=run("eliminarRegistro("+sb.T.Registros[0].id+",adm)"); ok(r.ok,"eliminar ingreso anterior al conteo: OK "+(r.error||""));
// (b) ingreso posterior al conteo con stock suficiente
montar(); sb.T.ConteosInsumos.push({id:900,local:"PA",ts:AHORA-5*DIA,items:JSON.stringify({301:{c:1,n:0}}),cajas:JSON.stringify({301:1}),tipo:""});
run("ingresoInsumos('e2','PA',{301:3},'',ana)"); sb.T.Registros[0].ts=AHORA-1*DIA;
ok(run("_negativosSiSeQuita('PA','ingreso',{301:3},"+(AHORA-1*DIA)+")").length===0,"ingreso posterior sin consumo: se puede quitar (stock 4 → 1)");
r=run("eliminarRegistro("+sb.T.Registros[0].id+",adm)"); ok(r.ok,"eliminar ingreso posterior con stock suficiente: OK");
// (c) ingreso posterior que dejaría negativo: bloqueado con el NOMBRE del insumo
montar(); sb.T.ConteosInsumos.push({id:900,local:"PA",ts:AHORA-5*DIA,items:JSON.stringify({301:{c:0,n:0}}),cajas:JSON.stringify({301:0}),tipo:""});
run("ingresoInsumos('e3','PA',{301:3,302:2},'',ana)"); sb.T.Registros[0].ts=AHORA-1*DIA;
sb.T.Registros.push({id:777,tipo:"salida",local:"PA",ts:AHORA-DIA/2,items:JSON.stringify({301:2}),anulado_ts:"",subtipo:"traslado"});
let neg=run("_negativosSiSeQuita('PA','ingreso',{301:3,302:2},"+(AHORA-1*DIA)+")");
ok(neg.length===1&&neg[0]==="Servilletas","negativo: nombra «Servilletas» y no «Sabor 301»: "+neg.join(","));
r=run("eliminarRegistro("+sb.T.Registros[0].id+",adm)"); ok(!r.ok&&/Servilletas/.test(r.error)&&!/Sabor 30/.test(r.error),"eliminar bloqueado con el nombre del insumo: "+(r.error||"").slice(0,120));
// anular el envío (salida) nunca bloquea
ok(run("_negativosSiSeQuita('PA','salida',{301:2},"+(AHORA-DIA/2)+")").length===0,"anular un envío (salida) nunca deja negativo");
// (d) carga inicial: ni anular ni eliminar por esta vía
montar(); run("ingresoInsumos('c1','PA',{301:2},'',ana,{301:.5})");
r=run("eliminarRegistro("+sb.T.Registros[0].id+",adm)"); ok(!r.ok&&/Corregir/.test(r.error),"carga inicial: eliminar rechazado con mensaje claro: "+(r.error||""));
ok(run("_esCargaInicialInsumos('PA',"+sb.T.Registros[0].ts+")")===true&&run("_esCargaInicialInsumos('PA',1)")===false,"_esCargaInicialInsumos distingue la carga inicial");
// (e) helado sin cambios: ingreso de helado posterior al conteo con salida posterior → bloquea con el nombre del sabor
montar(); sb.T.Stock=[{local:"PA",base:JSON.stringify({1:0}),ts:AHORA-5*DIA,empleado:"x"}];
sb.T.Registros.push({id:50,tipo:"ingreso",local:"PA",ts:AHORA-3*DIA,items:JSON.stringify({1:4}),anulado_ts:""},{id:51,tipo:"salida",local:"PA",ts:AHORA-2*DIA,items:JSON.stringify({1:3}),anulado_ts:""});
neg=run("_negativosSiSeQuita('PA','ingreso',{1:4},"+(AHORA-3*DIA)+")"); ok(neg.length===1&&neg[0]==="Chocolate","helado: sigue bloqueando por nombre: "+neg.join(","));
ok(run("_negativosSiSeQuita('PA','ingreso',{1:4},"+(AHORA-6*DIA)+")").length===0,"helado: anterior al conteo no bloquea");

console.log(f?("\n"+f+" FALLAS"):"\nTODO OK"); process.exit(f?1:0);
