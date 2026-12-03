// Code.gs 1.129.0: reabrirConteoInicial() — supervisión reabre por 24 h. El conteo inicial NO se modifica: la CÁMARA se ajusta por diferencia
// (conteoParcial marcado como reconteo) y el LOCAL se corrige en la misma fila de Inventarios (corregirInventarioLote). Cada parte se cierra sola.
const vm=require("vm"),fs=require("fs");
let NOW=Date.parse("2026-12-05T12:00:00-03:00"); class FDate extends Date{ static now(){ return NOW } }
const props={};
const sb={console,Date:FDate,Math,JSON,String,Number,Array,Object,isFinite,RegExp,
 CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})},
 PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]===undefined?null:props[k],setProperty:(k,v)=>{props[k]=String(v)},deleteProperty:k=>{delete props[k]}})},
 SpreadsheetApp:{flush(){},getActiveSpreadsheet:()=>({getSheetByName:()=>({}),insertSheet:()=>({getRange:()=>({setValues:()=>({setFontWeight:()=>({setBackground:()=>({setFontColor(){}})})})}),setFrozenRows(){}})})},
 LockService:{getScriptLock:()=>({tryLock(){},releaseLock(){}})},Utilities:{formatDate:(d,tz,f)=>new Date(d.getTime()-3*3600e3).toISOString().slice(0,f==="yyyy-MM"?7:10)}};
vm.createContext(sb); vm.runInContext(fs.readFileSync(require("path").join(__dirname,"..","..","..","apps-script/Code.gs"),"utf8"),sb);
const locales=[{nombre:"Obelisco CABA",operaciones:"NO",activo:"SI",kilos_reales:"SI"}];
const sabores=[{id:"4",nombre:"Banana Split",tipo:"v",familia:"vasquetas",peso:"3,5"},{id:"5",nombre:"Cheesecake",tipo:"v",familia:"vasquetas",peso:"3"},{id:"49",nombre:"Frutilla icepop",tipo:"i",familia:"icepops"},{id:"117",nombre:"Alfajor",tipo:"c",familia:"chocolateria"}];
const T0=NOW-3600e3;
let inv=[{id:"4",local:"Obelisco CABA",tipo:"inicial",ts:T0,empleado:"Resp",items:'{"4":10}',camara:'{"4":{"u":5,"k":17.5},"49":{"u":10}}',cambios:"[]",desbloqueado_hasta:0}];
let pedidos=[], regs=[], audit=[], stock={"4":5,"5":0,"49":10,"117":0};
sb._hojaPedidosConteo=()=>({}); sb._hojaInventarios=()=>({});
sb._leerCrudo=h=>h==="Locales"?locales:h==="Sabores"?sabores:h==="PedidosConteo"?pedidos:h==="Inventarios"?inv:h==="Registros"?regs:[];
sb._escribirCrudo=(h,o)=>{ if(h==="Registros"){ const x=Object.assign({id:String(regs.length+1)},o); regs.push(x); return x } const x=Object.assign({id:String(pedidos.length+1)},o); pedidos.push(x); return x };
sb._actualizarCrudo=(h,id,c)=>{ const f=inv.filter(x=>x.id===String(id))[0]; Object.assign(f,c); return {ok:true} };
sb._leerUltimasFilas=()=>regs.slice(-50);
sb._stockActualLocal=()=>Object.assign({},stock);
sb._puedeVerLocal=()=>true;
sb._auditar=(...a)=>audit.push(a); sb._candadoActivo=()=>true;
sb._exigirPinAdmin=(e,pin)=>pin==="1234"?null:{ok:false,error:"PIN incorrecto"};
const run=c=>vm.runInContext(c,sb);
let f=0; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA")+" "+m); if(!c)f++};
sb.emp={id:"5",nombre:"Resp",rol:"encargado"}; sb.sup={id:"1",nombre:"Gabi",rol:"admin"};
let r=run(`reabrirConteoInicial("Obelisco CABA","1234","x",emp)`); ok(!r.ok&&/supervisi/i.test(r.error),"un encargado no puede reabrir");
ok(run(`_conteoSueltoBloqueado("Obelisco CABA",emp)`)===true,"sin reapertura la cámara sigue bloqueada para el responsable (hay un inicial)");
r=run(`conteoParcial("c0","Obelisco CABA","vasquetas",{"4":6},emp)`); ok(!r.ok,"sin reapertura el responsable no puede ajustar la cámara");
r=run(`reabrirConteoInicial("Obelisco CABA","1234","",sup)`); ok(!r.ok,"pide el motivo");
r=run(`reabrirConteoInicial("Obelisco CABA","9999","error de carga",sup)`); ok(!r.ok&&/PIN/.test(r.error),"pide el PIN correcto");
r=run(`reabrirConteoInicial("Obelisco CABA","1234","error de carga",sup)`);
ok(r.ok&&r.hasta>NOW&&r.reapertura&&r.reapertura.camara&&r.reapertura.local,"el admin reabre por 24 h: cámara y local");
ok(pedidos.length===0,"NO crea una solicitud de conteo inicial nuevo");
ok(inv.length===1,"no crea otro conteo inicial: sigue habiendo una sola fila");
ok(Number(inv[0].desbloqueado_hasta)>NOW,"el conteo vigente queda desbloqueado (desbloqueado_hasta)");
ok(audit.some(a=>a[0]==="reabrir_conteo_inicial"),"queda en la bitácora");
ok(run(`_conteoSueltoBloqueado("Obelisco CABA",emp)`)===false,"con la reapertura vigente el responsable puede ajustar la cámara");
ok(run(`_camaraDesbloqueadaHasta("Obelisco CABA")`)>NOW,"queda la propiedad camaraDesb:<local>");
// --- inventarios() informa la reapertura al responsable
r=run(`inventarios("Obelisco CABA",emp)`); ok(r.ok&&r.reapertura&&r.reapertura.camara&&r.reapertura.local&&r.reapertura.local.inventarioId==="4"&&r.conteoBloqueado===true,"inventarios() devuelve la reapertura (y el inicial sigue siendo vigente)");
// --- Ajuste de la CÁMARA: solo diferencias, sin crear inicial, marcado como reconteo
stock={"4":5,"5":0,"49":10,"117":0};
r=run(`conteoParcial("c1","Obelisco CABA","vasquetas",{"4":7,"5":0},emp,{"4":24.5},{"4":7},undefined,undefined,true)`);
ok(r.ok&&r.cambios===1,"el ajuste de la cámara aplica solo la diferencia: "+JSON.stringify(r));
let mv=regs[regs.length-1];
ok(mv&&mv.tipo==="cambio"&&mv.subtipo==="conteo_parcial"&&JSON.parse(mv.items)["4"]===2&&!JSON.parse(mv.items)["5"],"el movimiento firmado es +2 (7 − 5) y no toca lo demás");
ok(/^Reconteo por reapertura: error de carga/.test(mv.motivo),"el movimiento queda marcado como reconteo por reapertura: "+mv.motivo);
ok(JSON.parse(mv.kilos)["4"]===7,"con kilos reales guarda la diferencia de kilos");
ok(inv.length===1,"el ajuste de cámara NO crea otra fila en Inventarios (el inicial no cambia)");
stock["4"]=7;
r=run(`conteoParcial("c2","Obelisco CABA","vasquetas",{"4":3},emp,{"4":10},{"4":-14},undefined,undefined,true)`);
mv=regs[regs.length-1]; ok(r.ok&&JSON.parse(mv.items)["4"]===-4,"bajar también es por diferencia (7 → 3 = −4): "+mv.items);
r=run(`conteoParcial("c3","Obelisco CABA","vasquetas",{"4":-1},emp,undefined,undefined,undefined,undefined,true)`); ok(!r.ok,"no deja un producto en negativo");
stock["4"]=3;
r=run(`conteoParcial("c4","Obelisco CABA","vasquetas",{"4":3},emp,{"4":10},{},undefined,undefined,true)`); ok(r.ok&&r.sinCambios,"sin diferencias no escribe nada");
r=run(`conteoParcial("c5","Obelisco CABA","icepops",{"49":12},emp,undefined,undefined,undefined,undefined,false)`); mv=regs[regs.length-1];
ok(r.ok&&/^Conteo parcial: icepops/.test(mv.motivo),"sin la marca reapertura:true el motivo es el de un parcial normal");
// --- Cerrar la cámara
r=run(`cerrarReapertura("Obelisco CABA","camara",emp)`); ok(r.ok&&r.reapertura&&!r.reapertura.camara&&r.reapertura.local,"cerrar la cámara no cierra el local");
ok(run(`_conteoSueltoBloqueado("Obelisco CABA",emp)`)===true,"cerrada la cámara, vuelve el candado");
r=run(`conteoParcial("c6","Obelisco CABA","vasquetas",{"4":9},emp,{"4":30},{"4":6},undefined,undefined,true)`); ok(!r.ok,"cerrada la cámara no se puede seguir ajustando");
// --- Ajuste del LOCAL: productos que no estaban cargados, mismo conteo, original conservado
r=run(`corregirInventarioLote("Obelisco CABA","4",{"4":12,"5":3.5,"117":8},"",false,emp)`);
ok(r.ok&&r.cambios===3,"el local acepta productos que no estaban cargados (5 y 117): "+JSON.stringify(r).slice(0,120));
ok(inv.length===1&&JSON.parse(inv[0].items)["5"]===3.5&&JSON.parse(inv[0].items)["117"]===8&&JSON.parse(inv[0].items)["4"]===12,"se escribe en la MISMA fila de Inventarios");
ok(inv[0].items_original==='{"4":10}',"el conteo inicial original queda en items_original");
const cam=JSON.parse(inv[0].cambios); ok(cam.length===3&&cam.every(x=>x.q==="Resp"&&x.ts&&x.mot&&/reapertura/i.test(x.mot)&&x.rea===1)&&cam.find(x=>x.s==="4").antes===10&&cam.find(x=>x.s==="4").despues===12,"cada cambio queda con antes/después, quién, cuándo y motivo");
ok(Number(inv[0].desbloqueado_hasta)>NOW,"sin cerrar, el candado del local sigue abierto");
r=run(`corregirInventarioLote("Obelisco CABA","4",{"4":12,"5":3.5,"999":1},"",true,emp)`); ok(!r.ok,"un producto que no existe se rechaza");
r=run(`corregirInventarioLote("Obelisco CABA","4",{"4":900},"",true,emp)`); ok(!r.ok&&/imposible/i.test(r.error),"números imposibles (más de 300 kg) se rechazan");
r=run(`corregirInventarioLote("Obelisco CABA","4",{"4":11},"",true,emp)`);
ok(r.ok&&r.cambios===1&&Number(inv[0].desbloqueado_hasta)===0,"con cerrar:true el candado se cierra solo");
ok(inv[0].items_original==='{"4":10}',"el original sigue intacto tras la segunda corrección");
r=run(`corregirInventarioLote("Obelisco CABA","4",{"4":13},"",true,emp)`); ok(!r.ok&&/candado/i.test(r.error),"cerrado, ya no se puede corregir");
ok(run(`_reaperturaEstado("Obelisco CABA")`)===null,"sin cámara ni local abiertos no hay reapertura");
// --- reabrir otra vez y cerrar todo de una
r=run(`reabrirConteoInicial("Obelisco CABA","1234","otra vez",sup)`); ok(r.ok&&run(`_reaperturaEstado("Obelisco CABA")`).camara,"se puede reabrir de nuevo");
r=run(`cerrarReapertura("Obelisco CABA","todo",emp)`); ok(r.ok&&r.reapertura===null&&Number(inv[0].desbloqueado_hasta)===0,"cerrarReapertura('todo') cierra cámara y local");
// --- un local sin conteo inicial no se puede reabrir; parcial no es reabrible
inv=[]; r=run(`reabrirConteoInicial("Obelisco CABA","1234","motivo",sup)`); ok(!r.ok&&/no tiene un conteo/i.test(r.error),"sin conteo inicial no hay nada para reabrir");
// --- el vencimiento (24 h): pasado ese tiempo el candado vuelve solo
inv=[{id:"9",local:"Obelisco CABA",tipo:"inicial",ts:NOW-3600e3,empleado:"R",items:"{}",camara:"{}",cambios:"[]",desbloqueado_hasta:0}];
run(`reabrirConteoInicial("Obelisco CABA","1234","motivo",sup)`); NOW+=25*3600e3;
ok(run(`_camaraDesbloqueadaHasta("Obelisco CABA")`)<NOW,"a las 24 h vence la habilitación");
{ const h = run(`_habilitoDe({desbloqueo: JSON.stringify([{ts:5,q:"Gabi",mot:"x"},{ts:9,q:"Carlos",mot:"faltó carga",rea:1}])})`); ok(h && h.q==="Carlos" && h.ts===9, "el conteo público dice quién lo habilitó (última reapertura): " + JSON.stringify(h)); ok(run(`_habilitoDe({desbloqueo:"[]"})`)===null, "sin reapertura no hay habilitó"); }
console.log("FALLAS "+f); process.exit(f?1:0);
