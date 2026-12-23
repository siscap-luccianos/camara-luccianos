// Code.gs: traslados Planta → local (enviar, recibir con diferencia, cancelar, resolver diferencia) y acceso multi-local.
const vm=require("vm"),fs=require("fs");
const sb={console,Date,Math,JSON,String,Number,Array,Object,isFinite,
 CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})},
 PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},
 SpreadsheetApp:{flush(){}},LockService:{getScriptLock:()=>({tryLock(){},releaseLock(){}})},Utilities:{getUuid:()=>"x",computeDigest:()=>[1,2],base64Encode:()=>"H",DigestAlgorithm:{SHA_256:1}}};
vm.createContext(sb); vm.runInContext(fs.readFileSync(require("path").join(__dirname,"..","..","..","apps-script/Code.gs"),"utf8"),sb);
let traslados=[], llamadas=[], audit=[], anulados=[];
const locales=[{nombre:"Planta",deposito:"SI",activo:"SI",pais:"Chile"},{nombre:"Alto Las Condes",activo:"SI",pais:"Chile",lleva_insumos:"SI"},{nombre:"Parque Arauco",activo:"SI",pais:"Chile"},{nombre:"Otra Planta",deposito:"SI",activo:"SI",pais:"Chile"},{nombre:"Operaciones",operaciones:"SI",activo:"SI"},{nombre:"Local Argentina",activo:"SI",pais:"Argentina"}];
sb._leerCrudo=h=>h==="Locales"?locales.map(x=>Object.assign({},x)):h==="Sabores"?[{id:"1",tipo:"v"},{id:"2",tipo:"v"},{id:"301",tipo:"c",familia:"insumos"}]:[];
sb._leerTraslados=()=>traslados.map(x=>Object.assign({},x));
sb._hojaTraslados=()=>({});
sb._escribirCrudo=(h,f)=>{const id=traslados.length+1;traslados.push(Object.assign({id:String(id)},f));return {ok:true,id}};
sb._actualizarCrudo=(h,id,c)=>{const t=traslados.filter(x=>String(x.id)===String(id))[0];Object.assign(t,c);return {ok:true}};
sb._leerUltimasFilas=()=>[]; sb._auditar=(...a)=>audit.push(a);
sb.registrarReal=sb.registrar;
sb.registrar=(cid,tipo,local,items,rem,emp,foto,sub,motivo)=>{llamadas.push({cid,tipo,local,items,sub,motivo,interno:sb._TRASLADO_INTERNO});return {ok:true,id:"r"+llamadas.length}};
sb.anular=(id,m)=>{anulados.push([id,m]);return {ok:true}};
sb._stockActualLocal=l=>l==="Planta"?{"1":30,"2":20}:{"1":5};
const run=c=>vm.runInContext(c,sb);
let f=0; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA")+" "+m); if(!c)f++};
const franq={id:"9",nombre:"Franq",rol:"encargado",local:"Alto Las Condes",locales_extra:"Parque Arauco, Planta"};
const respPA={id:"8",nombre:"RespPA",rol:"encargado",local:"Parque Arauco",locales_extra:"Planta"};
const colab={id:"7",nombre:"Col",rol:"colaborador",local:"Planta"};
const ext=e=>JSON.stringify(e);
let r;
// acceso multi-local
ok(run(`_localesDe(${ext(franq)})`).join("|")==="Alto Las Condes|Parque Arauco|Planta","_localesDe junta el local y los extra");
ok(run(`_puedeVerLocal(${ext(franq)},"Planta")`)===true && run(`_puedeVerLocal(${ext(respPA)},"Alto Las Condes")`)===false,"acceso: ve su planta y sus locales, no los ajenos");
// la planta no tiene consumo: una salida común se rechaza; el interno de traslado pasa
// la planta no tiene consumo: registrar() real rechaza una salida común de un depósito
r=run(`registrarReal("z1","salida","Planta",{"1":1},"",${ext(franq)},"","","")`); ok(!r.ok&&/no tiene consumo/.test(r.error),"una salida común de la planta se rechaza (solo se envía a un local)");
// enviar
r=run(`trasladoEnviar("c1","Planta","Alto Las Condes",{"1":12,"2":10},${ext(franq)})`);
ok(r.ok&&traslados.length===1&&traslados[0].estado==="pendiente","envío: crea el traslado pendiente");
ok(llamadas[0].tipo==="salida"&&llamadas[0].local==="Planta"&&llamadas[0].sub==="transferencia"&&llamadas[0].interno===true&&/Alto Las Condes/.test(llamadas[0].motivo),"envío: descuenta la planta con una salida «transferencia» (modo interno)");
r=run(`trasladoEnviar("c1","Planta","Alto Las Condes",{"1":12,"2":10},${ext(franq)})`);
ok(r.ok&&r.repetido&&traslados.length===1&&llamadas.length===1,"envío repetido (mismo clienteId) no duplica");
r=run(`trasladoEnviar("c2","Alto Las Condes","Parque Arauco",{"1":1},${ext(franq)})`); ok(!r.ok&&/no puede enviar/i.test(r.error),"un local común (sin traslado_con) no envía traslados");
r=run(`trasladoEnviar("c3","Planta","Planta",{"1":1},${ext(franq)})`); ok(!r.ok,"destino igual al origen se rechaza");
r=run(`trasladoEnviar("c4","Planta","Otra Planta",{"1":1},${ext(franq)})`); ok(!r.ok&&/no otra planta/.test(r.error),"el destino no puede ser otra planta");
r=run(`trasladoEnviar("c5","Planta","Operaciones",{"1":1},${ext(franq)})`); ok(!r.ok,"Operaciones no es destino");
r=run(`trasladoEnviar("c5b","Planta","Local Argentina",{"1":1},${ext(franq)})`); ok(!r.ok&&/mismo país/.test(r.error),"la planta de Chile no envía a un local de otro país");
r=run(`trasladoEnviar("c6","Planta","Alto Las Condes",{"1":1},${ext(colab)})`); ok(!r.ok&&/responsable/.test(r.error),"el colaborador no envía");
r=run(`trasladoEnviar("c7","Planta","Alto Las Condes",{"1":1},${ext({id:"5",nombre:"X",rol:"encargado",local:"Parque Arauco"})})`); ok(!r.ok&&/acceso/.test(r.error),"sin acceso a la planta no envía");
r=run(`trasladoEnviar("c8","Planta","Alto Las Condes",{"1":1.5},${ext(franq)})`); ok(!r.ok&&/sabores/.test(r.error),"cantidades no enteras no cuentan");
// datos pendientes en el destino y en el origen
ok(run(`_trasladosDatos("Alto Las Condes")`).length===1 && run(`_trasladosDatos("Parque Arauco")`).length===0,"el pendiente le aparece al local de destino y no al otro");
// recibir con diferencia
const resp=run(`trasladoRecibir(1,{"1":11,"2":10},${ext(respPA)})`); ok(!resp.ok&&/acceso/.test(resp.error),"quien no es del destino no recibe");
r=run(`trasladoRecibir(1,{"1":13,"2":10},${ext(franq)})`); ok(!r.ok&&/más de lo que se envió/.test(r.error),"no se puede recibir más de lo enviado");
r=run(`trasladoRecibir(1,{"1":10,"2":10},${ext(franq)})`);
ok(r.ok&&r.diferencia===2&&traslados[0].estado==="recibido"&&traslados[0].dif_estado==="abierta","recibir con diferencia: queda recibido y con diferencia abierta");
ok(JSON.parse(traslados[0].dif)["1"]===2&&JSON.parse(traslados[0].recibidos)["1"]===10,"la diferencia guarda enviado − recibido");
const ing=llamadas[llamadas.length-1]; ok(ing.tipo==="ingreso"&&ing.local==="Alto Las Condes"&&ing.sub==="transferencia"&&ing.items["1"]===10,"el local suma solo lo que llegó");
const antes2=llamadas.length; r=run(`trasladoRecibir(1,{"1":10,"2":10},${ext(franq)})`); ok(r.ok&&r.repetido&&llamadas.length===antes2,"recibir dos veces no suma dos veces");
// resolver
r=run(`trasladoDiferencia(1,"baja","",${ext(franq)})`); ok(!r.ok&&/motivo/.test(r.error),"la diferencia pide motivo");
r=run(`trasladoDiferencia(1,"devolver","Faltó en el camión",${ext({id:"4",nombre:"Y",rol:"encargado",local:"Alto Las Condes"})})`); ok(!r.ok&&/Lo devuelve/.test(r.error),"devolver pide acceso al origen");
r=run(`trasladoDiferencia(1,"devolver","Faltó en el camión",${ext(franq)})`);
ok(r.ok&&traslados[0].dif_estado==="devuelta"&&llamadas[llamadas.length-1].local==="Planta"&&llamadas[llamadas.length-1].items["1"]===2,"devolver: vuelve a la planta como ingreso");
r=run(`trasladoDiferencia(1,"baja","otra vez",${ext(franq)})`); ok(!r.ok&&/ya está resuelta/.test(r.error),"una diferencia resuelta no se resuelve dos veces");
// baja
run(`trasladoEnviar("d1","Planta","Parque Arauco",{"2":4},${ext(franq)})`);
run(`trasladoRecibir(2,{"2":3},${ext(respPA)})`);
const n=llamadas.length; r=run(`trasladoDiferencia(2,"baja","Se rompió",${ext(respPA)})`);
ok(r.ok&&traslados[1].dif_estado==="baja"&&llamadas.length===n,"dar de baja no mueve stock (ya estaba fuera) y queda resuelta");
// cancelar pendiente
run(`trasladoEnviar("e1","Planta","Alto Las Condes",{"1":2},${ext(franq)})`);
r=run(`trasladoCancelar(3,${ext(franq)})`); ok(r.ok&&traslados[2].estado==="cancelado"&&anulados.length===1,"cancelar un pendiente anula la salida y lo marca cancelado");
r=run(`trasladoCancelar(1,${ext(franq)})`); ok(!r.ok&&/Ya fue recibido/.test(r.error),"uno recibido no se cancela");
r=run(`trasladoRecibir(3,{"1":2},${ext(franq)})`); ok(!r.ok&&/cancelado/.test(r.error),"uno cancelado no se recibe");
// recibir 0 (no llegó nada)
run(`trasladoEnviar("g1","Planta","Alto Las Condes",{"1":5},${ext(franq)})`);
const m=llamadas.length; r=run(`trasladoRecibir(4,{},${ext(franq)})`);
ok(r.ok&&r.diferencia===5&&llamadas.length===m,"si no llegó nada, no se carga ingreso y todo queda como diferencia");
// lista y resumen
r=run(`trasladosLista("Planta",${ext(franq)})`); ok(r.ok&&r.traslados.length>=3&&r.resumen&&r.resumen.length===3,"lista de traslados + resumen de los 3 lugares para el franquiciado");
ok(r.resumen.every(x=>x.rubros&&Array.isArray(x.pendientes)),"el resumen trae stock por rubro y envíos sin recibir");
ok(r.resumen.filter(x=>x.local==="Planta")[0].deposito===true&&r.resumen.filter(x=>x.local==="Planta")[0].unidades===50,"el resumen marca la planta y suma sus unidades");
r=run(`trasladosLista("Planta",${ext({id:"6",nombre:"Z",rol:"encargado",local:"Alto Las Condes"})})`); ok(!r.ok,"sin acceso no ve los traslados");
// insumos secos: el destino tiene que llevar el rubro (Parque Arauco no lo lleva; Alto Las Condes sí)
r=run(`trasladoEnviar("i1","Planta","Parque Arauco",{"301":5},${ext(franq)})`); ok(!r.ok&&/no lleva insumos/.test(r.error),"un envío con insumos a un local que no los lleva se rechaza");
const nI=llamadas.length; r=run(`trasladoEnviar("i2","Planta","Alto Las Condes",{"301":5,"1":2},${ext(franq)})`); ok(r.ok&&llamadas.length===nI+1&&llamadas[nI].items["301"]===5,"un envío mixto (insumos + helado) a un local que los lleva se registra");
// local ↔ local por «traslado_con» (Oroño ↔ Alto Rosario)
locales.push({nombre:"Oroño",activo:"SI",pais:"Argentina",traslado_con:"Alto Rosario",ver_stock_de:"Alto Rosario"},{nombre:"Alto Rosario",activo:"SI",pais:"Argentina",traslado_con:"Oroño"},{nombre:"Otro AR",activo:"SI",pais:"Argentina"});
const oro={id:"5",nombre:"RespOro",rol:"encargado",local:"Oroño"};
const antesL=llamadas.length;
r=run(`trasladoEnviar("o1","Oroño","Alto Rosario",{"1":2},${ext(oro)})`); ok(r.ok&&llamadas.length===antesL+1&&llamadas[antesL].local==="Oroño"&&llamadas[antesL].sub==="transferencia","local→local con traslado_con: descuenta el origen y queda pendiente");
r=run(`trasladoEnviar("o2","Oroño","Otro AR",{"1":1},${ext(oro)})`); ok(!r.ok,"no envía a un local no habilitado");
r=run(`stockVecino("Oroño","Alto Rosario",${ext(oro)})`); ok(r.ok&&r.local==="Alto Rosario"&&r.stock["1"]===5,"stockVecino: Oroño ve el stock de Alto Rosario (solo lectura)");
r=run(`stockVecino("Oroño","Otro AR",${ext(oro)})`); ok(!r.ok,"stockVecino: no deja ver un local no habilitado");
r=run(`stockVecino("Oroño","Alto Rosario",${ext({id:"6",nombre:"C",rol:"turno",local:"Oroño"})})`); ok(!r.ok,"stockVecino: turno no lo ve");
console.log(f?"FALLAS "+f:"TODO OK"); process.exit(f?1:0);
