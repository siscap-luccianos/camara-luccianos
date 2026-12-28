// Code.gs: ajuste de stock a pedido (Chile): pedir, habilitar con PIN por 24 h, rechazar y guardar solo los sabores cargados.
const vm=require("vm"),fs=require("fs"),path=require("path");
let ahora=1e12; class D extends Date{ static now(){return ahora} }
const sb={console,Date:D,Math,JSON,String,Number,Array,Object,isFinite,
 CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})},PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},
 SpreadsheetApp:{flush(){},getActiveSpreadsheet:()=>({getSheetByName:()=>null})},LockService:{getScriptLock:()=>({tryLock(){},releaseLock(){}})},Utilities:{getUuid:()=>"x"}};
vm.createContext(sb); vm.runInContext(fs.readFileSync(path.join(__dirname,"..","..","..","apps-script/Code.gs"),"utf8"),sb);
const H={Ajustes:[],Registros:[],Locales:[{nombre:"Las condes",pais:"Chile",activo:"SI",kilos_conteo:"SI"},{nombre:"Obelisco",activo:"SI"},{nombre:"Operaciones",activo:"SI",operaciones:"SI"}],
 Sabores:[{id:"5",nombre:"Pistacchio",tipo:"v",peso:4.2},{id:"17",nombre:"Dulce de leche",tipo:"v"},{id:"70",nombre:"Solo AR",tipo:"v",paises:"Argentina"}]};
const audit=[];
sb._leerCrudo=h=>(H[h]||[]).map(x=>Object.assign({},x)); sb._leerAjustes=()=>sb._leerCrudo("Ajustes"); sb._hojaAjustes=()=>({});
sb._leerUltimasFilas=h=>sb._leerCrudo(h);
sb._escribirCrudo=(h,f)=>{const id=String(H[h].length+1);H[h].push(Object.assign({id},f));return {id}};
sb._actualizarCrudo=(h,id,c)=>Object.assign(H[h].find(x=>x.id===String(id)),c);
sb._auditar=(...a)=>audit.push(a); sb._invalidarCacheDatos=()=>{};
sb._stockActualLocal=()=>({"5":12,"17":8});
sb._exigirPinAdmin=(e,pin)=>pin==="1234"?null:{ok:false,pidePin:true,error:"PIN incorrecto."};
let f=0; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA")+" "+m); if(!c)f++};
const resp={id:"8",nombre:"Resp",rol:"encargado",local:"Las condes"}, otro={id:"6",nombre:"Otro",rol:"encargado",local:"Obelisco"}, col={id:"7",nombre:"Col",rol:"colaborador",local:"Las condes"}, sup={id:"1",nombre:"Super",rol:"supervisor"};
let r;
ok(!sb.pedirAjuste("a","Las condes","no coincide",col).ok,"el colaborador no pide");
ok(!sb.pedirAjuste("a","Las condes","no coincide",otro).ok,"sin acceso al local no pide");
ok(/no usa/.test(sb.pedirAjuste("a","Operaciones","no coincide",sup).error),"Operaciones no usa ajustes de cámara");
ok(sb._localUsaAjustes("Obelisco")&&!sb._localSinConteo("Obelisco")&&sb._localSinConteo("Las condes"),"(1.158.0) todo local real puede pedir el ajuste de cámara; «sin conteo inicial» sigue siendo solo Chile / ajuste_stock");
ok(!sb.pedirAjuste("a","Las condes"," ",resp).ok,"el motivo es obligatorio");
ok(sb._ajusteDatos("Las condes")===null,"sin pedidos no hay ajuste");
r=sb.pedirAjuste("a","Las condes","Pistacchio no coincide",resp); ok(r.ok&&r.ajuste.estado==="pendiente","pide el ajuste");
ok(sb.pedirAjuste("a","Las condes","Pistacchio no coincide",resp).repetido&&H.Ajustes.length===1,"reenvío no duplica");
ok(/Ya hay/.test(sb.pedirAjuste("b","Las condes","otro más",resp).error),"uno solo abierto por local");
ok(sb._ajustesAbiertos().length===1&&sb._ajusteDatos("Las condes").motivo==="Pistacchio no coincide","lo ven supervisión y el local");
ok(!sb.guardarAjuste("g","1","Las condes",{"5":10},resp).ok,"sin permiso no se guarda");
ok(!sb.decidirAjuste("1","habilitar","","1234",resp).ok,"el responsable no se habilita solo");
ok(sb.decidirAjuste("1","habilitar","","0000",sup).pidePin&&H.Ajustes[0].estado==="pendiente","habilitar exige el PIN");
r=sb.decidirAjuste("1","habilitar","","1234",sup); ok(r.ok&&r.ajuste.hasta===ahora+864e5,"habilita por 24 h");
ok(!sb.decidirAjuste("1","rechazar","tarde","",sup).ok,"no se responde dos veces");
ok(/enteros/.test(sb.guardarAjuste("g","1","Las condes",{"5":1.5},resp).error)&&/enteros/.test(sb.guardarAjuste("g","1","Las condes",{"5":-1},resp).error)&&!sb.guardarAjuste("g","1","Las condes",{"5":""},resp).ok,"solo enteros de 0 o más");
ok(/no lleva/.test(sb.guardarAjuste("g","1","Las condes",{"70":1},resp).error),"no acepta un sabor de otro país");
ok(!sb.guardarAjuste("g","1","Las condes",{"5":7400},resp).ok,"no acepta un número imposible");
ok(/igual/.test(sb.guardarAjuste("g","1","Las condes",{"5":12},resp).error)&&H.Ajustes[0].estado==="habilitado","si no cambia nada avisa y el permiso sigue");
r=sb.guardarAjuste("g","1","Las condes",{"5":10,"17":8},resp);
const m=H.Registros[0];
ok(r.ok&&r.cambios===1&&m.tipo==="cambio"&&m.subtipo==="ajuste_camara"&&m.items==='{"5":-2}',"guarda solo la diferencia del sabor que cambia");
ok(/Ajuste de cámara habilitado por Super: Pistacchio no coincide/.test(m.motivo),"queda quién lo habilitó y el motivo");
ok(m.kilos==='{"5":-8.4}'&&sb._esAjusteReg(m)&&!sb._esAjusteReg({tipo:"cambio",subtipo:"conteo_parcial",motivo:"Conteo parcial: vasquetas"})&&sb._esAjusteReg({tipo:"cambio",subtipo:"conteo_parcial",motivo:"Ajuste de stock habilitado por X: y"}),"(1.158.0) los kilos salen con el peso promedio (2 × 4,2 = 8,4) y los ajustes viejos se reconocen");
ok(H.Ajustes[0].estado==="hecho"&&sb._ajusteDatos("Las condes")===null,"al guardar se cierra solo");
ok(sb.guardarAjuste("g","1","Las condes",{"5":10},resp).repetido&&H.Registros.length===1,"reenvío del guardado no duplica");
ok(!sb.guardarAjuste("g2","1","Las condes",{"5":9},resp).ok,"el mismo permiso no sirve dos veces");
sb.pedirAjuste("c","Las condes","segundo",resp); sb.decidirAjuste("2","habilitar","","1234",sup); ahora+=864e5+1;
ok(/24 horas/.test(sb.guardarAjuste("g3","2","Las condes",{"5":9},resp).error)&&sb._ajusteDatos("Las condes")===null,"pasadas las 24 h vence");
r=sb.pedirAjuste("d","Las condes","tercero",resp); ok(r.ok,"vencido, se puede pedir otro");
ok(/por qué/.test(sb.decidirAjuste("3","rechazar","","",sup).error),"rechazar pide explicación");
ok(sb.decidirAjuste("3","rechazar","contalo de nuevo","",sup).ok&&sb._ajusteDatos("Las condes").respuesta==="contalo de nuevo","el local ve por qué se rechazó");
ok(audit.map(a=>a[0]).join().includes("ajuste_pedido,ajuste_habilitado,ajuste_stock"),"todo queda en la bitácora");
// Peso promedio en Chile: sin conteo inicial, sale de la lista aunque haya ingresos con otros kilos.
H.Registros.push({id:"90",local:"Las condes",tipo:"ingreso",ts:1,items:'{"5":2}',kilos:'{"5":10}'});
ok(sb._kgPromRetiro("Las condes",{"5":1},ahora)["5"]===4.2,"el retiro guarda el peso promedio de la lista");
ok(Object.keys(sb._kgPromRetiro("Obelisco",{"5":1},ahora)).length===0,"los demás locales no cambian");
// (1.151.0) Opción por local: Marruecos con ajuste_stock=SI
H.Locales.push({nombre:"Marruecos",pais:"Marruecos",activo:"SI",ajuste_stock:"SI",kilos_conteo:"SI"},{nombre:"Con kilos",activo:"SI",ajuste_stock:"SI",kilos_reales:"SI"});
sb._stockActualLocal=()=>({"5":6000});
const mar={id:"9",nombre:"Resp Mar",rol:"encargado",local:"Marruecos"}, kil={id:"10",nombre:"Resp K",rol:"encargado",local:"Con kilos"};
ok(sb.pedirAjuste("k","Con kilos","no coincide",kil).ok,"(1.158.0) con kilos reales también se puede pedir el ajuste de cámara");
r=sb.pedirAjuste("m","Marruecos","Icepops de más",mar); ok(r.ok,"un local con la opción prendida pide el ajuste");
ok(sb.decidirAjuste(r.ajuste.id,"habilitar","","1234",sup).ok&&sb.guardarAjuste("mg",r.ajuste.id,"Marruecos",{"5":350},mar).ok&&H.Registros[H.Registros.length-1].items==='{"5":-5650}',"y corrige de miles a lo que hay de verdad");
ok(sb._kgPromRetiro("Marruecos",{"5":1},ahora)["5"]===4.2,"sin conteo ni remitos, el promedio es el de la lista");
H.Registros.push({id:"91",local:"Marruecos",tipo:"ingreso",ts:2,items:'{"5":2}',kilos:'{"5":10}'});
ok(sb._kgPromRetiro("Marruecos",{"5":1},ahora)["5"]===5,"con ingresos con kilos usa ese promedio (no es solo lista como Chile)");
// (1.158.0) Control: el ajuste va en su propia línea y no entra en «debería haber»
{ const cat={"5":{id:"5",nombre:"Pistacchio",tipo:"v",familia:"vasquetas",peso:4.2}};
  const regs=[{local:"Las condes",tipo:"cambio",subtipo:"ajuste_camara",ts:ahora-1000,items:'{"5":-2}',kilos:'{"5":-8.4}',empleado:"Resp",motivo:"Ajuste de cámara habilitado por Super: no se cargó"},
    {local:"Las condes",tipo:"salida",ts:ahora-900,items:'{"5":1}',empleado:"Resp"},
    {local:"Las condes",tipo:"cambio",subtipo:"ajuste_camara",ts:ahora-800,anulado_ts:5,items:'{"5":-9}',empleado:"Resp"}];
  const mv=sb._movimientosPeriodo({ts:1},ahora,"Las condes",cat,regs);
  ok(mv.ajustes.n===1&&mv.ajustes.kg===-8.4&&mv.ajustes.u===0&&mv.ajustes.lista[0].motivo==="no se cargó"&&mv.sal.n===1&&mv.ing.n===0,"Control: los ajustes de cámara van aparte (kg con peso promedio) y no cuentan como salida ni ingreso; los anulados no suman");
  ok(!!sb._deberiaHaber&&true,"existe _deberiaHaber");
}
console.log("FALLAS "+f); process.exit(f?1:0);
