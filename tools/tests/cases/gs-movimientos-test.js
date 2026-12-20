// Servidor 1.148.0: movimientosOperacion (feed único de todos los locales + supervisión, con marcas) y movimientoRevisado.
const vm=require("vm"),fs=require("fs"),path=require("path");
const AR=3*3600000;
const ts=(d,h,m)=>Date.UTC(2026,10,d,h+3,m||0); // noviembre 2026, hora Argentina
const R=(id,tipo,local,t,items,extra)=>Object.assign({id:String(id),tipo,local,ts:String(t),items:JSON.stringify(items),anulado_por:"",anulado_ts:"",subtipo:"",vencimientos:"",kilos:"",empleado:"Ana",empleadoId:"10",remito:"",motivo:""},extra||{});
const reg=[
 R(1,"ingreso","Local A",ts(20,9),{1:10},{remito:"0007-1"}),
 R(2,"conteo","Local A",ts(20,10),{1:0,2:3}),                       // deja Frutilla (10) en 0
 R(3,"conteo","Local B",ts(20,10),{1:5}),R(4,"conteo","Local B",ts(20,10,10),{1:6}),R(5,"conteo","Local B",ts(20,10,20),{1:7}), // ráfaga
 R(6,"salida","Local C",ts(20,11),{1:2},{anulado_por:"Vale",anulado_ts:String(ts(20,11,5))}),
 R(7,"salida","Local C",ts(20,12),{1:1},{anulado_por:"Vale",anulado_ts:String(ts(20,12,5))}),
 R(8,"salida","Local C",ts(20,13),{1:3},{anulado_por:"Vale",anulado_ts:String(ts(20,13,5))}),
 R(9,"ingreso","Local D",ts(20,12),{3:2500}),                          // Geladot en gramos: 2,5 kg, no es error
 R(10,"salida","Local E",ts(21,12),{1:1}),                             // Local E tuvo salida reciente
 R(11,"salida","Local F",ts(15,12),{1:1}),                             // Local F: sin salidas hace más de 3 jornadas
 R(12,"conteo","Operaciones",ts(20,10),{1:1}),
 R(13,"ingreso","Local G",ts(20,12),{2:12},{kilos:'{"2":144}'}),       // 12 vasquetas con 144 kg: 12 kg c/u = límite
 R(14,"ingreso","Local G",ts(20,13),{2:2},{kilos:'{"2":40}'}),         // 20 kg por vasqueta: imposible
 R(15,"salida","Local A",ts(21,11),{1:1},{subtipo:"desperdicio"}),
 R(16,"ingreso","Local H",ts(20,12),{2:700}),                           // 700 vasquetas, lo normal 12
 R(17,"salida","Local E",ts(21,13),{1:1},{subtipo:"venta",empleado:"Beto",empleadoId:"11"}),
 R(18,"salida","Local E",ts(20,13),{1:1},{subtipo:"giftcard",empleado:"Beto",empleadoId:"11"}),
 R(19,"salida","Local A",ts(21,14),{1:1},{subtipo:"sincargo",empleado:"Ana"}),
 R(20,"salida","Local A",ts(21,15),{1:1},{subtipo:"baja",empleado:"Ana"}),
 R(21,"salida","Local A",ts(21,16),{1:1},{subtipo:"transferencia",empleado:"Ana"}),  // no es salida de chocolatería
 R(22,"salida","Local E",ts(21,17),{1:1},{subtipo:"evento",empleado:"Beto",empleadoId:"11"}),
 R(23,"salida","Local E",ts(21,18),{1:1},{subtipo:"venta",empleado:"Beto",empleadoId:"11",anulado_por:"Vale",anulado_ts:String(ts(21,18,5))}) // anulada: no cuenta
];
const sab=[{id:"1",nombre:"Frutilla",tipo:"v",familia:"vasquetas"},{id:"2",nombre:"Dulce",tipo:"v",familia:"vasquetas"},{id:"3",nombre:"Geladot Frutilla",tipo:"g",familia:"icepops"}];
const locs=["Local A","Local B","Local C","Local D","Local E","Local F","Local G","Local H","Operaciones","Local Z"].map(n=>({nombre:n,activo:"SI",deposito:"",operaciones:n==="Operaciones"?"SI":"",venta_dia:["Local A","Local B","Local E","Local F"].indexOf(n)!==-1?"SI":"",lleva_chocolateria:n==="Local F"?"NO":""}));
const emp=[{id:"10",nombre:"Ana",rol:"encargado"},{id:"1",nombre:"Gabi",rol:"admin"},{id:"2",nombre:"Fabri",rol:"supervisor"}];
const aud=[
 {ts:String(ts(21,18)),accion:"reabrir_conteo_inicial",actorId:"1",actor:"Gabi",detalle:"Local A: reabrió el conteo. Motivo: retiros sin cargar"},
 {ts:String(ts(21,19)),accion:"reset_pin",actorId:"2",actor:"Fabri",detalle:"PIN de Ana en Local B"},
 {ts:String(ts(21,20)),accion:"inventado_raro",actorId:"2",actor:"Fabri",detalle:"algo"},
 {ts:String(ts(21,21)),accion:"toggle_sabor_local",actorId:"10",actor:"Ana",detalle:"Desactivó el sabor 1 en Local A"},   // actor responsable: no es supervisión
 {ts:String(ts(21,22)),accion:"anular",actorId:"2",actor:"Fabri",detalle:"x"},                                            // ruido omitido
 {ts:String(ts(1,12)),accion:"reset_pin",actorId:"2",actor:"Fabri",detalle:"viejo fuera del período"}
];
let rev=[["clave","quien","ts"]];
const hojaRev={getLastRow:()=>rev.length,appendRow:r=>{rev.push(r)},getRange:()=>{const o={setValues(){return o},setFontWeight(){return o},setBackground(){return o},setFontColor(){return o}};return o},setFrozenRows(){}};
let hojaCreada=false;
const sb={console,Date,Math,JSON,String,Number,Array,Object,RegExp,
 CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){},removeAll(){}})},
 PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},
 SpreadsheetApp:{flush(){},getActiveSpreadsheet:()=>({getSheetByName:n=>n==="MovRevisados"&&hojaCreada?hojaRev:null,insertSheet:()=>{hojaCreada=true;return hojaRev}})},
 LockService:{getScriptLock:()=>({waitLock(){},tryLock(){},releaseLock(){}})},
 Utilities:{formatDate:(d,tz,f)=>{const x=new Date(d.getTime()-AR),p=n=>String(n).padStart(2,"0");return f==="yyyy-MM-dd"?x.getUTCFullYear()+"-"+p(x.getUTCMonth()+1)+"-"+p(x.getUTCDate()):p(x.getUTCDate())+"/"+p(x.getUTCMonth()+1)+" "+p(x.getUTCHours())+":"+p(x.getUTCMinutes())}}};
vm.createContext(sb); vm.runInContext(fs.readFileSync(path.join(__dirname,"..","..","..","apps-script/Code.gs"),"utf8"),sb);
const dup=a=>a.map(x=>Object.assign({},x));
sb._leerCrudo=h=>h==="Sabores"?dup(sab):h==="Registros"?dup(reg):h==="Locales"?dup(locs):h==="Empleados"?dup(emp):h==="Auditoria"?dup(aud):[];
sb._filasComoObjetos=()=>rev.slice(1).map(r=>({clave:r[0],quien:r[1],ts:r[2]}));
sb._auditar=()=>{};
sb.admin={id:"1",nombre:"Gabi",rol:"admin"}; sb.sup={id:"2",nombre:"Fabri",rol:"supervisor"};
sb.Date=Date; Date.now=()=>ts(22,12);
const run=c=>vm.runInContext(c,sb);
let f=0; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA")+" "+m); if(!c)f++};
sb.p1={desde:"2026-11-16",hasta:"2026-11-22"};
let r=run("movimientosOperacion(p1,admin)");
ok(r.ok,"responde ok: "+(r.error||""));
const por=(id)=>(r.items||[]).find(x=>x.id===String(id));
const flag=(id,m)=>por(id)&&por(id).flags.some(x=>m.test(x.motivo));
ok(r.items.some(x=>x.local==="Local A")&&r.items.some(x=>x.local==="Local C")&&r.items.some(x=>x.local==="Local G"),"trae movimientos de varios locales");
ok(!r.items.some(x=>x.local==="Operaciones"),"ignora Operaciones");
ok(r.items.every((x,i,a)=>!i||a[i-1].ts>=x.ts),"viene ordenado del más nuevo al más viejo");
ok(por(1)&&por(1).kind==="ingreso"&&/Remito 0007-1/.test(por(1).resumen)&&/Frutilla 10/.test(por(1).resumen),"un ingreso trae remito y sabores con nombre");
ok(por(1).rol==="encargado"&&por(1).empleado==="Ana","trae quién y su rol");
ok(flag(2,/dejó en 0/i)&&por(2).flags[0].nivel==="grave","conteo que deja en 0 un sabor con 10 → grave");
ok(!por(3).flags.some(x=>/dejó en 0/.test(x.motivo)),"un conteo que no deja nada en 0 no se marca");
ok(flag(3,/3 conteos/)&&flag(5,/3 conteos/),"ráfaga: 3 conteos el mismo día en el mismo local");
ok(flag(6,/3 anulaciones/)&&flag(8,/3 anulaciones/)&&por(6).kind==="anulado"&&/anulado por Vale/.test(por(6).resumen),"3 anulaciones de la misma persona el mismo día");
ok(!por(9).flags.length&&/2,5 kg/.test(por(9).resumen),"Geladot en 2.500 g se ve como 2,5 kg y no es error");
ok(flag(14,/imposible/i)&&por(14).flags[0].nivel==="grave","20 kg por vasqueta en un ingreso → números imposibles");
ok(!por(13).flags.length,"12 kg por vasqueta no se marca");
ok(flag(16,/unidades equivocadas/i),"700 donde lo normal es ~12 → unidades equivocadas");
ok(por(15).kind==="salida"&&por(15).etiqueta==="desperdicio","el desperdicio es una salida con su etiqueta");
const sin=r.items.filter(x=>x.kind==="sincargar").map(x=>x.local);
ok(sin.indexOf("Local F")!==-1&&sin.indexOf("Local E")===-1&&sin.indexOf("Local Z")===-1,"sin cargar: Local F sí, Local E (salida reciente) y Local Z (sin movimientos nunca) no");
ok(r.sinCargar===sin.length,"el contador de sin cargar coincide");
const sup=r.items.filter(x=>x.sup);
ok(sup.length===3&&sup.every(x=>x.kind==="sup"),"supervisión: 3 acciones (sin el ruido, sin lo del responsable, sin lo fuera del período)");
ok(sup.some(x=>x.etiqueta==="Reabrió un conteo"&&x.empleado==="Gabi"&&x.local==="Local A"),"reabrir conteo con quién y local");
ok(sup.some(x=>x.etiqueta==="inventado_raro"),"una acción desconocida va con la clave tal cual");
ok(r.paraRevisar>=7,"cuenta los ítems para revisar ("+r.paraRevisar+")");
// chocolatería
ok(por(17).choco===true&&por(17).etiqueta==="venta del día"&&por(17).kind==="evento","venta del día lleva choco:true (kind sin cambios)");
ok([18,19,20].every(i=>por(i).choco===true),"gift card, sin cargo y baja llevan choco:true");
ok(!por(21).choco&&por(21).etiqueta==="transferencia enviada"&&!por(15).choco,"transferencia y desperdicio no son chocolatería");
ok(por(22).kind==="salida"&&por(22).etiqueta==="evento / food truck"&&!por(22).choco,"evento / food truck: etiqueta nueva, kind salida");
ok(!por(23).choco,"una carga anulada no es choco");
const ch=r.choco;
ok(ch&&Array.isArray(ch.cargas),"la respuesta trae el bloque choco");
const cb=ch.cargas.find(c=>c.empleado==="Beto"&&c.local==="Local E"), ca=ch.cargas.find(c=>c.empleado==="Ana"&&c.local==="Local A");
ok(cb&&cb.n===2&&cb.ultimoTs===ts(21,13),"Beto en Local E: 2 cargas, última 21/11 13:00");
ok(ca&&ca.n===2&&ch.cargas.length===2,"Ana en Local A: 2 cargas (sin transferencia) y solo 2 filas");
ok(ch.cargas[0].n>=ch.cargas[1].n,"ordenado por cantidad de cargas");
ok(JSON.stringify(ch.sinCargar)==='["Local B"]',"sin cargar choco: solo Local B (F no lleva chocolatería, Z sin venta del día) "+JSON.stringify(ch.sinCargar));
// revisado
ok(!run('movimientoRevisado("2|cero",sup)').ok,"el supervisor no puede marcar revisado");
const rv=run('movimientoRevisado("2|cero",admin)');
ok(rv.ok&&rv.revisado.q==="Gabi"&&hojaCreada&&rev.length===2,"el admin marca revisado y se crea la hoja MovRevisados");
run('movimientoRevisado("2|cero",admin)'); ok(rev.length===2,"marcar dos veces no duplica");
const antes=r.paraRevisar; r=run("movimientosOperacion(p1,admin)");
ok(por(2).flags[0].revisado&&por(2).flags[0].revisado.q==="Gabi"&&por(2).pendiente===false&&r.paraRevisar===antes-1,"lo revisado queda marcado y no cuenta como para revisar");
ok(!run('movimientoRevisado("",admin)').ok,"rechaza una clave vacía");
// permisos y períodos
ok(!run("movimientosOperacion(p1,sup)").ok,"el supervisor no puede ver Movimientos");
ok(!run('movimientosOperacion({desde:"2026-01-01",hasta:"2026-11-22"},admin)').ok,"más de 60 días se rechaza");
ok(!run('movimientosOperacion({desde:"2026-11-22",hasta:"2026-11-16"},admin)').ok,"fechas al revés se rechazan");
r=run('movimientosOperacion({desde:"2026-11-21",hasta:"2026-11-21"},admin)');
ok(r.ok&&r.items.every(x=>x.ts>=Date.UTC(2026,10,21,7)&&x.ts<Date.UTC(2026,10,22,7)),"un solo día: solo trae lo de esa jornada (04:00 a 04:00)");
r=run("movimientosOperacion({},admin)"); ok(r.ok&&r.desde&&r.hasta,"sin fechas usa los últimos 7 días");
console.log(f?"FALLAS "+f:"FALLAS 0"); process.exit(f?1:0);
