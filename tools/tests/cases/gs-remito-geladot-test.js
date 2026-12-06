// Lector de remitos (servidor): sección GELADOT´S -> catálogo, matcheo, cajas -> gramos y descarte de Geladot's que no están en el catálogo.
const vm=require("vm"),fs=require("fs"),path=require("path");
const sb={console,Date,Math,JSON,String,Number,Array,Object,RegExp,Utilities:{base64Decode:()=>[],newBlob:()=>({})},PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})}};
vm.createContext(sb); vm.runInContext(fs.readFileSync(path.join(__dirname,"..","..","..","apps-script/Code.gs"),"utf8"),sb);
let f=0; const ok=(c,m)=>{console.log((c?"OK   ":"FALLA")+" "+m); if(!c) f++};
const G=(id,n)=>({id:String(id),nombre:n,tipo:"g",familia:"icepops",categoria:"Geladot",cantidad_maestra:2500,activo:"SI"});
const V=(id,n)=>({id:String(id),nombre:n,tipo:"v",familia:"vasquetas",categoria:"Frutales",cantidad_maestra:0,activo:"SI"});
const I=(id,n,c)=>({id:String(id),nombre:n,tipo:"i",familia:"icepops",categoria:c,cantidad_maestra:25,activo:"SI"});
const filas=[G(194,"Geladot Frutilla"),G(195,"Geladot King Bianco"),G(196,"Geladot Frambuesa"),G(197,"Geladot Chocolate Dark 72%"),G(198,"Geladot Pistacchio"),G(199,"Geladot Sambayón"),G(200,"Geladot Dulce de Leche"),G(201,"Geladot Gianduia"),
  V(20,"Frutilla"),V(23,"King Bianco"),V(9,"Pistacchio"),V(17,"Dulce de leche"),I(74,"King Bianco","Luxury"),I(57,"Pistacchio","Luxury"),I(50,"Frutilla","Fruta")];
const sabores=filas.map(s=>({id:s.id,nombre:s.nombre,tipo:s.tipo,familia:s.tipo==="g"?"geladot":s.familia,categoria:s.categoria,cantidad_maestra:s.cantidad_maestra}));
sb.sabores=sabores;
const cat=vm.runInContext("_catalogoParaPrompt(sabores)",sb);
ok(/GELADOT'S \(cajas/.test(cat)&&/194: Geladot Frutilla/.test(cat)&&/201: Geladot Gianduia/.test(cat),"el catálogo del prompt tiene el bloque GELADOT'S con los 8 sabores");
const bloqueIce=cat.split("ICEPOPS Y CANNOLIS")[1].split("GELADOT'S")[0];
ok(!/Geladot/.test(bloqueIce),"los Geladot no están en el bloque de Icepops");
const sec=n=>{sb.n=n; return vm.runInContext("_seccionDeRenglon(n)",sb)};
["´","’","'"].forEach(a=>{const r=sec("GELADOT"+a+"S - FRUTILLA - GELADOT"+a+"S"); ok(r&&r.familia==="geladot","sección Geladot con apóstrofo "+a)});
const m=(n)=>{sb.n=n; const r=vm.runInContext('_matchearSabor(_nombreDeRenglon(n),sabores,"geladot","Geladot",true)',sb); return r?r.sabor.id:null};
const casos={"SORBETE 72%":"197","SAMBAYON":"199","GIANDUIA":"201","KING BIANCO":"195","PISTACCHIO":"198","FRUTILLA":"194","FRAMBUESA":"196","DULCE DE LECHE":"200"};
Object.keys(casos).forEach(k=>ok(m("GELADOT´S - "+k+" - GELADOT´S")===casos[k],k+" -> "+casos[k]+" (dio "+m("GELADOT´S - "+k+" - GELADOT´S")+")"));
["MANGO","MANDARINA","MARACUYA","MENTA"].forEach(k=>ok(m("GELADOT´S - "+k+" - GELADOT´S")===null,k+" no matchea ningún id"));
ok(/IGNORALOS, no los transcribas/.test(fs.readFileSync(path.join(__dirname,"..","..","..","apps-script/Code.gs"),"utf8")),"el prompt manda ignorar los Geladot's fuera del catálogo");
// leerRemito completo con la IA simulada
sb.__filas=filas;
vm.runInContext(`
_leerCrudo=function(h){ if(h==="Sabores") return __filas; if(h==="Locales") return [{nombre:"X"}]; return []; };
_puedeVerLocal=function(){return true}; _rlUso=function(){return false};
_carpetaDriveRemito=function(){ throw new Error("sin drive") };
_leerRemitoConIA=function(){ return {remito:"00079-00030438",fecha:"",items:[
 {id:"197",nombre:"GELADOT´S - SORBETE 72% - GELADOT´S",bultos:1},
 {id:"195",nombre:"GELADOT´S - KING BIANCO - GELADOT´S",bultos:3},
 {id:"74",nombre:"GELADOT´S - KING BIANCO - GELADOT´S",bultos:1},
 {id:"",nombre:"GELADOT´S - MANGO - GELADOT´S",bultos:1},
 {id:"",nombre:"GELADOT´S - SAMBAYON - GELADOT´S",bultos:2}]}; };
`,sb);
const r=vm.runInContext('leerRemito("x","image/jpeg","X",{id:"1",rol:"admin"})',sb);
ok(r.ok,"leerRemito ok "+(r.error||""));
const por={}; r.items.forEach(i=>{por[i.nombreDetectado]=(por[i.nombreDetectado]||[]).concat(i)});
ok(!r.items.some(i=>/MANGO/.test(i.nombreDetectado)),"el Geladot desconocido (MANGO) se descarta: no genera renglón");
const it=n=>r.items.filter(i=>i.nombreDetectado.indexOf(n)>=0);
ok(it("SORBETE")[0].saborId==="197"&&it("SORBETE")[0].cantidad===2500,"1 caja de SORBETE 72% -> 197 con 2500 g");
ok(it("SAMBAYON")[0].saborId==="199"&&it("SAMBAYON")[0].cantidad===5000,"2 cajas de SAMBAYON -> 199 con 5000 g");
ok(r.items.filter(i=>i.saborId==="195"&&i.cantidad===7500).length===1,"3 cajas de KING BIANCO -> 195 con 7500 g (no multiplica dos veces)");
ok(r.items.every(i=>i.kilos===null),"sin kilos reales en Geladot");
ok(r.bultosLeidosGeladot>=6&&r.bultosLeidosPalitos===(r.items.filter(i=>i.saborId==="74").length?1:0),"cajas de Geladot contadas aparte de Palitos ("+r.bultosLeidosGeladot+")");
console.log(f?"RESULTADO: "+f+" fallo(s)":"RESULTADO: todo OK"); process.exit(f?1:0);
