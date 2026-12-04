// Code.gs 1.131.0: el valor del conteo guardado de Geladot (gramos; precio de lista por CAJA de 2.500 g) = kilos x 1000 / 2500 x precio.
const vm=require("vm"),fs=require("fs");
const sb={console,Date,Math,JSON,String,Number,Array,Object,isFinite,
 CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})},
 PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},
 SpreadsheetApp:{flush(){}},LockService:{getScriptLock:()=>({tryLock(){},releaseLock(){}})},
 Utilities:{formatDate:(d)=>"2026-11-10"}};
vm.createContext(sb); vm.runInContext(fs.readFileSync(require("path").join(__dirname,"..","..","..","apps-script/Code.gs"),"utf8"),sb);
const locales=[{nombre:"Galerías",operaciones:"NO",stock_valorizado:"SI"}];
const sabores=[{id:"4",nombre:"Banana Split",tipo:"v",familia:"vasquetas",peso:"3,5"},{id:"194",nombre:"Geladot Frutilla",tipo:"g",familia:"icepops",categoria:"Geladot",cantidad_maestra:"2500"}];
let filas=[], precios={"4":8000,"194":40000};
sb._hojaInventarios=()=>({}); sb._coberturaMes=()=>null;
sb._leerCrudo=h=>h==="Locales"?locales:h==="Sabores"?sabores:h==="Inventarios"?filas:[];
sb._puedeVerLocal=()=>true;
sb._escribirCrudo=(h,o)=>{const f=Object.assign({},o,{id:String(filas.length+1)});filas.push(f);return {id:f.id}};
sb._actualizarCrudo=(h,id,c)=>{Object.assign(filas.filter(x=>x.id===String(id))[0],c);return {ok:true}};
sb._leerUltimasFilas=()=>filas.slice(-50); sb._auditar=()=>{};
sb._stockActualLocal=()=>({"4":5,"194":7000}); // Geladot: el stock va en GRAMOS
sb.preciosStock=()=>({ok:true,precios});
const run=c=>vm.runInContext(c,sb);
sb.emp={id:"1",nombre:"Karina",rol:"encargado"};
let f=0; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA")+" "+m); if(!c)f++};
ok(/^1\.13[12]\./.test(run("BACKEND_VERSION")),"BACKEND_VERSION 1.131/1.132");
// Local: 1,25 kg (1.250 g, guardado en kilos); cámara: u=7000 g, k=7 kg. Total Geladot = 8,25 kg = 3,3 cajas -> 132.000. Vasqueta: (17,5+2,5)*8000 = 160.000.
const r=run(`guardarInventario("g1","Galerías",{"4":2.5,"194":1.25},{"4":{k:17.5,ap:1},"194":{k:7}},emp)`);
ok(r.ok,"guarda: "+JSON.stringify(r).slice(0,100));
ok(r.inventario.items["194"]===1.25&&r.inventario.camara["194"].u===7000&&r.inventario.camara["194"].k===7,"unidades guardadas: items=kilos, camara.u=gramos, camara.k=kilos");
ok(r.inventario.valor_total===292000,"valor total = 160000 + 132000: "+r.inventario.valor_total);
ok(run(`_invValor({"194":1.25},{"194":{u:7000,k:7}},{"194":40000},{"194":${JSON.stringify(sabores[1])}})`)===132000,"_invValor Geladot: 8,25 kg / 2,5 × 40.000");
console.log(f?"FALLAS "+f:"TODO OK"); process.exit(f?1:0);
