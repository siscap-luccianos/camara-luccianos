/* ============================================================
   LogiStock Lucciano's — Backend (Google Apps Script)

   Reemplaza la base de artifacts de claude.ai (window.claude.use("db"))
   por una planilla de Google Sheets real. Mismo patrón que los repos
   hermanos (Lucciano's Academy, SisCap): un solo endpoint doPost,
   despachado por "accion", con un token de sesión propio firmado
   (HMAC) en vez de cuentas de Google — acá el login es con PIN de
   4 dígitos por empleado, no con Google Sign-In.

   SETUP OBLIGATORIO (una sola vez, a mano, en el editor de Apps
   Script): Configuración del proyecto → Propiedades del script →
   agregar "SESSION_SECRET" con un valor random largo. Sin eso,
   CUALQUIER request autenticado falla con un error claro.

   Este script va ligado ("bound") a la planilla que contiene las
   hojas (ver apps-script/README.md para los encabezados exactos).
   Antes de desplegar, correr Setup.gs una vez (crea las hojas,
   puebla Sabores/Locales y da de alta al primer admin).
=============================================================== */

const JORNADA_INICIO_HORA = 7; // 7am
const JORNADA_FIN_HORA = 3; // 3am del día siguiente
const BLOQUEO_MS = 5 * 60 * 1000; // 5 minutos de bloqueo tras 5 PIN incorrectos
const INTENTOS_MAX = 5;
const VENTANA_ANULAR_COLABORADOR_MS = 10 * 60 * 1000; // 10 min
const VENTANA_ANULAR_ENCARGADO_MS = 24 * 60 * 60 * 1000; // 24 hs
const DIAS_HISTORIAL = 60; // igual que el podado que hacía el cliente contra la base vieja

/** Versión de este archivo — devuelta por doGet(). Sirve para confirmar
 *  que "Implementar → Nueva implementación" realmente se hizo: pegar
 *  código en el editor NO alcanza, si no se crea una versión nueva el
 *  Web App sigue sirviendo la anterior. */
const BACKEND_VERSION = "1.158.0";

function doPost(e) {
  let resultado;
  Object.keys(_MEMO_HOJAS).forEach((k) => { delete _MEMO_HOJAS[k]; }); // cada pedido arranca sin nada memorizado
  try {
    const body = JSON.parse(e.postData.contents);
    resultado = _despachar(body);
  } catch (err) {
    resultado = { ok: false, error: String((err && err.message) || err) };
  }
  resultado.backendVersion = BACKEND_VERSION;
  return ContentService
    .createTextOutput(JSON.stringify(resultado))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, mensaje: "LogiStock Lucciano's backend activo", version: BACKEND_VERSION }))
    .setMimeType(ContentService.MimeType.JSON);
}

// Acciones que no requieren token (login y datos públicos no sensibles:
// nombres de locales/empleados para armar los selectores de login).
const ACCIONES_PUBLICAS = ["localesActivos", "empleadosLocal", "empleadosGestion", "login", "loginGestion", "loginAdminLocal", "verificarClaveLocal", "estadoEquipo", "estadoEquipoLocal", "vincularEquipo"];

/* ============================================================
   LÍMITE DE INTENTOS (CacheService) — frena la fuerza bruta en las acciones
   públicas (contraseña de local, Operaciones). Es por local, no por persona:
   Apps Script no deja ver la IP de quien llama.
============================================================ */
function _rlBloqueado(clave, max) {
  return Number(CacheService.getScriptCache().get("rl:" + clave) || 0) >= max;
}
function _rlFallo(clave, ventanaSeg) {
  const cache = CacheService.getScriptCache();
  cache.put("rl:" + clave, String(Number(cache.get("rl:" + clave) || 0) + 1), ventanaSeg);
}
function _rlLimpiar(clave) { CacheService.getScriptCache().remove("rl:" + clave); }
/** Cuenta un uso (no un fallo) y devuelve true si ya superó el máximo de la ventana. */
function _rlUso(clave, max, ventanaSeg) {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get("rl:" + clave) || 0);
  if (n >= max) return true;
  cache.put("rl:" + clave, String(n + 1), ventanaSeg);
  return false;
}
const CLAVE_LOCAL_MAX_FALLOS = 8, CLAVE_LOCAL_VENTANA = 600;     // contraseña de un local: 8 fallos, 10 min
const GESTION_MAX_FALLOS = 6, GESTION_VENTANA = 900;             // Operaciones: 6 fallos, 15 min
const REMITO_MAX_POR_HORA = 40, REMITO_MAX_CHARS = 6000000;      // lector de remitos (cuesta plata)

function _despachar(body) {
  const accion = body.accion;
  if (ACCIONES_PUBLICAS.indexOf(accion) === -1) {
    const sesion = _verificarSesion(body.token);
    if (!sesion.ok) return sesion;
    return _despacharConSesion(accion, body, sesion.empleado);
  }
  switch (accion) {
    case "localesActivos": return localesActivos();
    case "empleadosLocal": return empleadosLocal(body.local, body.equipoId);
    case "empleadosGestion": return empleadosGestion(body.local, body.clave);
    case "login": return login(body.empleadoId, body.pin, body.pinConfirm, body.local, body.equipoId, body.equipoNombre);
    case "estadoEquipo": return estadoEquipo(body.equipoId, body.equipoNombre, body.local, body.empleadoId);
    case "estadoEquipoLocal": return estadoEquipoLocal(body.equipoId, body.local);
    case "vincularEquipo": return vincularEquipo(body.local, body.codigo, body.equipoId, body.equipoNombre, body.vincular);
    case "loginGestion": return loginGestion(body.empleadoId, body.clave, body.local, body.pin);
    case "loginAdminLocal": return loginAdminLocal(body.empleadoId, body.codigo, body.local, body.pin);
    case "verificarClaveLocal": return verificarClaveLocal(body.local, body.clave);
    default: return { ok: false, error: "Acción desconocida: " + accion };
  }
}

function _despacharConSesion(accion, body, empleado) {
  switch (accion) {
    case "misDatos": return { ok: true, empleado: _empleadoPublico(empleado) };
    case "actualizarMiNombre": return actualizarMiNombre(body.nombre, empleado);
    case "cambiarMiPin": return cambiarMiPin(body.pinActual, body.pinNuevo, empleado);
    case "datos": return datos(body.local, empleado);
    case "relevar": return relevar(empleado);
    case "preciosStock": return preciosStock(body.local, empleado);
    case "registrar": return registrar(body.clienteId, body.tipo, body.local, body.items, body.remito, empleado, body.fotoRemito, body.subtipo, body.motivo, body.kilos, body.vencimientos, body.pesos, body.fecha, body.paraEmpleadoId, body.modoLibre, body.rotulos);
    case "leerRemito": return leerRemito(body.foto, body.mime, body.local, empleado);
    case "conteo": return conteo(body.clienteId, body.local, body.items, empleado, body.vencimientos, body.kilos, body.pesos, undefined, body.rotulos);
    case "conteoInsumos": return conteoInsumos(body.clienteId, body.local, body.items, empleado);
    case "ingresoInsumos": return ingresoInsumos(body.clienteId, body.local, body.items, body.remito, empleado, body.abiertas);
    case "corregirCargaInicial": return corregirCargaInicial(body.local, body.cargaId, body.items, empleado);
    case "conteoParcial": return conteoParcial(body.clienteId, body.local, body.rubro, body.items, empleado, body.kilos, body.kilosDelta, body.pesos, body.rotulos, body.reapertura === true);
    case "guardarInventario": return guardarInventario(body.clienteId, body.local, body.items, body.camaraKg, empleado, body.pedidoId, body.camaraContada);
    case "corregirInventario": return corregirInventario(body.local, body.inventarioId, body.saborId, body.valor, body.motivo, empleado);
    case "inventarios": return inventarios(body.local, empleado);
    case "cerrarConteoRubro": return cerrarConteoRubro(body.local, body.rubros, empleado);
    case "pedirConteoParcial": return pedirConteo(body.local, "parcial", empleado, body.rubro);
    case "gruposConteo": return gruposConteo(empleado);
    case "guardarGrupoConteo": return guardarGrupoConteo(body.nombre, body.locales, empleado);
    case "borrarGrupoConteo": return borrarGrupoConteo(body.id, empleado);
    case "pedirConteoMasivo": return pedirConteoMasivo(body.locales, body.tipo, empleado, body.rubro);
    case "cancelarPedidosMasivo": return cancelarPedidosMasivo(body.locales, empleado);
    case "pedirConteoFinal": return pedirConteo(body.local, "final", empleado, body.rubro);
    case "pedirConteoInicial": return pedirConteo(body.local, "inicial", empleado, body.rubro);
    case "reabrirConteoInicial": return reabrirConteoInicial(body.local, body.pin, body.motivo, empleado, body.inventarioId, body.rubro);
    case "corregirInventarioLote": return corregirInventarioLote(body.local, body.inventarioId, body.valores, body.motivo, body.cerrar, empleado);
    case "cerrarReapertura": return cerrarReapertura(body.local, body.parte, empleado);
    case "cerrarConteoAbierto": return cerrarConteoAbierto(body.local, body.inventarioId, empleado);
    case "cancelarPedidoConteo": return cancelarPedidoConteo(body.local, empleado);
    case "pedidoConteo": return pedidoConteo(body.local, empleado);
    case "liberarInventario": return liberarInventario(body.local, body.inventarioId, body.pin, body.mostrar !== false, empleado);
    case "desbloquearConteoCamara": return desbloquearConteoCamara(body.local, body.pin, body.motivo, empleado);
    case "desbloquearInventario": return desbloquearInventario(body.local, body.inventarioId, body.pin, body.motivo, empleado, body.rubro);
    case "controlStock": return controlStock(empleado);
    case "controlDetalle": return controlDetalle(body.local, body.inventarioId, empleado);
    case "etiquetar": return etiquetar(body.clienteId, body.local, body.items, body.vencimientos, empleado);
    case "cambiarVencimiento": return cambiarVencimiento(body.clienteId, body.local, body.id, body.de, body.f, body.k, body.c, empleado);
    case "registrarMerma": return registrarMerma(body.clienteId, body.local, body.saborId, body.kilos, body.lugar, body.motivo, empleado);
    case "trasladoEnviar": return trasladoEnviar(body.clienteId, body.origen, body.destino, body.items, empleado);
    case "trasladoRecibir": return trasladoRecibir(body.trasladoId, body.recibidos, empleado);
    case "trasladoCancelar": return trasladoCancelar(body.trasladoId, empleado);
    case "trasladoDiferencia": return trasladoDiferencia(body.trasladoId, body.resolucion, body.motivo, empleado);
    case "traslados": return trasladosLista(body.local, empleado);
    case "pedirAjuste": return pedirAjuste(body.clienteId, body.local, body.motivo, empleado);
    case "decidirAjuste": return decidirAjuste(body.ajusteId, body.decision, body.motivo, body.pin, empleado);
    case "guardarAjuste": return guardarAjuste(body.clienteId, body.ajusteId, body.local, body.items, empleado, body.kilos);
    case "stockVecino": return stockVecino(body.local, body.otro, empleado);
    case "cambioSabor": return cambioSabor(body.clienteId, body.local, body.desde, body.hacia, body.cantidad, body.kilos, body.motivo, empleado);
    case "anular": return anular(body.registroId, body.motivo, empleado, body.pin);
    case "eliminarRegistro": return eliminarRegistro(body.registroId, empleado);
    case "altaEmpleado": return altaEmpleado(body.nombre, body.rol, body.local, empleado);
    case "bajaEmpleado": return bajaEmpleado(body.empleadoId, empleado);
    case "eliminarEmpleado": return eliminarEmpleado(body.empleadoId, empleado);
    case "resetPin": return resetPin(body.empleadoId, empleado);
    case "editarNombreEmpleado": return editarNombreEmpleado(body.empleadoId, body.nombre, empleado);
    case "cambiarRolEmpleado": return cambiarRolEmpleado(body.empleadoId, body.rol, empleado);
    case "empleadosAdmin": return empleadosAdmin(body.local, empleado);
    case "adminSabor": return adminSabor(body.sabor, empleado);
    case "eliminarSabor": return eliminarSabor(body.saborId, empleado);
    case "minimoMasivo": return minimoMasivo(body.cambios, body.detalle, empleado);
    case "saborPaisMasivo": return saborPaisMasivo(body.ids, body.pais, body.modo, empleado);
    case "saboresAdmin": return saboresAdmin(empleado);
    case "adminLocal": return adminLocal(body.localDatos, empleado);
    case "localesAdmin": return localesAdmin(empleado);
    case "informeAlertas": return informeAlertas(empleado);
    case "auditoriaDatos": return auditoriaDatos(body, empleado);
    case "movimientosOperacion": return movimientosOperacion(body, empleado);
    case "movimientoRevisado": return movimientoRevisado(body.clave, empleado);
    case "auditoriaDecisiones": return auditoriaDecisiones(empleado);
    case "auditoriaDecidir": return auditoriaDecidir(body.clave, body.problema, body.opcion, body.titulo, body.nota, body.desde, body.hasta, empleado);
    case "guardarLocalAdmin": return guardarLocalAdmin(body.local, body.opciones, body.grupo, body.region, body.pais, empleado, body.maxEquipos);
    case "crearLocalAdmin": return crearLocalAdmin(body.nombre, body.grupo, body.region, body.pais, empleado);
    case "localesAdminMasivo": return localesAdminMasivo(body.locales, body.clave, body.valor, empleado, body.opciones, body.cupo);
    case "toggleSaborLocal": return toggleSaborLocal(body.saborId, body.local, empleado);
    case "guardarProduccionSabores": return guardarProduccionSabores(body.local, body.ids, empleado);
    case "equiposLocal": return equiposLocal(body.local, empleado);
    case "equipoDecidir": return equipoDecidir(body.clave, body.decision, body.nombre, body.local, empleado);
    case "generarCodigoEquipo": return generarCodigoEquipo(body.local, empleado);
    default: return { ok: false, error: "Acción desconocida: " + accion };
  }
}

/* ============================================================
   SESIÓN — token propio firmado (HMAC), sin cuentas de Google
============================================================ */

function _secret() {
  const s = PropertiesService.getScriptProperties().getProperty("SESSION_SECRET");
  if (!s) throw new Error("Falta configurar SESSION_SECRET en Propiedades del script (ver cabecera de Code.gs).");
  return s;
}

function _firmar(payloadB64) {
  const bytes = Utilities.computeHmacSha256Signature(payloadB64, _secret());
  return Utilities.base64EncodeWebSafe(bytes);
}

/** Fin de la jornada comercial (7am a 3am del día siguiente) que
 *  contiene el momento "desde": si ya pasaron las 3am pero todavía no
 *  son las 7am, es la franja "muerta" entre jornadas y se toma como
 *  parte de la jornada que recién arranca (corta a las 3am de mañana),
 *  igual que cualquier login después de las 7am. Si todavía no son las
 *  3am, corta hoy a las 3am (esa jornada arrancó ayer a las 7am). */
function _finDeJornada(desde) {
  const d = new Date(desde);
  const limite = new Date(d.getFullYear(), d.getMonth(), d.getDate(), JORNADA_FIN_HORA, 0, 0, 0);
  if (d.getHours() >= JORNADA_FIN_HORA) limite.setDate(limite.getDate() + 1);
  return limite.getTime();
}

/** Token = "<payload>.<firma>", payload = base64(empleadoId|expiraUnix).
 *  No lleva rol ni local — esos se releen frescos de Empleados en CADA
 *  request, así que un reset de PIN, una baja o un cambio de rol surten
 *  efecto al toque, sin esperar a que venza el token. Dura hasta el
 *  cierre de la jornada comercial (7am a 3am), no un tope fijo de
 *  horas — así nadie queda desconectado a mitad de turno. */
function _emitirToken(empleadoId, empleadoConocido) {
  // Si quien llama ya tiene al empleado con su pin_hash actualizado (login()), no hace falta
  // vaciar escrituras pendientes ni releer toda la hoja Empleados: eso era lo más lento del login.
  if (!empleadoConocido) SpreadsheetApp.flush(); // por si el PIN se acaba de crear en este mismo pedido
  const expira = _finDeJornada(Date.now());
  const payloadB64 = Utilities.base64EncodeWebSafe(String(empleadoId) + "|" + expira + "|" + _versionSesion(empleadoConocido || _empleadoPorId(empleadoId)));
  return payloadB64 + "." + _firmar(payloadB64);
}

/** Marca de la sesión atada al PIN guardado: si el PIN se resetea o cambia, los tokens
 *  que ya estaban emitidos dejan de valer (antes seguían vivos hasta el cierre de la jornada). */
function _versionSesion(empleado) {
  return _firmar("v|" + String((empleado && empleado.pin_hash) || "")).slice(0, 10);
}

function _verificarSesion(token) {
  if (!token || typeof token !== "string") return { ok: false, sesionInvalida: true, error: "No autenticado." };
  const partes = token.split(".");
  if (partes.length !== 2) return { ok: false, sesionInvalida: true, error: "Token inválido." };
  const payloadB64 = partes[0], firma = partes[1];
  if (_firmar(payloadB64) !== firma) return { ok: false, sesionInvalida: true, error: "Token inválido." };

  let decodificado;
  try { decodificado = Utilities.newBlob(Utilities.base64DecodeWebSafe(payloadB64)).getDataAsString(); }
  catch (err) { return { ok: false, sesionInvalida: true, error: "Token inválido." }; }
  const campos = decodificado.split("|");
  if (campos.length < 2 || campos.length > 3) return { ok: false, sesionInvalida: true, error: "Token inválido." };
  const empleadoId = campos[0];
  const expira = Number(campos[1]);
  const version = campos[2]; // los tokens emitidos antes de la 1.58.0 no lo traen: valen hasta que venzan
  if (!empleadoId || !expira || Date.now() > expira) {
    return { ok: false, sesionInvalida: true, error: "Tu sesión expiró. Volvé a ingresar tu PIN." };
  }

  // Primero con la copia de pocos segundos; si ahí no cierra (no está, está de baja o cambió el PIN) se confirma
  // contra la hoja real, así un alta o un PIN recién cambiado nunca se rechazan por una copia vieja.
  const valido = (e) => !!e && _esVerdadero(e.activo) !== false && (version === undefined || version === _versionSesion(e));
  let empleado = null;
  try { empleado = _leerCrudoCache("Empleados").filter((e) => String(e.id) === String(empleadoId))[0] || null; } catch (err) { empleado = null; }
  if (!valido(empleado)) empleado = _empleadoPorId(empleadoId);
  if (!empleado || _esVerdadero(empleado.activo) === false) {
    return { ok: false, sesionInvalida: true, error: "Tu acceso ya no está activo." };
  }
  if (version !== undefined && version !== _versionSesion(empleado)) {
    return { ok: false, sesionInvalida: true, error: "Tu PIN cambió. Volvé a ingresar." };
  }
  return { ok: true, empleado: empleado };
}

function _empleadoPublico(empleado) {
  return { id: empleado.id, nombre: empleado.nombre, rol: empleado.rol, local: empleado.local || "", locales: _localesDe(empleado), tienePin: !!String(empleado.pin_hash || "") };
}

/** Cualquier empleado logueado puede corregir SU PROPIO nombre (typos al
 *  darlo de alta) — nunca el de otro, eso sigue siendo alta/edición desde
 *  Equipo. No hace falta ningún rol especial. */
function actualizarMiNombre(nombre, empleado) {
  nombre = String(nombre || "").trim();
  if (!nombre) return { ok: false, error: "El nombre no puede quedar vacío." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    return _actualizarCrudo("Empleados", empleado.id, { nombre: nombre });
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================
   LOGIN — PIN de 4 dígitos con hash+salt, bloqueo tras 5 intentos
============================================================ */

function _hashPin(pin, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(pin) + ":" + salt);
  return Utilities.base64Encode(bytes);
}

function _pinValido(pin) {
  return /^[0-9]{4}$/.test(String(pin || ""));
}

function localesActivos() {
  const filas = _leerCrudo("Locales").filter((l) => _esVerdadero(l.activo) !== false);
  return {
    ok: true,
    locales: filas.map((l) => ({
      nombre: l.nombre, grupo: l.grupo || "", tieneClave: !!String(l.clave || "").trim(),
      esGestion: _esVerdadero(l.operaciones) === true,
      deposito: _esVerdadero(l.deposito) === true,
      controlEquipos: _esVerdadero(l.control_equipos) === true,
      pais: _esVerdadero(l.operaciones) === true ? "" : _paisDeLocal(l),
    })),
  };
}

/** Contraseña por local (no es el PIN de nadie): un candado extra para
 *  que no cualquiera que abra la app en una PC vea la nómina de un
 *  local. Se pide solo al buscar/elegir el local en el login general
 *  (no en una tablet ya fijada, que salta directo a "¿quién sos?").
 *  Se guarda en texto plano en la hoja Locales — admin/supervisor la
 *  ven ahí para pasársela al responsable de local. */
function verificarClaveLocal(local, clave) {
  const fila = _leerCrudo("Locales").filter((l) => String(l.nombre) === String(local))[0];
  if (!fila) return { ok: false, error: "No se encontró el local." };
  const claveGuardada = String(fila.clave || "").trim();
  if (!claveGuardada) {
    // Este local no tiene clave. Si igual se tipeó un código de admin (entrar a otro local desde una
    // tablet fijada), se valida igual: antes devolvía ok sin modoAdmin y el código parecía "incorrecto".
    const t0 = String(clave || "").trim();
    if (/^\d{6}$/.test(t0)) {
      const adm0 = _verificarCodigoAdmin(t0);
      if (adm0.ok) return { ok: true, modoAdmin: true };
      return { ok: true, adminError: adm0.error };
    }
    return { ok: true };
  }
  const tipeada = String(clave || "").trim();
  const rlKey = "clave:" + String(local).trim();
  const bloqueado = _rlBloqueado(rlKey, CLAVE_LOCAL_MAX_FALLOS);
  if (!bloqueado && tipeada === claveGuardada) { _rlLimpiar(rlKey); return { ok: true }; }
  // El código de admin (6 dígitos) también abre cualquier local, en lugar
  // de su contraseña. Solo se prueba si lo tipeado tiene pinta de código.
  if (/^\d{6}$/.test(tipeada)) {
    const adm = _verificarCodigoAdmin(tipeada);
    if (adm.ok) return { ok: true, modoAdmin: true };
    if (adm.bloqueado) return { ok: false, error: adm.error };
  }
  // El código de admin se prueba antes de este corte para que nadie pueda dejar a un admin afuera.
  if (bloqueado) return { ok: false, error: "Demasiados intentos con la contraseña de este local. Probá de nuevo en 10 minutos." };
  _rlFallo(rlKey, CLAVE_LOCAL_VENTANA);
  return { ok: false, error: "Contraseña incorrecta." };
}

/** Código único de admin (6 dígitos). Vive en Propiedades del script como
 *  ADMIN_CODE — nunca en la hoja ni en el repo. Como 6 dígitos sin límite
 *  se pueden probar a fuerza bruta, 5 errores seguidos bloquean los
 *  intentos 5 minutos (mismo criterio que el PIN personal). */
const ADMIN_CODE_FALLOS_KEY = "adminCodeFallos";
const ADMIN_CODE_MAX_FALLOS = 5;
const ADMIN_CODE_BLOQUEO_SEGUNDOS = 300;
function _verificarCodigoAdmin(codigo) {
  const cache = CacheService.getScriptCache();
  const fallos = Number(cache.get(ADMIN_CODE_FALLOS_KEY) || 0);
  if (fallos >= ADMIN_CODE_MAX_FALLOS) {
    return { ok: false, bloqueado: true, error: "Demasiados intentos con el código de admin. Probá de nuevo en 5 minutos." };
  }
  const esperado = PropertiesService.getScriptProperties().getProperty("ADMIN_CODE");
  if (!esperado) return { ok: false, error: "Falta configurar ADMIN_CODE en Propiedades del script." };
  if (String(codigo || "").trim() !== String(esperado).trim()) {
    cache.put(ADMIN_CODE_FALLOS_KEY, String(fallos + 1), ADMIN_CODE_BLOQUEO_SEGUNDOS);
    return { ok: false, error: "Código incorrecto." };
  }
  cache.remove(ADMIN_CODE_FALLOS_KEY);
  return { ok: true };
}

/** Admin entrando a un local real con el código de admin (en vez de la
 *  contraseña del local). Igual que Operaciones: sin PIN personal, porque
 *  el código es el factor. Solo admin o supervisor. */
/** El rol admin siempre necesita además su PIN personal (decidido por Gabi 08/11/2026): sabiendo la
 *  contraseña de Operaciones o el código de admin no alcanza para entrar como admin. Reusa login()
 *  para el control de intentos y el bloqueo de 5 min. Devuelve null si el PIN es correcto. */
function _exigirPinAdmin(empleado, pin, local) {
  if (!_pinValido(pin)) return { ok: false, pidePin: true, error: "Escribí tu PIN de administrador." };
  const r = login(empleado.id, pin, "", local, "", "", true);
  if (r && r.ok) return null;
  if (r && r.primeraVez) return { ok: false, pidePin: true, error: "Tu cuenta de administrador todavía no tiene PIN. Creálo entrando primero a un local." };
  return { ok: false, pidePin: true, error: (r && r.error) || "PIN incorrecto." };
}

function loginAdminLocal(empleadoId, codigo, local, pin) {
  if (!empleadoId) return { ok: false, error: "Falta elegir quién sos." };
  const filaLocal = _leerCrudo("Locales").filter((l) => String(l.nombre) === String(local))[0];
  if (!filaLocal) return { ok: false, error: "No se encontró el local." };
  const adm = _verificarCodigoAdmin(codigo);
  if (!adm.ok) return { ok: false, error: adm.error };
  const empleado = _empleadoPorId(empleadoId);
  if (!empleado) return { ok: false, error: "No se encontró ese empleado." };
  if (_esVerdadero(empleado.activo) === false) return { ok: false, error: "Ese usuario está dado de baja." };
  if (empleado.rol !== "admin" && empleado.rol !== "supervisor") return { ok: false, error: "No corresponde." };
  if (empleado.rol === "admin") { const e = _exigirPinAdmin(empleado, pin, local); if (e) return e; }
  _auditar("login_admin_codigo", empleado.id, empleado.nombre, "Entró a " + local + " con el código de admin" + (empleado.rol === "admin" ? " + PIN" : " (sin PIN)"));
  return _resultadoLogin(empleado, local, false, true);
}

/** Cambiar el PIN propio (cualquier rol): pide el PIN actual (con el mismo control de intentos del login).
 *  Si la persona todavía no tiene PIN (supervisor que entra por Operaciones), alcanza con la sesión.
 *  Devuelve un token nuevo, porque cambiar el PIN invalida los tokens anteriores. */
function cambiarMiPin(pinActual, pinNuevo, empleado) {
  if (!_pinValido(pinNuevo)) return { ok: false, error: "El PIN nuevo tiene que ser de 4 números." };
  const fila = _empleadoPorId(empleado.id);
  if (!fila) return { ok: false, error: "No se encontró tu usuario." };
  if (String(fila.pin_hash || "")) {
    if (!_pinValido(pinActual)) return { ok: false, error: "Escribí tu PIN actual." };
    if (String(pinActual) === String(pinNuevo)) return { ok: false, error: "El PIN nuevo tiene que ser distinto del actual." };
    const r = login(fila.id, pinActual, "", "", "", "");
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || "El PIN actual no es correcto." };
  }
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const salt = Utilities.getUuid();
    const r = _actualizarCrudo("Empleados", fila.id, { pin_hash: _hashPin(pinNuevo, salt), salt: salt, intentos: 0, bloqueado_hasta: "" });
    if (!r.ok) return r;
    _auditar("cambio_pin_propio", fila.id, fila.nombre, "Cambió su propio PIN");
  } finally {
    lock.releaseLock();
  }
  return { ok: true, token: _emitirToken(fila.id) };
}

/* ============================================================
   CONTROL DE EQUIPOS POR LOCAL (hoja Dispositivos, Locales.control_equipos=SI)
   Cada local puede tener hasta EQUIPOS_MAX (3) equipos aprobados, o los de Locales.max_equipos. Un equipo nuevo
   queda "pendiente" hasta que un encargado de ese local, un supervisor o un
   admin lo aprueba; no llega a probar el PIN. Admin y supervisor no cuentan ni
   necesitan aprobación. Quitar o rechazar no cierra sesiones ya abiertas.
============================================================ */

const EQUIPOS_MAX = 3; // por defecto; un local puede tener más con Locales.max_equipos (ej. 5)

/** Cupo de equipos de ESTE local: Locales.max_equipos si está cargado (1 a 20), si no 3. */
function _maxEquipos(local) {
  const fila = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local || "").trim())[0];
  const n = fila ? Math.floor(Number(fila.max_equipos)) : 0;
  return n >= 1 && n <= 20 ? n : EQUIPOS_MAX;
}

function _localConControlEquipos(local) {
  const fila = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local || "").trim())[0];
  return !!fila && _esVerdadero(fila.control_equipos) === true;
}

function _claveEquipo(equipoId, local) { return String(equipoId) + "@" + String(local || "").trim(); }

function _nombreEquipoLimpio(n) { return String(n || "").replace(/[<>]/g, "").trim().slice(0, 60) || "Equipo sin nombre"; }

/** Estado de este equipo para este local y esta persona. Si el equipo no está
 *  aprobado deja el pedido anotado como pendiente (para que lo vea el encargado).
 *  Devuelve { estado: "libre" | "aprobado" | "pendiente" | "lleno" | "sinId", usados, max, ... }. */
function _estadoEquipo(local, empleado, equipoId, equipoNombre) {
  if (empleado && (empleado.rol === "admin" || empleado.rol === "supervisor")) return { estado: "libre" };
  if (!_localConControlEquipos(local)) return { estado: "libre" };
  const MAX = _maxEquipos(local);
  if (!equipoId) return { estado: "sinId", max: MAX };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const filas = _leerCrudo("Dispositivos").filter((d) => String(d.local || "").trim() === String(local).trim());
    const usados = filas.filter((d) => d.estado === "aprobado").length;
    const clave = _claveEquipo(equipoId, local);
    const propia = filas.filter((d) => String(d.id) === clave)[0];
    const ahora = Date.now();
    const quien = empleado ? empleado.nombre : "";
    if (propia && propia.estado === "aprobado") {
      _actualizarCrudo("Dispositivos", clave, { ultimo_ts: ahora, ultimo_empleado: quien });
      return { estado: "aprobado", usados: usados, max: MAX };
    }
    const detalle = _nombreEquipoLimpio(equipoNombre);
    if (propia) {
      _actualizarCrudo("Dispositivos", clave, { estado: "pendiente", ultimo_ts: ahora, ultimo_empleado: quien });
    } else {
      _escribirCrudoConId("Dispositivos", { id: clave, equipo: String(equipoId), local: String(local).trim(), nombre: detalle, detalle: detalle, estado: "pendiente", solicitado_ts: ahora, ultimo_ts: ahora, ultimo_empleado: quien });
    }
    return { estado: usados >= MAX ? "lleno" : "pendiente", usados: usados, max: MAX, nombre: propia ? propia.nombre : detalle, desde: propia && propia.solicitado_ts ? Number(propia.solicitado_ts) : ahora };
  } finally {
    lock.releaseLock();
  }
}

/** Para login(): null si puede seguir, o la respuesta de error si el equipo no está aprobado. */
function _bloqueoPorEquipo(local, empleado, equipoId, equipoNombre) {
  const e = _estadoEquipo(local, empleado, equipoId, equipoNombre);
  if (e.estado === "libre" || e.estado === "aprobado") return null;
  if (e.estado === "sinId") return { ok: false, equipo: "sinId", error: "Recargá la app para actualizarla y volvé a intentar." };
  return { ok: false, equipo: e.estado, equipoInfo: e, error: e.estado === "lleno" ? "Este local ya tiene sus " + (e.max || EQUIPOS_MAX) + " equipos." : "Este equipo todavía no está aprobado." };
}

/** Acción pública: el cliente la llama al elegir el nombre, antes de pedir el PIN. */
function estadoEquipo(equipoId, equipoNombre, local, empleadoId) {
  if (!local) return { ok: false, error: "Falta el local." };
  const empleado = empleadoId ? _empleadoPorId(empleadoId) : null;
  const e = _estadoEquipo(local, empleado, equipoId, equipoNombre);
  if (e.estado === "sinId") return { ok: false, equipo: "sinId", error: "Recargá la app para actualizarla y volvé a intentar." };
  return { ok: true, estado: e.estado, usados: e.usados || 0, max: e.max || EQUIPOS_MAX, nombre: e.nombre || "", desde: e.desde || 0 };
}

function _puedeGestionarEquipos(empleado, local) {
  if (empleado.rol === "admin" || empleado.rol === "supervisor") return true;
  return empleado.rol === "encargado" && _esDeLocal(empleado, local);
}

function _equipoPublico(d) {
  return { clave: String(d.id), nombre: d.nombre, detalle: d.detalle || "", ultimoTs: Number(d.ultimo_ts) || 0, ultimoEmpleado: d.ultimo_empleado || "", aprobadoPor: d.aprobado_por || "" };
}

function equiposLocal(local, empleado) {
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeGestionarEquipos(empleado, local)) return { ok: false, error: "No tenés permiso para ver los equipos de ese local." };
  if (!_localConControlEquipos(local)) return { ok: true, controlado: false, max: EQUIPOS_MAX, aprobados: [], pendientes: [] };
  const MAX = _maxEquipos(local);
  const filas = _leerCrudo("Dispositivos").filter((d) => String(d.local || "").trim() === String(local).trim());
  return {
    ok: true, controlado: true, max: MAX,
    aprobados: filas.filter((d) => d.estado === "aprobado").map(_equipoPublico),
    pendientes: filas.filter((d) => d.estado === "pendiente").map(_equipoPublico),
  };
}

/** decision: "aprobar" (con nombre opcional), "rechazar" (un pendiente) o "quitar" (uno aprobado). */
function equipoDecidir(clave, decision, nombre, local, empleado) {
  if (!clave || !local) return { ok: false, error: "Faltan datos." };
  if (!_puedeGestionarEquipos(empleado, local)) return { ok: false, error: "No tenés permiso para gestionar los equipos de ese local." };
  if (["aprobar", "rechazar", "quitar"].indexOf(decision) === -1) return { ok: false, error: "Decisión inválida." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const filas = _leerCrudo("Dispositivos").filter((d) => String(d.local || "").trim() === String(local).trim());
    const fila = filas.filter((d) => String(d.id) === String(clave))[0];
    if (!fila) return { ok: false, error: "No se encontró ese equipo." };
    if (decision === "aprobar") {
      if (fila.estado === "aprobado") return { ok: true };
      const MAX = _maxEquipos(local);
      if (filas.filter((d) => d.estado === "aprobado").length >= MAX) return { ok: false, error: "Ya hay " + MAX + " equipos aprobados. Quitá uno para poder aprobar este." };
      const nuevoNombre = nombre ? _nombreEquipoLimpio(nombre) : fila.nombre;
      _actualizarCrudo("Dispositivos", clave, { estado: "aprobado", nombre: nuevoNombre, aprobado_ts: Date.now(), aprobado_por: empleado.nombre });
      _auditar("equipo_aprobado", empleado.id, empleado.nombre, "Aprobó el equipo «" + nuevoNombre + "» en " + local);
    } else if (decision === "rechazar") {
      if (fila.estado !== "pendiente") return { ok: false, error: "Ese pedido ya no está pendiente." };
      _actualizarCrudo("Dispositivos", clave, { estado: "rechazado" });
      _auditar("equipo_rechazado", empleado.id, empleado.nombre, "Rechazó el equipo «" + fila.nombre + "» en " + local);
    } else {
      if (fila.estado !== "aprobado") return { ok: false, error: "Ese equipo no está aprobado." };
      _actualizarCrudo("Dispositivos", clave, { estado: "quitado" });
      _auditar("equipo_quitado", empleado.id, empleado.nombre, "Quitó el equipo «" + fila.nombre + "» de " + local);
    }
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/* ---- Vincular un equipo con un código (sin contraseña del local) ----
   El encargado (o supervisor/admin) genera un código de 6 números desde Equipo › Equipos.
   Vale 15 minutos y una sola vez, y solo para ese local. Se guarda en CacheService,
   no en la hoja. Al usarlo el equipo queda aprobado directo (si hay lugar en el cupo). */
const VINCULO_MINUTOS = 15;
const VINCULO_MAX_FALLOS = 5;
const VINCULO_BLOQUEO_SEGUNDOS = 300;
function _vinculoKey(local, codigo) { return "vinc:" + String(local || "").trim() + ":" + String(codigo); }

/** "aprobado" | "pendiente" | "nuevo" para este equipo en este local. No escribe nada. */
function _estadoSoloLectura(local, equipoId) {
  if (!equipoId) return "nuevo";
  const clave = _claveEquipo(equipoId, local);
  const propia = _leerCrudo("Dispositivos").filter((d) => String(d.id) === clave)[0];
  if (!propia) return "nuevo";
  return propia.estado === "aprobado" ? "aprobado" : propia.estado === "pendiente" ? "pendiente" : "nuevo";
}

/** Acción pública y de solo lectura: ¿este equipo ya está vinculado a este local? */
function estadoEquipoLocal(equipoId, local) {
  if (!local) return { ok: false, error: "Falta el local." };
  if (!equipoId) return { ok: false, equipo: "sinId", error: "Recargá la app para actualizarla y volvé a intentar." };
  if (!_localConControlEquipos(local)) return { ok: true, estado: "libre" };
  return { ok: true, estado: _estadoSoloLectura(local, equipoId), max: _maxEquipos(local) };
}

function generarCodigoEquipo(local, empleado) {
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeGestionarEquipos(empleado, local)) return { ok: false, error: "No tenés permiso para sumar equipos a ese local." };
  if (!_localConControlEquipos(local)) return { ok: false, error: "Este local no tiene activado el control de equipos." };
  const MAX = _maxEquipos(local);
  const usados = _leerCrudo("Dispositivos").filter((d) => String(d.local || "").trim() === String(local).trim() && d.estado === "aprobado").length;
  if (usados >= MAX) return { ok: false, error: "Ya hay " + MAX + " equipos aprobados. Quitá uno para sumar otro." };
  const cache = CacheService.getScriptCache();
  let codigo = "";
  for (let i = 0; i < 20; i++) {
    const c = ("000000" + Math.floor(Math.random() * 1000000)).slice(-6);
    if (!cache.get(_vinculoKey(local, c))) { codigo = c; break; }
  }
  if (!codigo) return { ok: false, error: "No se pudo generar el código. Probá de nuevo." };
  const vence = Date.now() + VINCULO_MINUTOS * 60000;
  cache.put(_vinculoKey(local, codigo), JSON.stringify({ porId: empleado.id, por: empleado.nombre, vence: vence }), VINCULO_MINUTOS * 60);
  _auditar("equipo_codigo_generado", empleado.id, empleado.nombre, "Generó un código para sumar un equipo en " + local);
  return { ok: true, codigo: codigo, vence: vence, minutos: VINCULO_MINUTOS };
}

/** Con el código de admin ya verificado: deja este equipo aprobado en el local (si hay cupo). */
function _vincularConAdmin(local, equipoId, equipoNombre) {
  const MAX = _maxEquipos(local);
  const filas = _leerCrudo("Dispositivos").filter((d) => String(d.local || "").trim() === String(local).trim());
  const clave = _claveEquipo(equipoId, local);
  const propia = filas.filter((d) => String(d.id) === clave)[0];
  const usados = filas.filter((d) => d.estado === "aprobado").length;
  const nombre = _nombreEquipoLimpio(equipoNombre);
  if (propia && propia.estado === "aprobado") return { ok: true, estado: "aprobado", usados: usados, max: MAX, nombre: propia.nombre };
  if (usados >= MAX) return { ok: false, error: "Este local ya tiene sus " + MAX + " equipos. Quitá uno desde Equipo › Equipos para sumar este." };
  const ahora = Date.now();
  if (propia) {
    _actualizarCrudo("Dispositivos", clave, { estado: "aprobado", nombre: nombre, aprobado_ts: ahora, aprobado_por: "Admin (código)", ultimo_ts: ahora });
  } else {
    _escribirCrudoConId("Dispositivos", { id: clave, equipo: String(equipoId), local: String(local).trim(), nombre: nombre, detalle: nombre, estado: "aprobado", solicitado_ts: ahora, aprobado_ts: ahora, aprobado_por: "Admin (código)", ultimo_ts: ahora, ultimo_empleado: "" });
  }
  _auditar("equipo_vinculado_admin", "", "Admin (código)", "Equipo «" + nombre + "» vinculado a " + local + " con el código de admin");
  return { ok: true, estado: "aprobado", usados: usados + 1, max: MAX, nombre: nombre };
}

/** Acción pública: el equipo nuevo escribe el código de 6 números, después de elegir el local.
 *  También acepta el código de admin (entra como admin, sin vincular el equipo). */
function vincularEquipo(local, codigo, equipoId, equipoNombre, vincularConCodigoAdmin) {
  if (!local) return { ok: false, error: "Falta el local." };
  if (!equipoId) return { ok: false, equipo: "sinId", error: "Recargá la app para actualizarla y volvé a intentar." };
  if (!_localConControlEquipos(local)) return { ok: false, error: "Este local no usa control de equipos." };
  const tipeado = String(codigo || "").trim();
  if (!/^\d{6}$/.test(tipeado)) return { ok: false, error: "El código son 6 números." };
  const cache = CacheService.getScriptCache();
  const fKey = "vincFallos:" + String(local).trim();
  const fallos = Number(cache.get(fKey) || 0);
  if (fallos >= VINCULO_MAX_FALLOS) return { ok: false, error: "Demasiados intentos. Probá de nuevo en 5 minutos." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const key = _vinculoKey(local, tipeado);
    const crudo = cache.get(key);
    if (!crudo) {
      // No es un código de equipo: puede ser el código de admin.
      const adm = _verificarCodigoAdmin(tipeado);
      if (adm.ok && vincularConCodigoAdmin) return _vincularConAdmin(local, equipoId, equipoNombre);
      if (adm.ok) return { ok: true, modoAdmin: true };
      if (adm.bloqueado) return { ok: false, error: adm.error };
      cache.put(fKey, String(fallos + 1), VINCULO_BLOQUEO_SEGUNDOS);
      return { ok: false, error: "Código incorrecto o vencido." };
    }
    const info = JSON.parse(crudo);
    const MAX = _maxEquipos(local);
    const filas = _leerCrudo("Dispositivos").filter((d) => String(d.local || "").trim() === String(local).trim());
    const clave = _claveEquipo(equipoId, local);
    const propia = filas.filter((d) => String(d.id) === clave)[0];
    const usados = filas.filter((d) => d.estado === "aprobado").length;
    if (!(propia && propia.estado === "aprobado")) {
      if (usados >= MAX) return { ok: false, error: "Este local ya tiene sus " + MAX + " equipos. Pedile a tu encargado que quite uno." };
      const ahora = Date.now();
      const nombre = _nombreEquipoLimpio(equipoNombre);
      if (propia) {
        _actualizarCrudo("Dispositivos", clave, { estado: "aprobado", nombre: nombre, aprobado_ts: ahora, aprobado_por: info.por + " (código)", ultimo_ts: ahora });
      } else {
        _escribirCrudoConId("Dispositivos", { id: clave, equipo: String(equipoId), local: String(local).trim(), nombre: nombre, detalle: nombre, estado: "aprobado", solicitado_ts: ahora, aprobado_ts: ahora, aprobado_por: info.por + " (código)", ultimo_ts: ahora, ultimo_empleado: "" });
      }
      _auditar("equipo_vinculado_codigo", info.porId, info.por, "Equipo «" + nombre + "» vinculado a " + local + " con un código");
    }
    cache.remove(key); // de un solo uso
    cache.remove(fKey);
    const nuevos = usados + ((propia && propia.estado === "aprobado") ? 0 : 1);
    return { ok: true, estado: "aprobado", usados: nuevos, max: MAX, nombre: propia && propia.estado === "aprobado" ? propia.nombre : _nombreEquipoLimpio(equipoNombre) };
  } finally {
    lock.releaseLock();
  }
}

function empleadosLocal(local, equipoId) {
  if (!local) return { ok: false, error: "Falta el local." };
  // En un local con control de equipos la nómina no se muestra hasta que el equipo está aprobado.
  if (_localConControlEquipos(local) && _estadoSoloLectura(local, equipoId) !== "aprobado") {
    return { ok: false, equipo: "noAprobado", error: "Este equipo todavía no está vinculado a " + local + "." };
  }
  const filas = _leerCrudo("Empleados").filter((e) =>
    _esVerdadero(e.activo) !== false &&
    (e.rol === "colaborador" || e.rol === "encargado" || e.rol === "turno" || e.rol === "produccion") &&
    String(e.local || "").trim() === String(local).trim());
  return { ok: true, empleados: filas.map((e) => ({ id: e.id, nombre: e.nombre, rol: e.rol })) };
}

/** Quién puede ver la lista de admin/supervisores: solo quien ya tiene la contraseña de Operaciones
 *  (o el código de admin). Antes la lista era pública y cualquiera podía ver sus nombres e ids. */
function _claveGestionValida(local, clave) {
  const filaLocal = _leerCrudo("Locales").filter((l) => String(l.nombre) === String(local))[0];
  if (!filaLocal) return { ok: false, error: "No se encontró el local." };
  const rlKey = "gestion:" + String(local).trim();
  const bloqueado = _rlBloqueado(rlKey, GESTION_MAX_FALLOS);
  const tipeada = String(clave || "").trim();
  const claveGuardada = String(filaLocal.clave || "").trim();
  if (!bloqueado && tipeada && _esVerdadero(filaLocal.operaciones) === true && claveGuardada && tipeada === claveGuardada) { _rlLimpiar(rlKey); return { ok: true }; }
  if (/^\d{6}$/.test(tipeada)) {
    const adm = _verificarCodigoAdmin(tipeada);
    if (adm.ok) { _rlLimpiar(rlKey); return { ok: true }; }
    if (adm.bloqueado) return { ok: false, error: adm.error };
  }
  if (bloqueado) return { ok: false, error: "Demasiados intentos. Probá de nuevo en 15 minutos." };
  _rlFallo(rlKey, GESTION_VENTANA);
  return { ok: false, error: "Contraseña incorrecta." };
}

function empleadosGestion(local, clave) {
  const v = _claveGestionValida(local, clave);
  if (!v.ok) return v;
  const filas = _leerCrudo("Empleados").filter((e) =>
    _esVerdadero(e.activo) !== false && (e.rol === "admin" || e.rol === "supervisor"));
  return { ok: true, empleados: filas.map((e) => ({ id: e.id, nombre: e.nombre, rol: e.rol, tienePin: !!e.pin_hash })) };
}

/** Login a Operaciones (admin/supervisor) SIN PIN — Gabi decidió que ahí
 *  alcanza con la contraseña del local trucho "Operaciones" como único
 *  factor. Solo vale para un local marcado operaciones=SI y con
 *  contraseña realmente cargada (si no tiene contraseña, no se puede
 *  entrar así — si no, quedaría sin ninguna protección). Para un local
 *  real el PIN sigue siendo obligatorio, esto no lo toca. */
function loginGestion(empleadoId, clave, local, pin) {
  if (!empleadoId) return { ok: false, error: "Falta elegir quién sos." };
  const filaLocal = _leerCrudo("Locales").filter((l) => String(l.nombre) === String(local))[0];
  if (!filaLocal || _esVerdadero(filaLocal.operaciones) !== true) {
    return { ok: false, error: "Esto solo vale para el acceso de administración." };
  }
  const claveGuardada = String(filaLocal.clave || "").trim();
  if (!claveGuardada) {
    return { ok: false, error: "Operaciones no tiene una contraseña configurada todavía — hay que cargarla en la columna 'clave' de la hoja Locales." };
  }
  const rlKey = "gestion:" + String(local).trim();
  if (_rlBloqueado(rlKey, GESTION_MAX_FALLOS)) {
    _auditar("gestion_bloqueada", String(empleadoId), "", "Operaciones bloqueada por intentos fallidos");
    return { ok: false, error: "Demasiados intentos. Probá de nuevo en 15 minutos." };
  }
  if (String(clave || "").trim() !== claveGuardada) {
    _rlFallo(rlKey, GESTION_VENTANA);
    return { ok: false, error: "Contraseña incorrecta." };
  }
  _rlLimpiar(rlKey);
  const empleado = _empleadoPorId(empleadoId);
  if (!empleado) return { ok: false, error: "No se encontró ese empleado." };
  if (_esVerdadero(empleado.activo) === false) return { ok: false, error: "Ese usuario está dado de baja." };
  if (empleado.rol !== "admin" && empleado.rol !== "supervisor") return { ok: false, error: "No corresponde." };
  if (empleado.rol === "admin") { const e = _exigirPinAdmin(empleado, pin, local); if (e) return e; }
  _auditar("login_gestion_sin_pin", empleado.id, empleado.nombre, "Entró a Operaciones con la contraseña del local" + (empleado.rol === "admin" ? " + PIN" : " (sin PIN)"));
  return _resultadoLogin(empleado, local, true, true);
}

/**
 * Login por PIN. Dos casos:
 *  - Empleado sin pin_hash todavía (alta reciente o recién reseteado):
 *    hace falta pin + pinConfirm iguales, y ESO queda como su PIN.
 *  - Empleado con pin_hash: valida contra el hash guardado.
 * Bloquea 5 minutos tras 5 intentos incorrectos seguidos.
 */
function login(empleadoId, pin, pinConfirm, local, equipoId, equipoNombre, soloVerificar) {
  if (!empleadoId) return { ok: false, error: "Falta elegir quién sos." };
  if (!_pinValido(pin)) return { ok: false, error: "El PIN tiene que ser de 4 números." };

  // Control de equipos (solo en locales con Locales.control_equipos=SI): un equipo sin
  // aprobar no llega a probar el PIN, así que tampoco suma intentos fallidos.
  if (_localConControlEquipos(local)) {
    const bloqueo = _bloqueoPorEquipo(local, _empleadoPorId(empleadoId), equipoId, equipoNombre);
    if (bloqueo) return bloqueo;
  }

  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  let empleado = null;
  try {
    const sheet = _sheet("Empleados");
    const datos = sheet.getDataRange().getValues();
    const headers = datos[0];
    const col = {};
    headers.forEach((h, i) => { col[h] = i; });
    let fila = -1;
    for (let i = 1; i < datos.length; i++) {
      if (String(datos[i][col.id]) === String(empleadoId)) { fila = i; break; }
    }
    if (fila === -1) return { ok: false, error: "No se encontró ese empleado." };
    if (_esVerdadero(datos[fila][col.activo]) === false) return { ok: false, error: "Ese usuario está dado de baja." };

    const bloqueadoHasta = Number(datos[fila][col.bloqueado_hasta]) || 0;
    if (bloqueadoHasta > Date.now()) {
      const minutos = Math.ceil((bloqueadoHasta - Date.now()) / 60000);
      return { ok: false, error: "PIN bloqueado por intentos incorrectos. Probá de nuevo en " + minutos + " min." };
    }

    const pinHash = String(datos[fila][col.pin_hash] || "");
    const nombre = datos[fila][col.nombre];

    if (!pinHash) {
      // Primera vez (o recién reseteado): pin y pinConfirm tienen que coincidir.
      if (!_pinValido(pinConfirm) || String(pin) !== String(pinConfirm)) {
        return { ok: false, error: "Repetí el mismo PIN en los dos campos para crearlo.", primeraVez: true };
      }
      const salt = Utilities.getUuid();
      const hash = _hashPin(pin, salt);
      sheet.getRange(fila + 1, col.pin_hash + 1).setValue(hash);
      sheet.getRange(fila + 1, col.salt + 1).setValue(salt);
      datos[fila][col.pin_hash] = hash; datos[fila][col.salt] = salt; // el empleado que armamos abajo ya lleva el PIN nuevo
      _invalidarHojaCache("Empleados");
      sheet.getRange(fila + 1, col.intentos + 1).setValue(0);
      sheet.getRange(fila + 1, col.bloqueado_hasta + 1).setValue("");
      _auditar("pin_creado", empleadoId, nombre, "Primer PIN creado");
    } else {
      const salt = String(datos[fila][col.salt] || "");
      if (_hashPin(pin, salt) !== pinHash) {
        const intentos = (Number(datos[fila][col.intentos]) || 0) + 1;
        sheet.getRange(fila + 1, col.intentos + 1).setValue(intentos);
        if (intentos >= INTENTOS_MAX) {
          sheet.getRange(fila + 1, col.bloqueado_hasta + 1).setValue(Date.now() + BLOQUEO_MS);
          _auditar("pin_bloqueado", empleadoId, nombre, "5 intentos incorrectos");
          return { ok: false, error: "PIN incorrecto. Se bloqueó por 5 minutos por intentos fallidos." };
        }
        return { ok: false, error: "PIN incorrecto (" + intentos + "/" + INTENTOS_MAX + ")." };
      }

      // Solo escribimos si hacía falta limpiar algo — la gran mayoría de los
      // logins ya tienen intentos=0 y bloqueado_hasta vacío, y reescribir lo
      // mismo que ya había es una ida a Sheets de más en el caso común.
      const intentosActuales = Number(datos[fila][col.intentos]) || 0;
      if (intentosActuales !== 0 || datos[fila][col.bloqueado_hasta]) {
        sheet.getRange(fila + 1, col.intentos + 1).setValue(0);
        sheet.getRange(fila + 1, col.bloqueado_hasta + 1).setValue("");
      }
    }
    // Armamos el empleado con la fila que ya leímos — pedirlo nuevo con
    // _empleadoPorId() releería la hoja Empleados entera para nada.
    empleado = {};
    headers.forEach((h, i) => { empleado[h] = _celdaComoTexto(datos[fila][i]); });
  } finally {
    lock.releaseLock();
  }

  // Solo comprobar el PIN (lo usa _exigirPinAdmin): sin token ni datos del local, que acá sobran.
  if (soloVerificar) return { ok: true };

  // Soltamos el candado global ACÁ, antes de armar la respuesta — lo que
  // sigue (emitir el token y, si corresponde, traer los datos del local)
  // es de solo lectura y no necesita bloquear a otros locales mientras
  // tanto. Esto es lo que más recorta la espera cuando varias personas
  // entran casi al mismo tiempo en distintos locales.
  return _resultadoLogin(empleado, local, false, true);
}

/** Arma la respuesta del login. Si el cliente ya sabe con qué local va a
 *  trabajar (deviceLocal fijo en la tablet, o el que se eligió en el
 *  selector para armar la lista de "¿quién sos?"), le devolvemos también
 *  los datos de ese local en la MISMA respuesta — así el cliente no
 *  necesita una segunda ida y vuelta a Apps Script (que es lo que más
 *  demora siente en este stack) para tener algo para mostrar. */
/** `esLocalDeGestion` lo pasa quien llama (ya lo sabe: login() nunca es
 *  Operaciones, loginGestion() ya leyó Locales para validar la clave) —
 *  evita una lectura de más acá, que antes releía toda la hoja Locales
 *  para algo que el caller ya tenía resuelto. */
function _resultadoLogin(empleado, local, esLocalDeGestion, empleadoActual) {
  const resultado = { ok: true, token: _emitirToken(empleado.id, empleadoActual ? empleado : null), empleado: _empleadoPublico(empleado) };
  // Admin/supervisor entrando por Operaciones no aterriza en ningún local
  // real (el cliente arranca en "elegí el local arriba"), así que traer el
  // stock/historial de "Operaciones" es trabajo de más — ahí es donde más
  // se siente la demora, porque lee toda la hoja Registros para nada.
  if (local && !esLocalDeGestion && _puedeVerLocal(empleado, local)) {
    try { resultado.datos = datos(local, empleado); } catch (err) { /* si falla, el cliente lo pide aparte */ }
  }
  return resultado;
}

/* ============================================================
   DATOS — carga inicial + polling (reemplaza los onSnapshot)
============================================================ */

function _puedeVerLocal(empleado, local) {
  if (empleado.rol === "admin" || empleado.rol === "supervisor") return true;
  return _esDeLocal(empleado, local);
}

/** Locales de una persona: el suyo (Empleados.local) más los extra (Empleados.locales_extra, separados por coma).
 *  Así un responsable de Chile entra una vez y cambia entre sus locales y la planta (cada uno sigue siendo independiente). */
function _localesDe(empleado) {
  const lista = [String((empleado && empleado.local) || "").trim()];
  String((empleado && empleado.locales_extra) || "").split(",").forEach((x) => { x = x.trim(); if (x && lista.indexOf(x) === -1) lista.push(x); });
  return lista.filter((x) => x);
}
function _esDeLocal(empleado, local) {
  const l = String(local || "").trim();
  return !!l && _localesDe(empleado).indexOf(l) !== -1;
}

const DATOS_CACHE_SEGUNDOS = 45; // más que POLL_MS (30s) del cliente, para que la mayoría de los sondeos reutilicen el cache en vez de releer toda la hoja de Registros

/** Registros se lee entero y se filtra por fecha/local en JS (ver
 *  _leerCrudo) — se usó una búsqueda binaria por fecha acá (_leerDesdeTs,
 *  sacada 13/10/2026), pero asumía que la columna ts nunca decrece fila
 *  a fila, y una fila que alguien borra a mano en el Sheet (clic derecho
 *  > eliminar contenido, no eliminar fila) queda como una fila en blanco
 *  en el MEDIO de la hoja con ts=0 — eso rompe el supuesto y la búsqueda
 *  podía arrancar a leer varias filas más abajo de lo que correspondía,
 *  descartando en silencio ingresos/salidas reales que sí estaban dentro
 *  de los DIAS_HISTORIAL (causa confirmada del stock negativo en
 *  Obelisco CABA y Shopping Abasto CABA el 12/10/2026). Con el volumen
 *  actual (un local activo acumula unas pocas centenas de filas en 60
 *  días) leer la hoja entera no tiene costo relevante, y se sigue
 *  cacheando por local (ver datos()) para no repetirlo en cada polling. */
/* ============================================================
   CATÁLOGO POR PAÍS
   Cada local tiene un país (Locales.pais; vacío = Argentina). Cada sabor se vende en
   "todos los países" (Sabores.paises vacío), menos los de Sabores.paises_excluidos, o
   "solo en" los países de Sabores.paises. "(ninguno)" = no lo ve nadie. Un país nuevo
   hereda solo los sabores de "todos". Solo un admin cambia esto.
============================================================ */
const PAIS_DEFECTO = "Argentina";
const PAIS_NINGUNO = "(ninguno)";
function _normPais(p) { return String(p || "").trim().toLowerCase(); }
function _listaPaises(v) { return String(v || "").split(",").map((x) => x.trim()).filter(Boolean); }
function _paisDeLocal(filaLocal) { return String((filaLocal && filaLocal.pais) || "").trim() || PAIS_DEFECTO; }
function _saborEnPais(s, pais) {
  const p = _normPais(pais);
  if (_listaPaises(s.paises_excluidos).some((x) => _normPais(x) === p)) return false;
  const lista = _listaPaises(s.paises);
  if (!lista.length) return true;
  return lista.some((x) => _normPais(x) === p);
}
/** Peso promedio de un sabor en un país: Sabores.peso_paises es un JSON {"Marruecos":4.4}; si el país no está, vale el peso general. */
function _pesoDeSabor(s, pais) {
  let porPais = {};
  try { porPais = JSON.parse(String(s.peso_paises || "{}")) || {}; } catch (e) { porPais = {}; }
  const p = _normPais(pais);
  const clave = Object.keys(porPais).filter((k) => _normPais(k) === p)[0];
  const v = clave !== undefined ? Number(porPais[clave]) : NaN;
  return v > 0 ? v : (Number(s.peso) || 0);
}
/** Texto de un sabor en un país: raw es un JSON {"Marruecos":"Fraise"} (Sabores.nombre_paises / categoria_paises); si el país no está, vale el general. */
function _textoPorPais(raw, pais, general) {
  let porPais = {};
  try { porPais = JSON.parse(String(raw || "{}")) || {}; } catch (e) { porPais = {}; }
  const p = _normPais(pais);
  const clave = Object.keys(porPais).filter((k) => _normPais(k) === p)[0];
  const v = clave !== undefined ? String(porPais[clave] || "").trim() : "";
  return v || general;
}
/** "" si todos los sabores con cantidad se venden en el país de ese local; si no, el mensaje de error. */
function _errorPaisItems(local, items, catalogo) {
  const fila = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
  const pais = _paisDeLocal(fila);
  const porId = {};
  catalogo.forEach((sab) => { porId[String(sab.id)] = sab; });
  const fuera = Object.keys(items).filter((id) => (Number(items[id]) || 0) > 0 && porId[String(id)] && !_saborEnPais(porId[String(id)], pais)).map((id) => porId[String(id)].nombre);
  return fuera.length ? "No se vende en " + pais + ": " + fuera.join(", ") + "." : "";
}

/** (1.111.0) "" si ningún sabor con cantidad > 0 es de un RUBRO APAGADO del local (Locales.lleva_<rubro>=NO); si no, el mensaje de error.
 *  Los sabores que el local solo excluyó a mano (sabores_excluidos) no se rechazan acá: el local puede seguir teniendo stock de ellos. */
function _errorRubroItems(local, items, catalogo) {
  const fila = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
  const ap = _rubrosApagados(fila);
  const porId = {};
  (catalogo || _leerCrudo("Sabores")).forEach((sab) => { porId[String(sab.id)] = sab; });
  if (_esVerdadero(fila && fila.lleva_insumos) !== true) { // (1.150.0) insumos secos: solo en locales con lleva_insumos=SI
    const fi = Object.keys(items || {}).filter((id) => (Number(items[id]) || 0) > 0 && porId[String(id)] && String(porId[String(id)].familia || "") === "insumos").map((id) => porId[String(id)].nombre);
    if (fi.length) return "Este local no lleva insumos secos (" + fi.join(", ") + ").";
  }
  if (!ap.length) return "";
  const fuera = Object.keys(items || {}).filter((id) => (Number(items[id]) || 0) > 0 && porId[String(id)] && ap.indexOf(_rubroDeSabor(porId[String(id)])) !== -1).map((id) => porId[String(id)].nombre);
  return fuera.length ? "Este local no lleva ese rubro (" + fuera.join(", ") + "). Lo maneja el supervisor en la planilla." : "";
}

function _datosSinCache(local, empleado) {
  const stockFilas = _leerCrudo("Stock").filter((s) => String(s.local || "").trim() === String(local).trim());
  const stock = stockFilas.length ? _stockPublico(stockFilas[0]) : null;
  // El stock es "último conteo + movimientos posteriores": se traen TODOS los movimientos desde el último conteo
  // (o toda la historia si nunca hubo uno), aunque pasen de DIAS_HISTORIAL. Si no, un local con el último conteo
  // viejo calcularía el stock con la ventana recortada y mostraría (y validaría) un número equivocado.
  const limite = Math.min(Date.now() - DIAS_HISTORIAL * 864e5, stock ? Number(stock.ts) || 0 : 0);
  const todosReg = _leerCrudo("Registros").filter((r) => String(r.local || "").trim() === String(local).trim());
  const registros = todosReg
    .filter((r) => Number(r.ts) >= limite)
    .map(_registroPublico);

  const saboresFilas = _leerCrudoCache("Sabores").filter((s) => _esVerdadero(s.activo) !== false);
  const filaLocal = _leerCrudoCache("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
  const paisDelLocal = _paisDeLocal(filaLocal);
  const sabores = saboresFilas
    .filter((s) => String(s.familia || "") !== "insumos") // (1.150.0) los insumos secos viven aparte (payload `insumos`): no entran a Salida, Conteo, Pedido ni Stock de helado
    .map((s) => ({ id: String(s.id), nombre: _textoPorPais(s.nombre_paises, paisDelLocal, s.nombre), tipo: s.tipo, minimo: Number(s.minimo) || 0, orden: Number(s.orden) || 0, categoria: _textoPorPais(s.categoria_paises, paisDelLocal, s.categoria || "Cremas"), peso: _pesoDeSabor(s, paisDelLocal), familia: s.familia || "vasquetas", cantidad_maestra: Number(s.cantidad_maestra) || 0, vida_util_dias: Number(s.vida_util_dias) || 0, codigo_fabrica: _codigoFabrica(s.codigo_fabrica), plu: _plu(s.plu) }))
    .sort((a, b) => a.orden - b.orden);

  // Sabores que ESTE local marcó que no tiene (ej. Baldes en un local que
  // no vende baldes) — columna Locales.sabores_excluidos, ids separados
  // por coma. No se sacan del catálogo global (sabores arriba), solo se
  // le avisa al cliente cuáles ocultar en las grillas de este local; así
  // nombre(id) sigue funcionando para movimientos viejos de un sabor que
  // se excluyó después.
  // Rubros apagados del local (columnas Locales.lleva_<rubro>=NO): se suman a los excluidos.
  const excluidos = _excluidosDelLocal(filaLocal, saboresFilas);
  // Catálogo por país: sabores que NO se venden en el país de este local (el cliente los oculta
  // en todas las grillas y en la pestaña Sabores del local; nombre(id) sigue resolviendo en Historial).
  const pais = _paisDeLocal(filaLocal);
  const fueraDePais = saboresFilas.filter((s) => !_saborEnPais(s, pais)).map((s) => String(s.id));
  // Locales.produccion=SI habilita el link "Producción" dentro de Ingreso
  // (hoy solo Unicenter) — ver registrar(), subtipo "produccion".
  const produccion = filaLocal ? _esVerdadero(filaLocal.produccion) === true : false;
  // Locales.produccion_rubros: qué rubros fabrica este local (ids separados por
  // coma: vasquetas, baldes, icepops, chocolateria, glutenfree). Vacío = todos.
  const produccionRubros = filaLocal ? _rubrosProduccion(filaLocal.produccion_rubros) : [];
  // Locales.produccion_sabores: qué sabores fabrica este local (ids separados por coma). Vacío = todos
  // los del rubro. Es independiente de sabores_excluidos («Lo tenemos»): un sabor que se produce sigue
  // en Producción, Salida y Stock aunque el local no lo reciba por remito.
  const produccionSabores = (produccion && filaLocal) ? _idsLista(filaLocal.produccion_sabores) : [];
  // Locales.ingreso_solo_produccion=SI (y produccion=SI): el local solo fabrica (ej. Marruecos). Su pestaña Ingreso
  // ES la pantalla de Producción (sin botón aparte, sin remito) y el servidor rechaza un ingreso común de helado.
  const ingresoSoloProduccion = produccion && filaLocal ? _esVerdadero(filaLocal.ingreso_solo_produccion) === true : false;
  // Locales.escaner_peso=SI habilita, en Salida, el escaneo del código de barras
  // del rótulo de fábrica (peso por vasqueta). Piloto: hoy solo "Local prueba".
  // Locales.kilos_reales=SI: los kilos de las vasquetas son reales (remito, conteo y peso al sacar),
  // sin peso promedio. Implica el peso por vasqueta al sacar (pad «¿Cuánto pesa?» y escáner).
  const kilosReales = filaLocal ? _esVerdadero(filaLocal.kilos_reales) === true : false;
  const kilosSoloConteo = _kilosSoloConteo(filaLocal);
  const escanerPeso = kilosReales || (filaLocal ? _esVerdadero(filaLocal.escaner_peso) === true : false);
  // Escáner por función, independiente de los kilos: Locales.escaner_salida=SI → «Escanear vasqueta» en Salida/Desperdicio;
  // Locales.escaner_conteo=SI → «Contar escaneando» en Conteo físico. Ninguno pide el peso al tocar un sabor ni activa kilos reales.
  // escaner_peso (piloto de peso) y kilos_reales siguen prendiendo los dos, como antes.
  const escanerSalida = escanerPeso || (filaLocal ? _esVerdadero(filaLocal.escaner_salida) === true : false);
  const escanerConteo = escanerPeso || (filaLocal ? _esVerdadero(filaLocal.escaner_conteo) === true : false);
  // Locales.sin_escaner=SI: el local pesa por pad («¿Cuánto pesa?») y no ve el botón de escanear (ej. Unicenter: su balanza imprime otra etiqueta).
  const sinEscaner = filaLocal ? _esVerdadero(filaLocal.sin_escaner) === true : false;
  // Locales.venta_dia=SI habilita, en Salida, "Venta del día" (chocolatería): una
  // salida con lo que dice la caja al cerrar. Piloto: hoy solo "Local prueba".
  const ventaDia = filaLocal ? _esVerdadero(filaLocal.venta_dia) === true : false;

  // Locales.control_equipos=SI: el local tiene control de equipos (pestaña Equipo > Equipos).
  const controlEquipos = filaLocal ? _esVerdadero(filaLocal.control_equipos) === true : false;
  // Locales.stock_valorizado=SI: el local tiene la solapa Gestión (stock valorizado de referencia). Solo es la bandera:
  // los precios NO viajan acá, los entrega preciosStock() solo a los roles autorizados.
  const stockValorizado = filaLocal ? _esVerdadero(filaLocal.stock_valorizado) === true : false;
  const insumos = _insumosDeLocal(local, filaLocal, saboresFilas, todosReg);
  return { insumos: insumos, chocoLocal: _chocoLocalDe(local, saboresFilas), stockValorizado: stockValorizado, registros: registros, stock: stock, sabores: sabores, excluidos: excluidos, pais: pais, fueraDePais: fueraDePais, produccion: produccion, produccionRubros: produccionRubros, produccionSabores: produccionSabores, ingresoSoloProduccion: ingresoSoloProduccion, escanerPeso: escanerPeso, escanerSalida: escanerSalida, escanerConteo: escanerConteo, sinEscaner: sinEscaner, ventaDia: ventaDia, controlEquipos: controlEquipos, kilosReales: kilosReales, kilosSoloConteo: kilosSoloConteo };
}

function _cacheKeyDatos(local) {
  return "datos_" + local;
}

/** Invalida el cache de un local — se llama después de cualquier
 *  escritura que le cambie los datos (registrar, conteo, anular), así
 *  la propia persona ve su movimiento reflejado al toque en vez de
 *  esperar hasta 20s a que venza el cache. */
function _invalidarCacheDatos(local) {
  try {
    const cache = CacheService.getScriptCache(), key = _cacheKeyDatos(local);
    const n = Number(cache.get(key + "#n") || 0);
    const claves = [key, key + "#n"];
    for (let i = 0; i < n; i++) claves.push(key + "#" + i);
    cache.removeAll(claves);
  } catch (err) { /* no crítico */ }
}

/** CacheService no guarda valores de más de 100 KB. Los locales con mucho movimiento (Unicenter, Obelisco, Recoleta...)
 *  se pasaban de ese tope, el cache fallaba en silencio y CADA sondeo (cada 30 s por dispositivo) releía las hojas
 *  enteras. Se parte el texto en trozos de 90 KB (clave#0, clave#1... y clave#n con la cantidad). */
const CACHE_TROZO = 60000; // en caracteres; el tope de CacheService es 100 KB en BYTES y los acentos pesan 2, así que se deja margen
function _cachePonerGrande(cache, key, texto, segundos) {
  const n = Math.ceil(texto.length / CACHE_TROZO) || 1;
  const todo = {};
  for (let i = 0; i < n; i++) todo[key + "#" + i] = texto.slice(i * CACHE_TROZO, (i + 1) * CACHE_TROZO);
  todo[key + "#n"] = String(n);
  cache.putAll(todo, segundos);
}
function _cacheLeerGrande(cache, key) {
  const n = Number(cache.get(key + "#n") || 0);
  if (!n) return null;
  const claves = [];
  for (let i = 0; i < n; i++) claves.push(key + "#" + i);
  const trozos = cache.getAll(claves);
  let texto = "";
  for (let i = 0; i < n; i++) {
    const t = trozos[key + "#" + i];
    if (t === undefined || t === null) return null; // se venció o falta un trozo: se rearma
    texto += t;
  }
  return texto;
}

function datos(local, empleado) {
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };

  const cache = CacheService.getScriptCache();
  const key = _cacheKeyDatos(local);
  let base;
  try {
    const cacheado = _cacheLeerGrande(cache, key);
    if (cacheado) base = JSON.parse(cacheado);
  } catch (err) { /* si el cache falla, seguimos sin él */ }

  if (!base) {
    base = _datosSinCache(local, empleado);
    try { _cachePonerGrande(cache, key, JSON.stringify(base), DATOS_CACHE_SEGUNDOS); } catch (err) { /* no crítico */ }
  }

  return { ok: true, ajustesPedido: _localSinConteo(local), ajusteCamara: _localUsaAjustes(local), ajuste: _ajusteDatos(local), traslados: _trasladosDatos(local), deposito: _esDeposito(local), trasladoCon: _trasladoCon(local), eventoSalida: _eventoHabilitado(local), verStockDe: _verStockDe(local), registros: base.registros, stock: base.stock, sabores: base.sabores, insumos: _insumosParaRol(base.insumos, empleado), excluidos: base.excluidos, pais: base.pais || PAIS_DEFECTO, fueraDePais: base.fueraDePais || [], produccion: base.produccion, produccionRubros: base.produccionRubros, produccionSabores: base.produccionSabores || [], ingresoSoloProduccion: !!base.ingresoSoloProduccion, escanerPeso: !!base.escanerPeso, escanerSalida: !!base.escanerSalida, escanerConteo: !!base.escanerConteo, sinEscaner: !!base.sinEscaner, ventaDia: !!base.ventaDia, controlEquipos: !!base.controlEquipos, kilosReales: !!base.kilosReales, kilosSoloConteo: !!base.kilosSoloConteo, chocoLocal: base.chocoLocal || null, stockValorizado: (base.pais || PAIS_DEFECTO) === PAIS_DEFECTO && _ve_valorizado(base.stockValorizado, empleado), rol: empleado.rol };
}

/** Quién ve la solapa Gestión (stock valorizado): admin, supervisor y responsable de local. */
function _puedeVerValorizado(empleado) {
  return empleado.rol === "admin" || empleado.rol === "supervisor" || empleado.rol === "encargado";
}

/** ¿Ve la solapa Gestión? Solo en locales de Argentina (la lista de precios es argentina). Admin y supervisor siempre (el local tenga o no stock_valorizado=SI);
 *  el responsable de local, solo si su local tiene Locales.stock_valorizado=SI. */
function _ve_valorizado(flagLocal, empleado) {
  if (empleado.rol === "admin" || empleado.rol === "supervisor") return true;
  return empleado.rol === "encargado" && !!flagLocal;
}

/** Precio de lista de un sabor (Sabores.precio_lista), como número; 0 si no hay. */
function _precioLista(valor) {
  if (typeof valor === "number") return isFinite(valor) && valor > 0 ? valor : 0;
  const n = parseFloat(String(valor || "").replace(/\s/g, "").replace(",", "."));
  return isFinite(n) && n > 0 ? n : 0;
}

/** PRECIOS DEL STOCK VALORIZADO. Devuelve {id: precio de lista} de los sabores que se venden en el país del local.
 *  Solo para admin y supervisor (de cualquier local) y para el responsable de ESE local si tiene Locales.stock_valorizado=SI.
 *  Los precios no viajan en datos() a propósito: esos datos se comparten con todo el equipo del local.
 *  Vasquetas (tipo v) y Crumble (tipo k) son precio por kilo; el resto, por unidad (lo decide el cliente por tipo).
 *  Baldes (tipo b) quedan afuera hasta tener sus datos. */
function preciosStock(local, empleado) {
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeVerValorizado(empleado)) return { ok: false, error: "No tenés permiso para ver el stock valorizado." };
  if (!_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  const filaLocal = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
  if (!filaLocal) return { ok: false, error: "No se encontró ese local." };
  if (_paisDeLocal(filaLocal) !== PAIS_DEFECTO) return { ok: false, error: "El stock valorizado es solo para locales de Argentina (la lista de precios es argentina)." };
  if (!_ve_valorizado(_esVerdadero(filaLocal.stock_valorizado) === true, empleado)) return { ok: false, error: "Este local no tiene activado el stock valorizado." };
  const pais = _paisDeLocal(filaLocal);
  // Los precios cambian muy de vez en cuando: se guardan 5 minutos en el cache del script para no releer la hoja Sabores
  // en cada apertura de Gestión (los permisos de arriba se validan siempre, antes del cache).
  const cache = CacheService.getScriptCache(), key = "precios_" + pais;
  try { const c = cache.get(key); if (c) return { ok: true, precios: JSON.parse(c) }; } catch (err) { /* sigue sin cache */ }
  const precios = {};
  _leerCrudo("Sabores").forEach((s) => {
    if (_esVerdadero(s.activo) === false || s.tipo === "b" || !_saborEnPais(s, pais)) return;
    const p = _precioLista(s.precio_lista);
    if (p > 0) precios[String(s.id)] = p;
  });
  try { cache.put(key, JSON.stringify(precios), 300); } catch (err) { /* no crítico */ }
  return { ok: true, precios: precios };
}

/** RELEVAR (solo Operaciones: admin y supervisor): stock vigente de TODOS los
 *  locales de una vez, para armar la tabla "Relevar productos". No calcula nada
 *  distinto de lo que ve cada local: es la misma cuenta que stockMap() del
 *  cliente (último conteo + ingresos − salidas posteriores, sin anulados, con
 *  la misma ventana de DIAS_HISTORIAL que usa datos()). Devuelve el catálogo
 *  activo y, por local, {nombre, grupo, region, stock:{idSabor:unidades},
 *  conteoTs, sinDatos}. En "stock" faltan los sabores que ese local marcó que
 *  no tiene (Locales.sabores_excluidos): el cliente los muestra como "—". */
function relevar(empleado) {
  if (empleado.rol !== "admin" && empleado.rol !== "supervisor") {
    return { ok: false, error: "Solo Operaciones puede relevar productos." };
  }
  const limite = Date.now() - DIAS_HISTORIAL * 864e5;
  const saboresFilas = _leerCrudo("Sabores").filter((s) => _esVerdadero(s.activo) !== false);
  const sabores = saboresFilas
    .map((s) => ({ id: String(s.id), nombre: s.nombre, tipo: s.tipo, familia: s.familia || "vasquetas", categoria: s.categoria || "Cremas", orden: Number(s.orden) || 0, peso: Number(s.peso) || 0 }))
    .sort((a, b) => a.orden - b.orden);

  const stockPorLocal = {};
  _leerCrudo("Stock").forEach((f) => { stockPorLocal[String(f.local || "").trim()] = _stockPublico(f); });

  let invFilas = []; try { invFilas = _leerCrudo("Inventarios"); } catch (err) { invFilas = []; }
  const idsChocoRel = _idsChoco(saboresFilas);
  const regsPorLocal = {};
  _leerCrudo("Registros").forEach((r) => {
    if (r.anulado_ts || Number(r.ts) < limite) return;
    if (r.tipo !== "ingreso" && r.tipo !== "salida") return;
    const k = String(r.local || "").trim();
    (regsPorLocal[k] = regsPorLocal[k] || []).push(r);
  });

  const locales = [];
  _leerCrudo("Locales").forEach((l) => {
    const nombre = String(l.nombre || "").trim();
    if (!nombre || _esVerdadero(l.activo) === false || _esVerdadero(l.operaciones) === true) return;
    const st = stockPorLocal[nombre] || null;
    const bts = st ? st.ts : 0;
    const stock = {};
    sabores.forEach((sb) => { stock[sb.id] = Number(st && st.base ? st.base[sb.id] : 0) || 0; });
    const regs = regsPorLocal[nombre] || [];
    regs.forEach((r) => {
      if (Number(r.ts) <= bts) return;
      const signo = (r.tipo === "ingreso" || r.tipo === "cambio") ? 1 : -1;
      let items = {};
      try { items = JSON.parse(r.items || "{}"); } catch (e) { items = {}; }
      Object.keys(items).forEach((id) => {
        if (stock[id] === undefined) return;
        stock[id] += signo * (Number(items[id]) || 0);
      });
    });
    // (1.132.0) Chocolatería: cámara + local (lo contado en el Local en el último inventario vigente).
    const clRel = _chocoLocalVigente(_chocoLocalDeFilas(invFilas, nombre, idsChocoRel), bts);
    if (clRel) Object.keys(clRel.items).forEach((id) => { if (stock[id] !== undefined) stock[id] += Number(clRel.items[id]) || 0; });
    _excluidosDelLocal(l, saboresFilas).forEach((id) => { delete stock[id]; });
    const paisLocal = _paisDeLocal(l);
    saboresFilas.forEach((sb) => { if (!_saborEnPais(sb, paisLocal)) delete stock[String(sb.id)]; });
    locales.push({
      nombre: nombre, grupo: String(l.grupo || "").trim(), region: String(l.region || "").trim(), pais: paisLocal,
      stock: stock, conteoTs: st ? st.ts : 0, sinDatos: !st && regs.length === 0,
    });
  });
  locales.sort((a, b) => a.nombre.localeCompare(b.nombre));
  return { ok: true, sabores: sabores, locales: locales, generado: Date.now() };
}

function _registroPublico(r) {
  let items = {};
  try { items = JSON.parse(r.items || "{}"); } catch (e) { items = {}; }
  let kilos = {};
  try { kilos = JSON.parse(r.kilos || "{}"); } catch (e) { kilos = {}; }
  let vencimientos = {};
  try { vencimientos = JSON.parse(r.vencimientos || "{}"); } catch (e) { vencimientos = {}; }
  let pesos = {};
  try { pesos = JSON.parse(r.pesos || "{}"); } catch (e) { pesos = {}; }
  let rotulos = {};
  try { rotulos = JSON.parse(r.rotulos || "{}"); } catch (e) { rotulos = {}; }
  let kgProm = {};
  try { kgProm = JSON.parse(r.kg_prom || "{}"); } catch (e) { kgProm = {}; }
  return {
    id: String(r.id), tipo: r.tipo, local: r.local, empleadoId: String(r.empleadoId || ""), empleado: r.empleado, items: items,
    total: Number(r.total) || 0, remito: r.remito || "", ts: Number(r.ts),
    anulado: !!r.anulado_ts, anulado_por: r.anulado_por || "", motivo: r.motivo || "",
    foto_remito: r.foto_remito || "", subtipo: r.subtipo || "", kilos: kilos, vencimientos: vencimientos, pesos: pesos, rotulos: rotulos, kg_prom: kgProm, cargado_por: r.cargado_por || "",
  };
}

function _stockPublico(s) {
  let base = {};
  try { base = JSON.parse(s.base || "{}"); } catch (e) { base = {}; }
  return { local: s.local, base: base, ts: Number(s.ts), empleado: s.empleado || "" };
}

/* ============================================================
   REGISTRAR movimiento (salida/ingreso) y CONTEO físico
============================================================ */

function _totalItems(items) {
  let t = 0;
  Object.keys(items || {}).forEach((id) => { t += Number(items[id]) || 0; });
  return t;
}

/** Vencimientos de Registros.vencimientos (por sabor):
 *  - string "YYYY-MM-DD" = un lote. En una salida o desperdicio es el lote
 *    del que se sacó (lo elige la persona; si no lo elige, sale el que vence antes).
 *  - array [{f, c}] = varios lotes del mismo producto que suman la cantidad
 *    cargada (ej. un ingreso con una caja de 25/10 y otra de 12/11, o un conteo
 *    con lotes distintos). f vacío = sin fecha.
 *  Devuelve {ok, vencimientos} o {ok:false, error}. */
/** El año de un vencimiento tiene que ser razonable: el campo de fecha del navegador deja «0002» o «0026» cuando se
 *  tipea el año a medias, y eso se guardaba como un vencimiento del año 2. */
function _anioVencOk(f) {
  const y = Number(String(f || "").slice(0, 4));
  return y >= 2020 && y <= new Date().getFullYear() + 10;
}
function _normalizarVencimientos(vencimientos, items, tipo) {
  const esFecha = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  const venc = vencimientos || {};
  const out = {};
  for (const id of Object.keys(venc)) {
    const cantidad = Math.floor(Number(items[id]) || 0);
    if (cantidad <= 0) continue;
    const v = venc[id];
    if (typeof v === "string") {
      if (tipo !== "salida" && esFecha(v) && !_anioVencOk(v)) return { ok: false, error: "Hay un vencimiento con un año que no es válido (" + v.slice(0, 4) + "). Revisá la fecha." };
      if (esFecha(v) || v === "sin-fecha") out[id] = v;
      continue;
    } // "sin-fecha": la salida se sacó del lote sin etiquetar
    if (!Array.isArray(v) || tipo === "salida") continue;
    const lotes = v.map((l) => ({ f: String((l && l.f) || ""), c: Math.floor(Number(l && l.c) || 0) })).filter((l) => l.c > 0);
    if (lotes.some((l) => l.f && !esFecha(l.f))) return { ok: false, error: "Hay un vencimiento con fecha inválida." };
    const malAnio = lotes.filter((l) => l.f && !_anioVencOk(l.f))[0];
    if (malAnio) return { ok: false, error: "Hay un vencimiento con un año que no es válido (" + malAnio.f.slice(0, 4) + "). Revisá la fecha." };
    if (lotes.reduce((a, l) => a + l.c, 0) !== cantidad) return { ok: false, error: "Los lotes de un producto no suman la cantidad cargada." };
    if (lotes.length) out[id] = lotes;
  }
  return { ok: true, vencimientos: out };
}
/** true si a un producto que pide vencimiento le falta la fecha (sin fecha, o algún lote sin fecha). */
function _vencFaltante(v) {
  if (!v) return true;
  if (typeof v === "string") return !/^\d{4}-\d{2}-\d{2}$/.test(v);
  return v.some((l) => !l.f);
}

/** Rubro (grupo de producto) de un sabor del catálogo: mismo criterio que el
 *  cliente (grupoProductoDe): Baldes por tipo "b", el resto por familia. */
function _grupoProducto(sab) {
  if (String(sab.tipo || "") === "b") return "baldes";
  if (String(sab.tipo || "") === "g") return "geladot"; // Geladot: se mueve en GRAMOS (la unidad del stock es el gramo; 1 caja = 2500 g)
  const f = String(sab.familia || "vasquetas");
  if (f === "icepops" || f === "chocolateria" || f === "glutenfree" || f === "insumos") return f;
  return "vasquetas";
}
/** Lista de ids separados por coma ("12,13") -> ["12","13"]. */
function _idsLista(valor) {
  return String(valor === undefined || valor === null ? "" : valor).split(",").map((x) => x.trim()).filter(Boolean);
}

/** Lista de rubros de Locales.produccion_rubros ("vasquetas,baldes"); [] = todos. */
function _rubrosProduccion(valor) {
  const validos = ["vasquetas", "baldes", "icepops", "chocolateria", "glutenfree"];
  return String(valor || "").split(",").map((x) => x.trim().toLowerCase()).filter((x) => validos.indexOf(x) !== -1);
}

/** Código de fábrica del rótulo (4 dígitos, ej. "1397"): la planilla puede
 *  guardarlo como número y perder el cero inicial ("0024" -> 24), así que se
 *  rellena a 4. Vacío si no hay. */
function _codigoFabrica(valor) {
  const t = String(valor === undefined || valor === null ? "" : valor).replace(/[^0-9]/g, "");
  return t ? ("0000" + t).slice(-4) : "";
}

/** PLU de la balanza de producción (ej. "11"): solo dígitos y sin ceros a la izquierda. Vacío si no hay. */
function _plu(valor) {
  const t = String(valor === undefined || valor === null ? "" : valor).replace(/[^0-9]/g, "").replace(/^0+/, "");
  return t;
}

/** Pesos por vasqueta de una salida: { idSabor: [kg, kg, ...] }. Cada peso entre
 *  0 y 30 kg (se redondea a 2 decimales) y no puede haber más pesos que unidades
 *  del sabor en la salida. */
function _normalizarPesos(pesos, items) {
  const out = {};
  if (!pesos || typeof pesos !== "object") return { ok: true, pesos: out };
  const ids = Object.keys(pesos);
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const lista = Array.isArray(pesos[id]) ? pesos[id] : [];
    const limpios = [];
    for (let j = 0; j < lista.length; j++) {
      const k = Math.round(Number(lista[j]) * 100) / 100;
      if (!(k > 0 && k <= 30)) return { ok: false, error: "Peso de vasqueta inválido." };
      limpios.push(k);
    }
    if (!limpios.length) continue;
    if (limpios.length > (Number((items || {})[id]) || 0)) return { ok: false, error: "Hay más pesos que vasquetas en la salida." };
    out[id] = limpios;
  }
  return { ok: true, pesos: out };
}

/** Pesos de un conteo escaneado: { idSabor: [kg, "c:kg", ...] }. Un número es una vasqueta suelta; "c:KG" es una caja cerrada
 *  (2 vasquetas con un solo peso). Cada peso entre 0 y 60 kg (las cajas pesan el doble que una vasqueta) y no puede haber
 *  más vasquetas pesadas que las contadas. Sirve solo para mostrar el detalle en Movimientos; no cambia ningún cálculo. */
/** (1.116.0) Rótulos escaneados en un conteo: {idSabor: ["20 dígitos (vasqueta)" o "28 dígitos (caja)" o ""]} alineado con los pesos. Solo es referencia (lote, turno, operario). */
function _normalizarRotulosConteo(rotulos, pesosOk) {
  const out = {};
  if (!rotulos || typeof rotulos !== "object") return out;
  Object.keys(pesosOk || {}).forEach((id) => {
    const lista = Array.isArray(rotulos[id]) ? rotulos[id] : [];
    const limpia = [];
    for (let i = 0; i < pesosOk[id].length; i++) { const c = String(lista[i] || "").replace(/\D/g, ""); limpia.push(/^(\d{20}|\d{28})$/.test(c) ? c : ""); }
    if (limpia.some((c) => c)) out[id] = limpia;
  });
  return out;
}
function _normalizarPesosConteo(pesos, contados) {
  const out = {};
  if (!pesos || typeof pesos !== "object") return out;
  Object.keys(pesos).forEach((id) => {
    const lista = Array.isArray(pesos[id]) ? pesos[id] : [];
    const limpios = []; let vasq = 0;
    for (let j = 0; j < lista.length; j++) {
      const raw = lista[j], esCaja = typeof raw === "string" && raw.indexOf("c:") === 0;
      const k = Math.round(Number(esCaja ? raw.slice(2) : raw) * 100) / 100;
      if (!(k > 0 && k <= 60)) return;
      limpios.push(esCaja ? "c:" + k : k); vasq += esCaja ? 2 : 1;
    }
    if (!limpios.length || vasq > (Number((contados || {})[id]) || 0)) return;
    out[id] = limpios;
  });
  return out;
}

/** (1.115.0) Rótulos escaneados de cada vasqueta de una salida: {idSabor: ["20 dígitos" o "" si se pesó a mano]} alineado con los pesos. Solo es referencia (lote, turno y operario salen del código); no mueve stock. */
function _normalizarRotulos(rotulos, pesos2) {
  const out = {};
  if (!rotulos || typeof rotulos !== "object") return out;
  Object.keys(pesos2 || {}).forEach((id) => {
    const lista = Array.isArray(rotulos[id]) ? rotulos[id] : [];
    const n = (pesos2[id] || []).length;
    const limpia = [];
    for (let i = 0; i < n; i++) { const c = String(lista[i] || "").replace(/\D/g, ""); limpia.push(/^(\d{20}|\d{28})$/.test(c) ? c : ""); }
    if (limpia.some((c) => c)) out[id] = limpia;
  });
  return out;
}

function registrar(clienteId, tipo, local, items, remito, empleado, fotoRemito, subtipo, motivo, kilos, vencimientos, pesos, fecha, paraEmpleadoId, modoLibre, rotulos) {
  // MODO LIBRE (sin señal): un responsable manda lo que se cargó sin PIN por persona. Cada movimiento queda a nombre de quien
  // lo cargó (paraEmpleadoId, de este local), con «cargado_por» del responsable y la hora real en que se cargó.
  let tsLibre = 0;
  if (modoLibre) {
    if (["admin", "supervisor", "encargado", "turno"].indexOf(empleado.rol) === -1) return { ok: false, error: "Los movimientos de modo libre los envía un responsable." };
    if (!paraEmpleadoId) return { ok: false, error: "Falta quién cargó el movimiento." };
    const objL = _empleadoPorId(paraEmpleadoId);
    if (!objL || objL.activo === "NO" || String(objL.local || "").trim() !== String(local || "").trim()) return { ok: false, error: "Quien cargó el movimiento no es de este local." };
    const tl = Number(modoLibre.ts);
    if (isFinite(tl) && tl > 0 && tl <= Date.now() + 60000 && tl >= Date.now() - 72 * 36e5) tsLibre = tl;
    if (!_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
    const quienEnvia = empleado;
    empleado = { id: objL.id, nombre: objL.nombre, rol: objL.rol, local: objL.local, _cargadoPor: quienEnvia.nombre + " · modo libre", _quien: quienEnvia, _libre: true };
  }
  // Devolver por un compañero (solo responsables): la devolución queda a nombre de quien sacó y lleva «cargado_por».
  let cargadoPor = modoLibre ? empleado._cargadoPor : "";
  if (!modoLibre && paraEmpleadoId && String(paraEmpleadoId) !== String(empleado.id)) {
    if (tipo !== "ingreso" || subtipo !== "devolucion") return { ok: false, error: "Solo una devolución se puede cargar por otra persona." };
    if (["admin", "supervisor", "encargado", "turno"].indexOf(empleado.rol) === -1) return { ok: false, error: "Solo un responsable puede devolver por un compañero." };
    if (!String(motivo || "").trim()) return { ok: false, error: "Escribí el motivo de la devolución por tu compañero." };
    const obj = _empleadoPorId(paraEmpleadoId);
    if (!obj || obj.activo === "NO" || String(obj.local || "").trim() !== String(local || "").trim()) return { ok: false, error: "Ese compañero no es de este local." };
    cargadoPor = empleado.nombre;
    empleado = { id: obj.id, nombre: obj.nombre, rol: obj.rol, local: obj.local, _cargadoPor: cargadoPor, _quien: empleado };
  }
  if (tipo !== "salida" && tipo !== "ingreso") return { ok: false, error: "Tipo de movimiento inválido." };
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeVerLocal(empleado._quien || empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  if (!items || !Object.keys(items).length) return { ok: false, error: "No hay sabores cargados." };
  // Una planta (depósito) no tiene consumo: lo único que sale es un traslado a un local (trasladoEnviar).
  if (tipo === "salida" && _esDeposito(local) && !_TRASLADO_INTERNO) return { ok: false, error: "La planta no tiene consumo: lo que sale se envía a un local desde «Enviar a un local»." };
  // Las cantidades son unidades enteras y nunca negativas (un valor raro rompería el stock).
  const cantidadRara = Object.keys(items).filter((id) => { const v = Number(items[id]); return !isFinite(v) || v < 0 || Math.floor(v) !== v; });
  if (cantidadRara.length) return { ok: false, error: "Las cantidades tienen que ser números enteros, sin negativos." };
  // Chocolatería (familia "chocolateria"): en un ingreso normal (no devolución
  // ni producción) cada producto trae su vencimiento. Se valida acá, no solo en
  // el cliente.
  const catalogoVenc = _leerCrudo("Sabores");
  const nombreVenc = {}, familiaVenc = {}, categoriaVenc = {};
  catalogoVenc.forEach((sab) => { nombreVenc[String(sab.id)] = sab.nombre; familiaVenc[String(sab.id)] = sab.familia || "vasquetas"; categoriaVenc[String(sab.id)] = sab.categoria || ""; });
  const errPais = _errorPaisItems(local, items, catalogoVenc);
  if (errPais) return { ok: false, error: errPais };
  const errRubro = _errorRubroItems(local, items, catalogoVenc);
  if (errRubro) return { ok: false, error: errRubro };
  const norm = _normalizarVencimientos(vencimientos, items, tipo);
  if (!norm.ok) return norm;
  const vencimientos2 = norm.vencimientos;
  // Pesos por vasqueta (escaneo del rótulo de fábrica o kilos a mano): en una Salida o un
  // Desperdicio (merma) de un local con Locales.escaner_peso=SI (piloto).
  const normPesos = _normalizarPesos(pesos, items);
  if (!normPesos.ok) return normPesos;
  const pesos2 = normPesos.pesos;
  // (1.130.0) Un balde no pesa más de 15 kg: el peso individual de un balde por encima de eso es un error de tipeo.
  { const malBalde = Object.keys(pesos2).filter((id) => { const sb = catalogoVenc.filter((x) => String(x.id) === String(id))[0]; return sb && String(sb.tipo || "") === "b" && pesos2[id].some((k) => k > CONTEO_KG_BALDE_MAX); });
    if (malBalde.length) return { ok: false, error: "Un balde no puede pesar más de " + CONTEO_KG_BALDE_MAX + " kg: revisá " + malBalde.map((id) => nombreVenc[String(id)] || ("Sabor " + id)).join(", ") + "." }; }
  const rotulos2 = (tipo === "salida" || (tipo === "ingreso" && subtipo === "transferencia")) ? _normalizarRotulos(rotulos, pesos2) : {};
  if (Object.keys(pesos2).length) {
    const filaLocalPeso = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
    if (!filaLocalPeso || (_esVerdadero(filaLocalPeso.escaner_peso) !== true && _esVerdadero(filaLocalPeso.kilos_reales) !== true && _esVerdadero(filaLocalPeso.escaner_salida) !== true)) return { ok: false, error: "Este local no tiene el escáner activado." };
    const esDevolConPeso = tipo === "ingreso" && subtipo === "devolucion";
    const esTransfConPeso = subtipo === "transferencia"; // enviada (salida) o recibida (ingreso con lector)
    if (!esDevolConPeso && !esTransfConPeso && (tipo !== "salida" || (subtipo && subtipo !== "desperdicio"))) return { ok: false, error: "El peso por vasqueta solo se carga en una salida, un desperdicio, una devolución o una transferencia." };
  }
  // Kilos reales (Locales.kilos_reales=SI): vasquetas (tipo "v" de la familia vasquetas) y, desde 1.130.0, también baldes (tipo "b"); no granella/crumble.
  // Cada vasqueta que sale se pesa y todo ingreso (remito, devolución, producción) trae los kilos totales del sabor.
  const filaLocalKilos = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
  // (Las salidas de chocolatería —venta, gift card, sin cargo, baja— no llevan kilos. La transferencia, enviada o recibida, sí: se pesa lo que sale y se cargan los kilos de lo que entra.)
  if (filaLocalKilos && _esVerdadero(filaLocalKilos.kilos_reales) === true && ["venta", "giftcard", "sincargo", "baja"].indexOf(subtipo) === -1) {
    const catalogoKR = _tagKR(catalogoVenc, true);
    const vasquetasK = Object.keys(items).filter((id) => {
      const sab = catalogoKR.filter((x) => String(x.id) === String(id))[0];
      return sab && _esKgSab(sab) && (Number(items[id]) || 0) > 0;
    });
    if (tipo === "salida") {
      const sinPeso = vasquetasK.filter((id) => ((pesos2[id] || []).length) !== (Number(items[id]) || 0));
      if (sinPeso.length) return { ok: false, error: "Falta pesar cada vasqueta o balde de: " + sinPeso.map((id) => nombreVenc[String(id)] || ("Sabor " + id)).join(", ") + "." };
    } else {
      const sinKilos = vasquetasK.filter((id) => !(Number((kilos || {})[id]) > 0));
      if (sinKilos.length) return { ok: false, error: "Faltan los kilos totales de: " + sinKilos.map((id) => nombreVenc[String(id)] || ("Sabor " + id)).join(", ") + "." };
    }
  }
  if (subtipo === "devolucion" && tipo !== "ingreso") return { ok: false, error: "Subtipo de movimiento inválido." };
  if (subtipo === "desperdicio" && tipo !== "salida") return { ok: false, error: "Subtipo de movimiento inválido." };
  // Reposición de Geladot: una salida en GRAMOS (lo que se consumió de la caja), solo de sabores Geladot.
  if (subtipo === "reposicion") {
    if (tipo !== "salida") return { ok: false, error: "Subtipo de movimiento inválido." };
    const noGel = Object.keys(items).filter((id) => { const sb = catalogoVenc.filter((x) => String(x.id) === String(id))[0]; return !sb || String(sb.tipo || "") !== "g"; });
    if (noGel.length) return { ok: false, error: "La reposición es solo para Geladot." };
  }
  if (subtipo === "produccion" && tipo !== "ingreso") return { ok: false, error: "Subtipo de movimiento inválido." };
  // Local que solo fabrica (Locales.ingreso_solo_produccion=SI + produccion=SI, ej. Marruecos): el helado
  // entra únicamente por Producción. Un ingreso común (sin subtipo) de helado se rechaza aunque el cliente
  // sea una versión vieja. Devolución, transferencia y producción tienen su subtipo y pasan.
  if (tipo === "ingreso" && !subtipo) {
    const filaLocalSoloProd = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
    if (filaLocalSoloProd && _esVerdadero(filaLocalSoloProd.produccion) === true && _esVerdadero(filaLocalSoloProd.ingreso_solo_produccion) === true) {
      const helado = catalogoVenc.filter((sab) => Object.prototype.hasOwnProperty.call(items, String(sab.id)) && ["vasquetas", "baldes", "icepops", "glutenfree"].indexOf(_grupoProducto(sab)) !== -1);
      if (helado.length) return { ok: false, error: "En este local el helado se carga por Ingreso de producción, no como ingreso común." };
    }
  }
  // En un local con «Venta del día» la chocolatería no se saca con una salida común: se
  // descuenta al cierre con la venta del día (Desperdicio sí puede sacarla).
  if (tipo === "salida" && !subtipo) {
    const filaLocalSalida = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
    if (filaLocalSalida && _esVerdadero(filaLocalSalida.venta_dia) === true) {
      const choco = Object.keys(items).filter((id) => familiaVenc[String(id)] === "chocolateria");
      if (choco.length) return { ok: false, error: "La chocolatería de este local se descuenta con la «Venta del día», no con una salida común." };
    }
  }
  // Salidas de chocolatería de un local con Locales.venta_dia=SI: todas pasan por el
  // sistema, cada una con su tipo. «venta» = lo que dice la caja al cerrar; «giftcard»,
  // «sincargo» (regalo, evento, muestra: lleva motivo), «baja» (por vencimiento) y
  // «transferencia» (a otro local: lleva el destino en el motivo).
  const SUBTIPOS_CHOCO = ["venta", "giftcard", "sincargo", "baja", "transferencia"];
  // «transferencia» también existe como ingreso: es la mercadería que recibe (o le prestan) a este local.
  const esTransfIngreso = subtipo === "transferencia" && tipo === "ingreso";
  const esSalidaChoco = SUBTIPOS_CHOCO.indexOf(subtipo) !== -1 && !esTransfIngreso;
  // La transferencia ENVIADA (salida) vale para cualquier rubro: helado, Icepops, chocolatería…; el resto de las salidas por
  // subtipo (venta, gift card, sin cargo, baja) son solo de chocolatería.
  const esTransfSalida = subtipo === "transferencia" && tipo === "salida";
  if (esSalidaChoco && tipo !== "salida") return { ok: false, error: "Subtipo de movimiento inválido." };
  if (esTransfIngreso) {
    if (empleado.rol === "colaborador") return { ok: false, error: "Esta carga la hace un responsable." };
    if (!String(motivo || "").trim()) return { ok: false, error: "Falta el local de origen de la transferencia." };
  }
  if (subtipo && ["devolucion", "desperdicio", "produccion", "reposicion", "evento"].concat(SUBTIPOS_CHOCO).indexOf(subtipo) === -1) return { ok: false, error: "Subtipo de movimiento inválido." };
  // Solo en un local con Locales.venta_dia=SI, solo productos de chocolatería y no
  // los carga el colaborador (el que mira la caja es el responsable). La fecha solo
  // vale para la venta y la gift card (para el día que se olvidaron de cargarlas): hasta 7 días atrás.
  let tsVenta = 0;
  if (fecha && subtipo !== "venta" && subtipo !== "giftcard" && subtipo !== "evento") return { ok: false, error: "La fecha solo se usa en la venta del día, en la gift card y en un evento." };
  // (1.144.0) «Evento / Food truck»: salida de cualquier rubro que lo carga un responsable, con el nombre del evento (va en el motivo).
  // No cuenta como consumo del local. Solo locales habilitados (no franquicias ni Marruecos por ahora).
  if (subtipo === "evento") {
    if (tipo !== "salida") return { ok: false, error: "Subtipo de movimiento inválido." };
    if (empleado.rol === "colaborador") return { ok: false, error: "Esta salida la carga un responsable." };
    if (!_eventoHabilitado(local)) return { ok: false, error: "Este local no tiene la salida para eventos." };
    if (!String(motivo || "").trim()) return { ok: false, error: "Falta el nombre del evento." };
    if (fecha) {
      const tzE = "America/Argentina/Buenos_Aires";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha))) return { ok: false, error: "Fecha inválida." };
      const hoyE = Utilities.formatDate(new Date(), tzE, "yyyy-MM-dd");
      const haceE = Utilities.formatDate(new Date(Date.now() - 7 * 24 * 3600 * 1000), tzE, "yyyy-MM-dd");
      if (String(fecha) > hoyE) return { ok: false, error: "La fecha no puede ser futura." };
      if (String(fecha) < haceE) return { ok: false, error: "La fecha no puede ser de hace más de 7 días." };
      tsVenta = Math.min(Date.now(), Utilities.parseDate(fecha + " 23:30", tzE, "yyyy-MM-dd HH:mm").getTime());
    }
  }
  if (esSalidaChoco) {
    const filaLocalVenta = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
    // La transferencia enviada no depende de la venta del día; las demás salidas de chocolatería sí.
    if (!esTransfSalida && (!filaLocalVenta || _esVerdadero(filaLocalVenta.venta_dia) !== true)) return { ok: false, error: "Este local no tiene la salida de chocolatería activada." };
    if (empleado.rol === "colaborador") return { ok: false, error: "Esta salida la carga un responsable." };
    const noChoco = Object.keys(items).filter((id) => familiaVenc[String(id)] !== "chocolateria");
    if (noChoco.length && !esTransfSalida) return { ok: false, error: "Esta salida es solo de chocolatería." };
    if ((subtipo === "sincargo" || subtipo === "transferencia") && !String(motivo || "").trim()) return { ok: false, error: subtipo === "transferencia" ? "Falta el local de destino de la transferencia." : "Falta el motivo de la salida sin cargo." };
    if (fecha) {
      const tz = "America/Argentina/Buenos_Aires";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha))) return { ok: false, error: "Fecha inválida." };
      const hoyBA = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
      const haceUnaSemana = Utilities.formatDate(new Date(Date.now() - 7 * 24 * 3600 * 1000), tz, "yyyy-MM-dd");
      if (String(fecha) > hoyBA) return { ok: false, error: "La fecha no puede ser futura." };
      if (String(fecha) < haceUnaSemana) return { ok: false, error: "La fecha no puede ser de hace más de 7 días." };
      tsVenta = Math.min(Date.now(), Utilities.parseDate(fecha + " 23:30", tz, "yyyy-MM-dd HH:mm").getTime());
    }
  }
  if (subtipo === "produccion") {
    const filaLocalProd = _leerCrudo("Locales").filter((l) => String(l.nombre) === String(local))[0];
    if (!filaLocalProd || _esVerdadero(filaLocalProd.produccion) !== true) {
      return { ok: false, error: "Este local no tiene Producción activada." };
    }
    // Solo los rubros que este local fabrica (si no se cargó ninguno, vale todo).
    const rubrosOk = _rubrosProduccion(filaLocalProd.produccion_rubros);
    if (rubrosOk.length) {
      const porId = {};
      catalogoVenc.forEach((sab) => { porId[String(sab.id)] = sab; });
      const fuera = Object.keys(items).filter((id) => porId[String(id)] && rubrosOk.indexOf(_grupoProducto(porId[String(id)])) === -1);
      if (fuera.length) {
        return { ok: false, error: "Este local no produce: " + fuera.map((id) => porId[String(id)].nombre).join(", ") + "." };
      }
    }
    // Geladot viene hecho de fábrica: nunca es parte de Producción.
    const porIdG = {};
    catalogoVenc.forEach((sab) => { porIdG[String(sab.id)] = sab; });
    const geladot = Object.keys(items).filter((id) => porIdG[String(id)] && String(porIdG[String(id)].categoria || "").trim() === "Geladot");
    if (geladot.length) {
      return { ok: false, error: "Geladot no se produce en el local: " + geladot.map((id) => porIdG[String(id)].nombre).join(", ") + "." };
    }
    // Los kilos fabricados son obligatorios en todo lo que no son Icepops (que se cuentan por unidad): sin kilos no se puede medir lo producido.
    const sinKilos = Object.keys(items).filter((id) => porIdG[String(id)] && _grupoProducto(porIdG[String(id)]) !== "icepops" && !(Number((kilos || {})[id]) > 0));
    if (sinKilos.length) {
      return { ok: false, error: "Falta cargar los kilos fabricados de: " + sinKilos.map((id) => porIdG[String(id)].nombre).join(", ") + "." };
    }
    // Y, si el local eligió qué sabores fabrica (Locales.produccion_sabores), solo esos.
    const saboresOk = _idsLista(filaLocalProd.produccion_sabores);
    if (saboresOk.length) {
      const noProduce = Object.keys(items).filter((id) => saboresOk.indexOf(String(id)) === -1);
      if (noProduce.length) {
        const porId2 = {};
        catalogoVenc.forEach((sab) => { porId2[String(sab.id)] = sab; });
        return { ok: false, error: "Este local no produce: " + noProduce.map((id) => (porId2[String(id)] ? porId2[String(id)].nombre : id)).join(", ") + "." };
      }
    }
  }

  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    if (clienteId) {
      const existente = _leerUltimasFilas("Registros", 500).filter((r) => r.clienteId && String(r.clienteId) === String(clienteId))[0];
      if (existente) return { ok: true, id: existente.id, repetido: true }; // idempotencia (cola offline)
    }
    const items2 = {};
    Object.keys(items).forEach((id) => { const q = Number(items[id]) || 0; if (q > 0) items2[id] = q; });

    // No dejar que una Salida (o Desperdicio, que es tipo "salida" con
    // subtipo propio) deje un sabor en negativo — un producto que no
    // existe no se puede sacar de la cámara. Se valida ACÁ (adentro del
    // lock, con datos frescos — nunca con lo que mandó el cliente) para
    // cubrir el caso en que dos dispositivos descuenten el mismo sabor
    // casi al mismo tiempo, o que la cola offline sincronice contra un
    // stock que ya cambió. El cliente también lo valida antes (no deja
    // ni cargar el carrito), esto es la red de seguridad real.
    if (tipo === "salida") {
      const infoLocal = _datosSinCache(local);
      const stockActual = _stockDeInfo(infoLocal); // (1.132.0) chocolatería: cámara + local
      const nombreDe = {};
      infoLocal.sabores.forEach((s) => { nombreDe[s.id] = s.nombre; });
      const faltantes = [];
      Object.keys(items2).forEach((id) => {
        if (items2[id] > (Number(stockActual[id]) || 0)) faltantes.push(nombreDe[id] || ("Sabor " + id));
      });
      if (faltantes.length) {
        return { ok: false, error: "No hay stock suficiente de: " + faltantes.join(", ") + ". Actualizá la pantalla e intentá de nuevo." };
      }
    }

    // Una Devolución no puede superar lo que ESA persona sacó (salidas comunes, no desperdicio ni ventas) y todavía
    // no devolvió, desde el último conteo y como mucho en las últimas 48 hs. Si no, el stock quedaría de más sin
    // ninguna salida que lo justifique. El cliente ya lo valida; esta es la red de seguridad del servidor.
    if (tipo === "ingreso" && subtipo === "devolucion") {
      const infoDev = _datosSinCache(local);
      const desdeDev = Math.max(infoDev.stock ? Number(infoDev.stock.ts) || 0 : 0, Date.now() - 48 * 36e5);
      const saco = {};
      infoDev.registros.forEach((rg) => {
        if (rg.anulado || rg.ts <= desdeDev) return; // desde 1.103: lo sacado por todo el local, devuelve cualquiera del equipo
        const esSalida = rg.tipo === "salida" && (!rg.subtipo || rg.subtipo === "evento");
        const esDevol = rg.tipo === "ingreso" && rg.subtipo === "devolucion";
        if (!esSalida && !esDevol) return;
        Object.keys(rg.items || {}).forEach((id) => { saco[id] = (saco[id] || 0) + (esSalida ? 1 : -1) * (Number(rg.items[id]) || 0); });
      });
      const exceso = Object.keys(items2).filter((id) => items2[id] > Math.max(0, saco[id] || 0)).map((id) => nombreVenc[String(id)] || ("Sabor " + id));
      if (exceso.length) return { ok: false, error: "No se puede devolver más de lo que se sacó en el local y todavía no volvió: " + exceso.join(", ") + "." };
    }

    const total = _totalItems(items2);
    const kilos2 = {};
    Object.keys(kilos || {}).forEach((id) => { const k = Number(kilos[id]) || 0; if (k > 0) kilos2[id] = k; });
    if (tipo === "ingreso") { const impK = _kgVasqImposible(subtipo, items2, kilos2, _tagKR(_leerCrudo("Sabores"), _kgLocal(filaLocalKilos))); if (impK) return { ok: false, error: impK }; }
    const ts = tsVenta || tsLibre || Date.now();
    if (tsVenta) {
      // Un conteo posterior ya incluye esa venta: cargarla de nuevo descontaría dos veces.
      const stockVenta = _datosSinCache(local).stock;
      const bts2 = stockVenta ? stockVenta.ts : 0;
      if (ts <= bts2) return { ok: false, error: "Esa fecha es anterior al último conteo físico: el conteo ya incluye ese movimiento." };
    }
    // (1.138.0) «Kilos solo en conteos»: cada retiro guarda el peso promedio por sabor de ese momento (Registros.kg_prom).
    let kgProm2 = {};
    if (tipo === "salida" && _kilosSoloConteo(filaLocalKilos)) {
      try { kgProm2 = _kgPromRetiro(local, items2, ts); if (Object.keys(kgProm2).length) _columnaRegistrosSiFalta("kg_prom"); } catch (e) { kgProm2 = {}; }
    }
    const r = _escribirCrudo("Registros", {
      clienteId: clienteId || "", tipo: tipo, local: local, empleadoId: empleado.id, empleado: empleado.nombre,
      kg_prom: Object.keys(kgProm2).length ? JSON.stringify(kgProm2) : "",
      items: JSON.stringify(items2), total: total, remito: remito || "", ts: ts,
      anulado_por: "", anulado_ts: "", motivo: motivo || "", foto_remito: fotoRemito || "", subtipo: subtipo || "",
      kilos: Object.keys(kilos2).length ? JSON.stringify(kilos2) : "",
      vencimientos: Object.keys(vencimientos2).length ? JSON.stringify(vencimientos2) : "",
      pesos: Object.keys(pesos2).length ? JSON.stringify(pesos2) : "",
      rotulos: Object.keys(rotulos2).length ? JSON.stringify(rotulos2) : "",
      cargado_por: cargadoPor,
    });
    if (modoLibre) _auditar("modo_libre_movimiento", empleado._quien.id, empleado._quien.nombre, "Envió de " + local + " un/a " + tipo + (subtipo ? " (" + subtipo + ")" : "") + " cargado/a por " + empleado.nombre + " el " + new Date(ts).toISOString());
    else if (cargadoPor) _auditar("devolucion_por_companero", empleado._quien.id, empleado._quien.nombre, "Devolvió por " + empleado.nombre + " en " + local + (motivo ? " — " + motivo : ""));
    _invalidarCacheDatos(local);
    return { ok: true, id: r.id, ts: ts };
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================
   LECTOR DE REMITOS — foto del remito → IA con visión → sabores +
   cantidades detectados, matcheados contra el catálogo. El empleado
   siempre revisa y confirma antes de que esto se convierta en un
   ingreso real (eso sigue pasando por registrar(), más arriba).

   SETUP: Propiedades del script → agregar "ANTHROPIC_API_KEY" con una
   clave de console.anthropic.com (⚠️ NO es la cuenta de claude.ai —
   ver apps-script/README.md). Sin eso, esta acción devuelve un error
   claro en vez de romper el resto de la app.
============================================================ */

/** Minúsculas, sin tildes ni signos, espacios simples — para poder
 *  comparar "Tiramisù" con "Tiramisu" o "Pistacchio 100% Vegetal" con
 *  "Pistacchio" sin que un detalle de tipeo rompa el match. */
const _REGEX_MARCAS_ACENTO = new RegExp("[" + String.fromCharCode(0x0300) + "-" + String.fromCharCode(0x036f) + "]", "g");
function _normalizar(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD").replace(_REGEX_MARCAS_ACENTO, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Busca, para un nombre detectado en el remito, el sabor del catálogo
 *  que mejor matchea. Devuelve null si ninguno se parece lo suficiente
 *  (el frontend lo marca para que el empleado elija a mano).
 *
 *  Si se pasa familiaEsperada, solo busca entre los sabores de esa
 *  familia — hay nombres repetidos entre familias (ej. "Pistacchio"
 *  existe como vasqueta, como Icepop Luxury y como Cannoli, son
 *  productos distintos con cajas distintas) y sin este filtro el
 *  primer "Pistacchio" del catálogo (la vasqueta) le ganaba por orden
 *  al que realmente correspondía, dando cantidades mal calculadas.
 *
 *  Si además se pasa categoriaEsperada, acota todavía más dentro de la
 *  familia Icepops (Luxury/Bañados/Crema/Cannoli/Mini Icepops/Fruta) —
 *  sin esto, un "Cookies and Cream" de la sección Bañados podía
 *  matchear contra "Tonio (Cookies & Cream)" de Luxury solo por
 *  compartir esas dos palabras. Si el filtro combinado no deja
 *  candidatos, se afloja a solo familia, y si tampoco deja, a todo el
 *  catálogo — mejor buscar más ancho que no encontrar nada. */
function _matchearSabor(nombreDetectado, sabores, familiaEsperada, categoriaEsperada, estricto) {
  // Los sabores Sin Gluten se llaman "<nombre> (Gluten Free)" en el catálogo,
  // pero en el remito ya llegan limpios de esa marca (nosotros le pedimos a
  // la IA que saque "LIBRE DE GLUTEN" del nombre) — comparar tal cual hacía
  // que "gluten"/"free" infumdieran las palabras del catálogo y no las del
  // remito, bajando el puntaje de parecido por debajo del mínimo aunque el
  // nombre fuera el mismo. Para la familia Sin Gluten sacamos esas palabras
  // de los dos lados antes de comparar.
  const limpiar = (s) => {
    let n = _normalizar(s);
    if (familiaEsperada === "glutenfree") n = n.replace(/\b(gluten|free|libre)\b/g, " ").replace(/\s+/g, " ").trim();
    // Geladot: el renglón viene "GELADOT´S - SABOR - GELADOT´S" y el catálogo "Geladot <sabor>": se saca la marca de los dos lados.
    if (familiaEsperada === "geladot") n = n.replace(/\bsorbete 72\b/g, "chocolate dark 72").replace(/\b(geladot|s)\b/g, " ").replace(/\s+/g, " ").trim();
    return n;
  };
  const norm = limpiar(nombreDetectado);
  if (!norm) return null;
  const porFamilia = familiaEsperada
    ? sabores.filter((s) => (s.familia || "vasquetas") === familiaEsperada)
    : sabores;
  const catNorm = categoriaEsperada ? _normalizar(categoriaEsperada) : "";
  const porCategoria = catNorm ? porFamilia.filter((s) => _normalizar(s.categoria || "") === catNorm) : [];

  // Prueba las reglas de match (exacto → uno contiene al otro → comparten
  // la mayoría de las palabras) dentro de una lista de candidatos. Devuelve
  // null si ninguna encuentra nada en ESA lista puntual.
  //
  // `relajado` suma una cuarta regla, solo para cuando la lista ya viene
  // acotada por categoría (no para familia entera ni todo el catálogo): si
  // el remito ya nos dice "esto es Bañados" y dentro de Bañados hay un
  // único sabor que comparte aunque sea una palabra con lo detectado (ej.
  // "Chantilly & Crocante" vs el único "Crema Chantilly" de esa categoría),
  // alcanza — la categoría ya hizo la mayor parte de la desambiguación, no
  // hace falta que el resto del nombre matchee tanto. Si dos o más
  // comparten esa palabra, sigue siendo ambiguo y no adivina.
  const intentar = (lista, relajado) => {
    if (!lista.length) return null;
    // 1) match exacto
    let mejor = lista.find((s) => limpiar(s.nombre) === norm);
    if (mejor) return { sabor: mejor, confianza: "alta" };
    // 2) uno contiene al otro (ej. "pistacchio" vs "pistacchio 100% vegetal")
    mejor = lista.find((s) => {
      const ns = limpiar(s.nombre);
      if (ns.length <= 3) return false;
      if (ns.indexOf(norm) !== -1) return true;
      // El nombre del catálogo está dentro de lo leído: solo vale si cubre buena parte de lo leído. Si no,
      // "ALFAJOR DE PISTACCHIO LUCCIANOS" caía en la vasqueta "Pistacchio" por contenerla (cubre 1 de 3 palabras).
      if (norm.indexOf(ns) !== -1) return ns.split(" ").length / norm.split(" ").length >= 0.5;
      return false;
    });
    if (mejor) return { sabor: mejor, confianza: "media" };
    // 3) comparten la mayoría de las palabras (similitud de Jaccard: comunes
    // sobre el total de palabras distintas entre los dos, no sobre el más
    // largo de los dos — así un catálogo con una palabra de más, tipo
    // "Tonio (Cookies & Cream)", no empata con el "Cookies & Cream" real
    // nomás por compartir "cookies"/"cream"; el que tiene menos palabras
    // de sobra gana, que es el match más preciso.
    const palabrasDet = norm.split(" ").filter((w) => w.length > 2);
    if (!palabrasDet.length) return null;
    let mejorScore = 0;
    lista.forEach((s) => {
      const palabrasS = limpiar(s.nombre).split(" ").filter((w) => w.length > 2);
      if (!palabrasS.length) return;
      const comunes = palabrasDet.filter((w) => palabrasS.indexOf(w) !== -1).length;
      const union = palabrasDet.length + palabrasS.length - comunes;
      const score = comunes / union;
      if (score > mejorScore) { mejorScore = score; mejor = s; }
    });
    if (mejor && mejorScore >= 0.6) return { sabor: mejor, confianza: "media" };
    // 4) (solo con categoría ya acotada) único candidato que comparte
    // alguna palabra con lo detectado.
    if (relajado) {
      const conAlgunaPalabra = lista.filter((s) => {
        const palabrasS = limpiar(s.nombre).split(" ").filter((w) => w.length > 2);
        return palabrasDet.some((w) => palabrasS.indexOf(w) !== -1);
      });
      if (conAlgunaPalabra.length === 1) return { sabor: conAlgunaPalabra[0], confianza: "media" };
    }
    return null;
  };

  // Ensancha la búsqueda en cascada — categoría → familia → todo el
  // catálogo — probando las reglas en cada paso antes de pasar al
  // siguiente. Antes, si la categoría detectada tenía ALGÚN candidato
  // (aunque ninguno matcheara), se quedaba ahí sin probar más ancho — por
  // eso "Minion 1 Ojo" (que categorizamos como Luxury por su caja real)
  // nunca aparecía: la IA etiqueta esa sección como "Mini Icepops", que sí
  // tiene candidatos (los Mini de siempre), así que nunca se ensanchaba a
  // buscar en el resto de Icepops donde Minion sí está.
  // "estricto": el renglón viene de una sección conocida del remito, así que no se ensancha a todo el catálogo
  // (mejor dejarlo sin identificar que asignarle un sabor de otro rubro).
  return intentar(porCategoria, true) || intentar(porFamilia, false) || (estricto ? null : intentar(sabores, false));
}

/** Nombre del renglón sin el encabezado de sección: "ICE POPS BAÑADOS - OLI KING" -> "OLI KING". */
function _nombreDeRenglon(nombre) {
  const partes = String(nombre || "").split(" - ");
  // Solo se saca el primer tramo si es un encabezado de sección. Hay productos con " - " en el propio nombre
  // ("SELECCION 10 - COPA AMERICA", "SORBETE DARK 72% - LIBRE DE GLUTEN - 100% VEGETAL") y no hay que cortarlos.
  if (partes.length > 1 && _seccionDeRenglon(nombre)) return partes.slice(1).join(" - ");
  return String(nombre || "");
}

/** Sección del remito a la que pertenece un renglón, según su encabezado ("ICE POPS BAÑADOS - OLI KING").
 *  Devuelve { familia, categoria } (categoria vacía si la sección no la define) o null si no se reconoce. */
function _seccionDeRenglon(nombre) {
  const partes = String(nombre || "").split(" - ");
  if (partes.length < 2) return null;
  const n = _normalizar(partes[0]);
  if (/^sabores$/.test(n)) return { familia: "vasquetas", categoria: "" };
  if (/^sin gluten/.test(n)) return { familia: "glutenfree", categoria: "" };
  if (/^ice pops? mini/.test(n)) return { familia: "icepops", categoria: "Mini Icepops" };
  if (/^ice pops? frutales/.test(n)) return { familia: "icepops", categoria: "Fruta" };
  if (/^ice pops? sin banar/.test(n)) return { familia: "icepops", categoria: "Crema" };
  if (/^ice pops? banados/.test(n)) return { familia: "icepops", categoria: "Bañados" };
  if (/^ice pops? luxury/.test(n)) return { familia: "icepops", categoria: "Luxury" };
  if (/^cannolis?$/.test(n)) return { familia: "icepops", categoria: "Cannoli" };
  if (/^geladot( s)?$/.test(n)) return { familia: "geladot", categoria: "Geladot" };
  if (/^mi villano favorito/.test(n)) return { familia: "icepops", categoria: "" };
  if (/^(chocolates|alfajores|conitos|squares|envasado en frasco|lata carrusel|envases y packaging)$/.test(n)) return { familia: "chocolateria", categoria: "" };
  return null;
}

/** Parecido entre lo que se leyó en el remito y el nombre de un sabor del catálogo (0 a 1):
 *  palabras en común sobre palabras distintas entre los dos. */
function _puntajeNombre(detectado, sabor) {
  const unicas = (t) => _normalizar(t).split(" ").filter((w, i, arr) => w.length > 2 && arr.indexOf(w) === i); // sin repetidas ("chocolate & chocolate")
  const a = unicas(_nombreDeRenglon(detectado));
  const b = unicas(sabor.nombre);
  if (!a.length || !b.length) return 0;
  const comunes = a.filter((w) => b.indexOf(w) !== -1).length;
  return comunes / (a.length + b.length - comunes);
}

/** Red de seguridad contra el error clásico de la lectura por IA: renglones vecinos de nombre casi igual
 *  (Oli King / Oli Dolca / Oli Platino, Double Chocolate & King / & Chocolate) a los que les pone el mismo id.
 *  Compara el nombre que la IA transcribió con el sabor que eligió y con sus "hermanos" (misma familia y categoría):
 *  si el texto del renglón coincide claramente mejor con otro hermano, usa ese. Devuelve el sabor corregido o null. */
function _corregirPorNombre(nombreDetectado, sabor, sabores) {
  if (!nombreDetectado || !sabor) return null;
  const hermanos = sabores.filter((x) => x.id !== sabor.id && x.familia === sabor.familia && (x.tipo === "b") === (sabor.tipo === "b") && (x.categoria || "") === (sabor.categoria || ""));
  if (!hermanos.length) return null;
  const propio = _puntajeNombre(nombreDetectado, sabor);
  let mejor = null, mejorPuntaje = 0;
  hermanos.forEach((x) => { const p = _puntajeNombre(nombreDetectado, x); if (p > mejorPuntaje) { mejorPuntaje = p; mejor = x; } });
  if (mejor && mejorPuntaje >= 0.6 && mejorPuntaje >= propio + 0.25) return mejor;
  return null;
}

/** Carpeta Remitos/<Local>/<AAAA-MM>/ en el Drive de la cuenta dueña
 *  de la planilla — la crea si no existe. */
function _carpetaDriveRemito(local, fechaMs) {
  const raiz = DriveApp.getRootFolder();
  const nombreRaiz = "Remitos";
  const carpetasRaiz = raiz.getFoldersByName(nombreRaiz);
  const carpetaRemitos = carpetasRaiz.hasNext() ? carpetasRaiz.next() : raiz.createFolder(nombreRaiz);

  const carpetasLocal = carpetaRemitos.getFoldersByName(local);
  const carpetaLocal = carpetasLocal.hasNext() ? carpetasLocal.next() : carpetaRemitos.createFolder(local);

  const d = new Date(fechaMs);
  const mes = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  const carpetasMes = carpetaLocal.getFoldersByName(mes);
  return carpetasMes.hasNext() ? carpetasMes.next() : carpetaLocal.createFolder(mes);
}

/** Arma el catálogo en texto (agrupado por familia, y por categoría
 *  dentro de Icepops) para pegarlo en el prompt — así la IA matchea
 *  cada renglón contra el catálogo real mientras lee la foto, en vez
 *  de que nosotros tengamos que adivinar después con reglas de texto
 *  (substring, palabras en común) que nunca cubren todos los casos
 *  reales (sinónimos, errores de tipeo, nombres abreviados). */
function _catalogoParaPrompt(sabores) {
  // Baldes son tipo "b" pero su columna familia viene vacía (default
  // "vasquetas" al leerlos) — hay que separarlos ANTES de agrupar por
  // familia, si no quedan mezclados en el mismo bloque de texto que las
  // vasquetas y la IA no tiene forma de distinguir cuál id corresponde
  // a un balde (ver leerRemito()/bultosLeidosBaldes).
  const baldes = sabores.filter((s) => s.tipo === "b");
  const vasquetas = sabores.filter((s) => s.familia === "vasquetas" && s.tipo !== "b");
  const glutenfree = sabores.filter((s) => s.familia === "glutenfree");
  const icepops = sabores.filter((s) => s.familia === "icepops");
  const geladot = sabores.filter((s) => s.familia === "geladot");
  const linea = (s) => s.id + ": " + s.nombre;
  let txt = "SABORES (vasquetas):\n" + vasquetas.map(linea).join("\n");
  txt += "\n\nBALDES:\n" + baldes.map(linea).join("\n");
  txt += "\n\nSIN GLUTEN:\n" + glutenfree.map(linea).join("\n");
  txt += "\n\nICEPOPS Y CANNOLIS (agrupado por categoría — hay nombres repetidos en categorías distintas, son productos distintos, fijate en qué sección del remito está el renglón):\n";
  const categorias = {};
  icepops.forEach((s) => { const c = s.categoria || "Otros"; (categorias[c] = categorias[c] || []).push(s); });
  Object.keys(categorias).forEach((c) => { txt += "\n" + c + ":\n" + categorias[c].map(linea).join("\n"); });
  txt += "\n\nGELADOT'S (cajas de bolitas, sección \"GELADOT´S\" del remito):\n" + geladot.map(linea).join("\n");
  // Chocolatería: sin este bloque la IA no tiene ids para elegir en esas secciones.
  const porCategoriaChoco = {};
  sabores.filter((s) => s.familia === "chocolateria").forEach((s) => { const c = s.categoria || "Otros"; (porCategoriaChoco[c] = porCategoriaChoco[c] || []).push(s); });
  txt += "\n\nCHOCOLATERÍA (alfajores, conitos, tabletas, avellas, latas, squares), agrupado por categoría:\n";
  Object.keys(porCategoriaChoco).forEach((c) => { txt += "\n" + c + ":\n" + porCategoriaChoco[c].map(linea).join("\n"); });
  return txt;
}

/** Le manda la foto a Claude (API de Anthropic, con visión) junto con
 *  el catálogo completo de sabores activos, y le pide que transcriba
 *  SOLO los renglones de las secciones de cámara del remito (sabor +
 *  cantidad de bultos) y que, para cada uno, elija directamente el
 *  sabor del catálogo que corresponde (en vez de devolvernos un
 *  nombre suelto para que nosotros adivinemos el match después — la
 *  IA tiene mucho mejor criterio semántico, con la foto Y el catálogo
 *  juntos, que cualquier fórmula de parecido de texto). Devuelve el
 *  JSON ya parseado — tira error si la clave falta o la IA no
 *  contesta algo parseable, y quien llama decide qué hacer con eso. */
function _leerRemitoConIA(fotoBase64, mimeType, sabores, conKilos) {
  const clave = PropertiesService.getScriptProperties().getProperty("ANTHROPIC_API_KEY");
  if (!clave) throw new Error("Falta configurar ANTHROPIC_API_KEY en Propiedades del script (ver apps-script/README.md).");

  const prompt = "Esta es la foto de un remito de productos Lucciano's. Quiero SOLO los renglones que están bajo alguno de estos encabezados de sección: \"SABORES\", \"SIN GLUTEN\", cualquiera que empiece con \"ICE POPS\" (incluye ICE POPS FRUTALES, ICE POPS BAÑADOS, ICE POPS SIN BAÑAR, ICE POPS LUXURY, ICE POPS MINI) y \"CANNOLIS\", \"GELADOT´S\", \"CHOCOLATES\", \"ALFAJORES\", \"CONITOS\", \"SQUARES\" y \"ENVASADO EN FRASCO\" (solo los renglones de AVELLA) y los renglones \"LATA CARRUSEL\" aunque estén bajo \"ENVASES Y PACKAGING\". También incluí cualquier sección de Mini Icepops aunque tenga un nombre promocional distinto (ej. un tie-in con una película o un evento, como \"MI VILLANO FAVORITO\") — se reconoce porque aparece en el mismo lugar que ICE POPS MINI (después de ICE POPS LUXURY, antes de CANNOLIS) y tiene el mismo formato de columnas. Ignorá todo el resto: Pastelería, Envases y Packaging (salvo las LATA CARRUSEL), Utensillos, Varios, Envasado en Frasco (salvo las AVELLA), Cafés, Salsas y Variegatos, Insumos, \\\"BALDES Y VASQUETAS\\\" (esa sección son envases vacíos, no sabores), Bienes de Uso, y cualquier otra sección que no sea claramente una de las listadas arriba.\n\nDENTRO de la sección \\\"SABORES\\\", algunos renglones vienen agrupados bajo un sub-encabezado \\\"BALDES\\\" (o el nombre del renglón arranca con \\\"BALDES -\\\" y/o termina en \\\"- BALDE\\\") — es el mismo sabor que una vasqueta pero vendido en formato balde. Esos renglones los tenés que matchear contra el bloque \\\"BALDES\\\" del catálogo de abajo, NUNCA contra \\\"SABORES (vasquetas)\\\" aunque el nombre sea parecido o igual al de una vasqueta — son productos de catálogo distintos.\n\nEn la sección \"GELADOT´S\" cada renglón es una caja de bolitas Geladot (el producto viene como \"GELADOT´S - <SABOR> - GELADOT´S\"). Esos renglones los tenés que matchear contra el bloque \"GELADOT'S\" del catálogo de abajo, NUNCA contra vasquetas ni Icepops aunque el sabor se llame igual (Frutilla, Pistacchio, King Bianco…). Equivalencias: SORBETE 72% = Geladot Chocolate Dark 72%; SAMBAYON = Geladot Sambayón; KING BIANCO = Geladot King Bianco. Hay Geladot's de fábrica que no están en el catálogo (Mandarina, Mango, Maracuyá, Menta): IGNORALOS, no los transcribas (omití el renglón del JSON). Dentro de GELADOT´S solo transcribí los sabores que figuran en el bloque \"GELADOT'S\" del catálogo. En esos renglones \"Bultos\" es la cantidad de cajas (la columna \"Cantidad/Bultos\", normalmente 1); ignorá por completo la columna \"KG/Unidad\" (ej. \"1.8 /2.5\"), no la uses ni la multipliques.\n\nMás abajo te paso el catálogo completo de sabores que tenemos cargados, con su ID. Para cada renglón de esas secciones:\n- Id: elegí, del catálogo de abajo, el sabor que corresponda a ese renglón, y poné su ID tal cual. Usá criterio: el nombre en el remito puede venir abreviado, con errores de tipeo, en otro orden, con palabras de más o de menos, o nombrado distinto a como está en el catálogo (ej. el remito puede decir \"Sorbete Dark 72%\" para lo que el catálogo tiene como \"Vegan 72%\", o \"Luxury Jameson Negro\" para \"Jameson Icepop\") — el objetivo es identificar el PRODUCTO real, no encontrar coincidencia exacta de texto. Prestá mucha atención a en qué sección del remito está el renglón: varios sabores se llaman igual en categorías distintas del catálogo (ej. \"Pistacchio\" existe como vasqueta, como Icepop Luxury y como Cannoli — son cajas y productos distintos) y el catálogo te muestra la categoría de cada uno para que elijas el que corresponde a la sección donde estás leyendo. Si de verdad no hay ningún sabor del catálogo que corresponda (por ejemplo un producto nuevo o de edición limitada que todavía no cargamos), dejá el id vacío — no inventes ni fuerces un match que no corresponde. EXCEPCIÓN para CHOCOLATES, ALFAJORES, CONITOS, SQUARES, AVELLA y LATA CARRUSEL: si el producto no está en el catálogo de CHOCOLATERÍA, NO lo transcribas (omitilo del JSON). Equivalencias confirmadas (nombre en el remito = producto del catálogo): ALFAJOR DE NUEZ = Alfajor Blanco & Nuez; ALFAJOR DE CHOCOLATE BLANCO = Alfajor Blanco; ALFAJOR DE CHOCOLATE SEMIAMARGO = Alfajor Semiamargo; ALFAJOR DE PISTACCHIO = Alfajor Pistacchio; ALFAJOR DARK = Alfajor Dark; ALFAJOR PINK = Alfajor Frutos Rojos; CONITO PINK = Conito Frutos Rojos; CONITO DE PISTACCHIO = Conito Pistacchio; CHOCOLATE DARK = Chocolate Dark 70%; CHOCOLATE CON LECHE CON DDL = Chocolate con Leche con Dulce de Leche; CHOCOLATE SEMIAMARGO CON AVELLANAS ENTERAS = Chocolate 54% con Avellanas; CHOCOLATE SEMIAMARGO DUBAI = Tableta Dubai Semiamargo; CHOCOLATE CON LECHE DUBAI = Tableta Dubai con Leche; CHOCOLATE PISTACCHIO DUBAI = Tableta Dubai Pistacchio; LATA CARRUSEL ROJA = Lata Carrusel Bordó (Clásica); LATA CARRUSEL CLÁSICA = Lata Carrusel Bordó (Clásica); LATA CARRUSEL NEGRA = Lata Carrusel Negra (Dark); LATA CARRUSEL DARK = Lata Carrusel Negra (Dark); LATA CARRUSEL VERDE = Lata Carrusel Verde (Pistacho).\n- Nombre: igual escribí el nombre del renglón tal cual lo ves en la foto (incluso si encontraste el id) — lo necesitamos para poder revisar a mano los que no matcheen.\n- Bultos: el número de la columna \"Cantidad/Bultos\" (la de más a la izquierda), tal cual aparece escrito. NO " + (conKilos ? "" : "mires la columna \"Kg/Unidad\" ni ") + "hagas ninguna cuenta ni multiplicación — nosotros ya sabemos cuánto trae cada caja cerrada de cada sabor, vos solo transcribí el número de bultos tal cual está." + (conKilos ? "\n- Kilos: SOLO para los renglones de la sección \"SABORES\" que son vasquetas o baldes (no Icepops, no chocolatería): el número de la columna \"KG/Unidad\" tal cual aparece, que en esos renglones es UN solo número con el peso total del renglón en kilos (ej. 18.67). Usá punto decimal. Para cualquier otro renglón, o si no se lee, dejalo vacío (null) — no calcules ni inventes." : "") + "\n\nOJO con renglones consecutivos que arrancan con la misma palabra pero son productos distintos (ej. \\\"Oli Chocolate Platino\\\", \\\"Oli Dolca\\\" y \\\"Oli King\\\" son 3 sabores distintos del catálogo que a veces aparecen uno debajo del otro) — leé el nombre COMPLETO de cada renglón por separado, nunca asumas que dos renglones parecidos son el mismo producto, y nunca repitas o copies el número de bultos de un renglón vecino: cada renglón tiene su propio número en su propia fila, aunque el nombre se vea casi igual al de arriba o abajo. Lo mismo pasa con \"Double Chocolate & Chocolate\" y \"Double Chocolate & King\" (dos Icepops Luxury distintos). Regla de control antes de contestar: dos renglones con nombre distinto NUNCA pueden tener el mismo id, y cada renglón del remito es un item aparte del JSON (no junten ni repitan renglones).\n\nTambién fijate si se ve el número de remito y la fecha. Al pie del remito, en el recuadro \"Bultos:\", suele haber un resumen tipo \"Palitos=80 Sabores=397 Baldes=5 Pastelería=103 Chocolates=...\" — Sabores y Baldes son los totales de bultos que declaró la fábrica para cada uno, para controlar que no se perdió ningún renglón (el de Palitos no lo necesitamos — esa parte del recuadro no es confiable, no la uses para nada). Buscá ese recuadro y decime los números de \"Sabores\" y de \"Baldes\" tal cual figuran ahí — si no se ve ese recuadro o no tiene alguno de esos campos, dejalo vacío, no inventes un número.\n\nFOTO CORTADA: fijate si en la foto se ve completa la columna \"Cantidad/Bultos\" (la de más a la izquierda, con su encabezado). Si la foto está cortada o tapada de ese lado y los números que ves pertenecen a otra columna (por ejemplo solo se ve \"KG/Unidad\" y los productos), poné fotoCortada en true; si se ve entera, false.\n\nContestá ÚNICAMENTE con este JSON, sin texto alrededor:\n{\"fotoCortada\":<true o false>,\"remito\":\"<número o vacío>\",\"fecha\":\"<DD/MM/AAAA o vacío>\",\"bultosDeclaradosSabores\":<número entero del recuadro \\\"Bultos:\\\" junto a \\\"Sabores\\\", o vacío>,\"bultosDeclaradosBaldes\":<número entero del recuadro \\\"Bultos:\\\" junto a \\\"Baldes\\\", o vacío>,\"items\":[{\"id\":\"<id del catálogo, o vacío si ninguno corresponde>\",\"nombre\":\"<nombre tal cual aparece en el remito>\",\"bultos\":<número entero tal cual aparece en \\\"Cantidad/Bultos\\\", sin multiplicar>" + (conKilos ? ",\"kilos\":<número con decimales de \\\"KG/Unidad\\\" solo para vasquetas de SABORES, o null>" : "") + "}]}\n\nCATÁLOGO:\n" + _catalogoParaPrompt(sabores);

  // Modelo del lector: por defecto Haiku 5.5 (unas 20 veces más barato que Sonnet 5.5). Para volver a Sonnet
  // sin redeploy: Propiedades del script → REMITO_MODELO = claude-sonnet-5-5.
  const modelo = String(PropertiesService.getScriptProperties().getProperty("REMITO_MODELO") || "").trim() || "claude-haiku-5-5";
  const payload = {
    model: modelo,
    max_tokens: 10000, // un remito real ahora puede traer Sabores + Icepops + Sin Gluten + Cannolis todos juntos, son muchos más renglones que antes (solo Sabores) — con 2048 la respuesta se cortaba a mitad del JSON
    // Sin esto, Sonnet 5.5 piensa de forma adaptativa por defecto y a veces
    // gasta TODO max_tokens pensando, sin dejar nada para el JSON de
    // respuesta (quedaba un bloque "thinking" vacío y sin texto). Esta tarea
    // es transcribir/matchear contra el catálogo, no hace falta que delibere.
    // Haiku 5.5 no respeta "between_tools": piensa igual y puede gastar todo max_tokens sin devolver texto (visto en
    // una prueba real, bloque "thinking" vacío y stop_reason max_tokens). Con Haiku se apaga explícitamente
    // ({"type":"disabled"} vale con effort "high" o menos, que es el default).
    thinking: /haiku/i.test(modelo) ? { type: "disabled" } : { type: "between_tools" },
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: mimeType || "image/jpeg", data: fotoBase64 } },
        { type: "text", text: prompt },
      ],
    }],
  };

  const llamar = (cuerpo) => UrlFetchApp.fetch("https://api.anthropic.com/v1/messages", {
    method: "post",
    contentType: "application/json",
    headers: { "x-api-key": clave, "anthropic-version": "2023-06-01" },
    payload: JSON.stringify(cuerpo),
    muteHttpExceptions: true,
  });
  let resp = llamar(payload);
  // Si el modelo no acepta el parámetro "thinking", se reintenta una vez sin él.
  if (resp.getResponseCode() === 400 && /thinking/i.test(resp.getContentText())) {
    delete payload.thinking;
    resp = llamar(payload);
  }

  if (resp.getResponseCode() !== 200) {
    let detalle = "";
    try { detalle = " " + String((JSON.parse(resp.getContentText()).error || {}).message || "").slice(0, 200); } catch (err) { /* sin detalle */ }
    throw new Error("La IA no pudo leer el remito (código " + resp.getResponseCode() + ")." + detalle + " Probá de nuevo en un rato.");
  }
  const data = JSON.parse(resp.getContentText());
  // El modelo a veces antepone un bloque "thinking" antes del "text" —
  // no asumir que la respuesta está en content[0], hay que buscar el
  // bloque de tipo "text" donde esté.
  const bloqueTexto = (data.content || []).filter((b) => b.type === "text")[0];
  const texto = (bloqueTexto && bloqueTexto.text) || "";
  const match = texto.match(/\{[\s\S]*\}/);
  if (!match) {
    // Mostramos lo que realmente contestó la IA (y por qué cortó) para poder
    // diagnosticar sin tener que reproducir la llamada — acá no hay forma de
    // probar contra la API real, así que el mensaje de error ES el diagnóstico.
    const motivo = data.stop_reason ? " Motivo: " + data.stop_reason + "." : "";
    let muestra;
    if (texto) {
      muestra = " Contestó: «" + texto.slice(0, 500) + "»";
    } else {
      const bloques = (data.content || []).map((b) => b.type).join(",") || "ninguno";
      muestra = " No contestó texto (bloques de la respuesta: " + bloques + "). JSON crudo: " + JSON.stringify(data).slice(0, 500);
    }
    throw new Error("La IA contestó algo que no se pudo entender." + motivo + muestra);
  }
  return JSON.parse(match[0]);
}

function leerRemito(fotoBase64, mimeType, local, empleado) {
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  if (!fotoBase64) return { ok: false, error: "Falta la foto." };
  if (String(fotoBase64).length > REMITO_MAX_CHARS) return { ok: false, error: "La foto es demasiado pesada. Sacala de nuevo." };
  if (_rlUso("remito:" + empleado.id, REMITO_MAX_POR_HORA, 3600)) {
    return { ok: false, error: "Ya leíste muchos remitos en esta hora. Probá de nuevo más tarde." };
  }

  const sabores = _leerCrudo("Sabores")
    .filter((s) => _esVerdadero(s.activo) !== false)
    .map((s) => ({ id: String(s.id), nombre: s.nombre, tipo: s.tipo, familia: String(s.tipo || "") === "g" ? "geladot" : (s.familia || "vasquetas"), categoria: s.categoria || "", cantidad_maestra: Number(s.cantidad_maestra) || 0 }));
  const saboresPorId = {};
  sabores.forEach((s) => { saboresPorId[s.id] = s; });

  let leido, conKilosRem = false;
  try {
    // Los kilos del remito solo se piden en locales con kilos reales: los demás leen con el mismo prompt de siempre.
    // Cuando el modo kilos reales esté en todos los locales, se puede sacar este filtro y pasar siempre true.
    const filaLocalRemito = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
    const conKilos = !!(filaLocalRemito && (_esVerdadero(filaLocalRemito.kilos_reales) === true || _kilosSoloConteo(filaLocalRemito)));
    conKilosRem = conKilos;
    leido = _leerRemitoConIA(fotoBase64, mimeType, sabores, conKilos);
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }

  // Para comparar contra el recuadro "Bultos:" que imprime la fábrica al
  // pie del remito (control de que no se perdió ningún renglón de
  // Sabores/Baldes — el de Palitos de ese recuadro no es confiable, no
  // se usa): sumamos los bultos de cada renglón leído, separados en
  // vasquetas vs. baldes vs. el resto (Icepops, Sin Gluten, Cannolis,
  // todo en palito). Un renglón que no matcheó ningún sabor no sabemos
  // de qué familia es, así que no entra en ninguna de las sumas
  // (quedaría contado de más).
  let bultosLeidosSabores = 0, bultosLeidosBaldes = 0, bultosLeidosPalitos = 0, bultosLeidosGeladot = 0;
  const items = (leido.items || []).map((it) => {
    const bultos = Math.max(0, Number(it.bultos) || 0);
    const kilosLeidos = Math.round((Number(String(it.kilos == null ? "" : it.kilos).replace(",", ".")) || 0) * 100) / 100;
    // La IA ya matchea cada renglón contra el catálogo que le pasamos
    // (tiene la foto Y el catálogo juntos, mucho mejor criterio que
    // cualquier fórmula de parecido de texto). Si por algún motivo no
    // encontró nada, probamos igual con el matching por texto como red
    // de contención — no cuesta nada intentarlo.
    let sabor = it.id ? saboresPorId[String(it.id)] : null;
    let confianza = sabor ? "alta" : "sin_match";
    // Control por texto: si el nombre que se leyó en el renglón coincide claramente mejor con otro sabor parecido
    // (mismo rubro y categoría), se corrige y se marca para revisar.
    if (sabor) {
      const otro = _corregirPorNombre(it.nombre, sabor, sabores);
      if (otro) { sabor = otro; confianza = "media"; }
    }
    if (!sabor) {
      // Respaldo por texto cuando la IA no eligió sabor: acotado por la sección del remito (si se reconoce),
      // para que "ALFAJOR DE NUEZ" de SABORES no caiga en un Cannoli ni "CHANTILLY & CROCANTE" en un Balde.
      const sec = _seccionDeRenglon(it.nombre);
      let m;
      if (sec) {
        const esBalde = /balde/i.test(String(it.nombre || ""));
        const candidatos = sec.familia === "vasquetas" ? sabores.filter((x) => (x.tipo === "b") === esBalde) : sabores;
        m = _matchearSabor(_nombreDeRenglon(it.nombre), candidatos, sec.familia, sec.categoria, true);
      } else {
        m = _matchearSabor(it.nombre, sabores);
      }
      if (m) { sabor = m.sabor; confianza = m.confianza; }
    }
    // Geladot que no está en el catálogo (Mandarina, Mango, Maracuyá, Menta): se descarta, no genera renglón.
    if (!sabor) { const secG = _seccionDeRenglon(it.nombre); if (secG && secG.familia === "geladot") return null; }
    // La multiplicación por el tamaño de la caja la hacemos acá con el
    // dato ya cargado en Sabores (cantidad_maestra), que es confiable;
    // dejar que la IA lea y multiplique la otra columna daba cuentas mal
    // hechas. Mini Icepops es la excepción: ahí el stock se cuenta por
    // caja, así que el bulto del remito YA es la unidad de stock.
    let cantidad;
    if (sabor && sabor.tipo === "m") cantidad = bultos;
    else if (sabor && sabor.tipo === "g") cantidad = bultos * (sabor.cantidad_maestra > 0 ? sabor.cantidad_maestra : 2500); // Geladot: se guarda en GRAMOS, 1 caja = 2.500 g
    else if (sabor && sabor.cantidad_maestra > 0) cantidad = bultos * sabor.cantidad_maestra;
    else cantidad = bultos;
    if (sabor && sabor.tipo === "b") bultosLeidosBaldes += bultos;
    else if (sabor && sabor.familia === "vasquetas") bultosLeidosSabores += bultos;
    else if (sabor && sabor.familia === "geladot") bultosLeidosGeladot += bultos;
    else if (sabor) bultosLeidosPalitos += bultos;
    return {
      nombreDetectado: it.nombre,
      cantidad: cantidad,
      bultos: bultos, // el frontend la necesita para recalcular si el empleado corrige el sabor a mano
      kilos: (sabor && sabor.familia !== "geladot" && _esKgSab(_tagKR([sabor], conKilosRem)[0]) && kilosLeidos > 0) ? kilosLeidos : null, // peso total del renglón (vasquetas y, con kilos reales, baldes)
      saborId: sabor ? sabor.id : null,
      nombreSabor: sabor ? sabor.nombre : null,
      confianza: confianza,
    };
  }).filter((x) => x);

  // Dos renglones con nombre distinto que terminaron en el mismo sabor: casi seguro es un error de lectura.
  // Se marcan los dos para que se revisen (aparece el selector de sabor en cada uno).
  const porSabor = {};
  items.forEach((it, i) => { if (it.saborId) (porSabor[it.saborId] = porSabor[it.saborId] || []).push(i); });
  Object.keys(porSabor).forEach((id) => {
    const idx = porSabor[id];
    if (idx.length < 2) return;
    const nombres = idx.map((i) => _normalizar(_nombreDeRenglon(items[i].nombreDetectado)));
    if (nombres.every((n) => n === nombres[0])) return; // mismo renglón repetido en dos páginas: no es el caso
    idx.forEach((i) => { items[i].confianza = "media"; items[i].repetido = true; });
  });

  // La foto se guarda en Drive apenas se lee, aunque después el empleado
  // termine cancelando — es un costo de espacio insignificante y preferible
  // a mandar la imagen dos veces (una para leerla, otra para guardarla).
  let fotoUrl = "";
  try {
    const carpeta = _carpetaDriveRemito(local, Date.now());
    const bytes = Utilities.base64Decode(fotoBase64);
    const blob = Utilities.newBlob(bytes, mimeType || "image/jpeg", "remito.jpg");
    const d = new Date();
    const fechaArchivo = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    const nombreArchivo = fechaArchivo + "_remito-" + (leido.remito || "sinnumero").replace(/[^a-zA-Z0-9-]/g, "") + ".jpg";
    const archivo = carpeta.createFile(blob).setName(nombreArchivo);
    fotoUrl = archivo.getUrl();
  } catch (err) {
    // Si falla subir a Drive, no tiramos abajo toda la lectura — el
    // empleado puede seguir revisando y confirmando el ingreso igual,
    // simplemente no va a quedar el link a la foto en ese registro.
  }

  return {
    ok: true, fotoCortada: leido.fotoCortada === true || String(leido.fotoCortada).toLowerCase() === "true", remitoDetectado: leido.remito || "", fechaDetectada: leido.fecha || "", items: items, fotoUrl: fotoUrl,
    bultosDeclaradosSabores: (leido.bultosDeclaradosSabores !== undefined && leido.bultosDeclaradosSabores !== "") ? Number(leido.bultosDeclaradosSabores) : null,
    bultosLeidosSabores: bultosLeidosSabores,
    bultosDeclaradosBaldes: (leido.bultosDeclaradosBaldes !== undefined && leido.bultosDeclaradosBaldes !== "") ? Number(leido.bultosDeclaradosBaldes) : null,
    bultosLeidosBaldes: bultosLeidosBaldes,
    // Palitos no se compara contra ningún declarado — ese recuadro de la
    // fábrica no es confiable para esta familia (ver el comentario en
    // _leerRemitoConIA). bultosLeidosPalitos queda como dato informativo
    // nomás ("cajas detectadas" en el cliente).
    bultosLeidosPalitos: bultosLeidosPalitos,
    bultosLeidosGeladot: bultosLeidosGeladot, // cajas de Geladot's leídas (informativo)
  };
}

/** Reetiquetado: le pone vencimiento a chocolatería que está en cámara sin fecha
 *  (típicamente alfajores y conitos, que se etiquetan a mano después). No cambia
 *  el stock: se guarda como movimiento tipo "etiquetado" (stockMap() lo ignora)
 *  y los lotes del cliente lo leen para asignar la fecha. Responsable de local
 *  y de turno, y también admin y supervisor en casos urgentes — nunca
 *  colaborador ni producción. */
function etiquetar(clienteId, local, items, vencimientos, empleado) {
  if (["admin", "supervisor", "encargado", "turno"].indexOf(empleado.rol) === -1) return { ok: false, error: "Solo el responsable de local o de turno puede poner vencimientos." };
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  if (!items || !Object.keys(items).length) return { ok: false, error: "No hay productos para etiquetar." };

  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    if (clienteId) {
      const existente = _leerUltimasFilas("Registros", 500).filter((r) => r.clienteId && String(r.clienteId) === String(clienteId))[0];
      if (existente) return { ok: true, id: existente.id, repetido: true };
    }
    const items2 = {};
    Object.keys(items).forEach((id) => { const q = Math.floor(Number(items[id]) || 0); if (q > 0) items2[id] = q; });
    const catalogo = _leerCrudo("Sabores");
    const familiaDe = {}, nombreDe = {}, categoriaDe = {};
    catalogo.forEach((s) => { familiaDe[String(s.id)] = s.familia || ""; nombreDe[String(s.id)] = s.nombre; categoriaDe[String(s.id)] = s.categoria || ""; });
    if (Object.keys(items2).some((id) => familiaDe[id] !== "chocolateria")) return { ok: false, error: "Solo se pone vencimiento a chocolatería." };
    if (Object.keys(items2).some((id) => categoriaDe[id] === "Latas")) return { ok: false, error: "Las latas carrusel no llevan vencimiento." };

    const norm = _normalizarVencimientos(vencimientos, items2, "etiquetado");
    if (!norm.ok) return norm;
    if (Object.keys(items2).some((id) => _vencFaltante(norm.vencimientos[id]))) return { ok: false, error: "Falta la fecha de vencimiento." };

    // No etiquetar más unidades que las que hay en cámara (red de seguridad;
    // la cantidad exacta sin fecha la valida la pantalla con los lotes).
    const infoLocal = _datosSinCache(local);
    const stockActual = _stockDeInfo(infoLocal); // (1.132.0) chocolatería: cámara + local
    const excede = Object.keys(items2).filter((id) => items2[id] > (Number(stockActual[id]) || 0)).map((id) => nombreDe[id] || ("Sabor " + id));
    if (excede.length) return { ok: false, error: "Hay más unidades de las que tenés en cámara de: " + excede.join(", ") + "." };

    const ts = Date.now();
    const r = _escribirCrudo("Registros", {
      clienteId: clienteId || "", tipo: "etiquetado", local: local, empleadoId: empleado.id, empleado: empleado.nombre,
      items: JSON.stringify(items2), total: _totalItems(items2), remito: "", ts: ts, anulado_por: "", anulado_ts: "", motivo: "",
      foto_remito: "", subtipo: "", kilos: "", vencimientos: JSON.stringify(norm.vencimientos),
    });
    const detalle = Object.keys(items2).map((id) => (nombreDe[id] || ("Sabor " + id)) + " x" + items2[id] + " → " + norm.vencimientos[id].map((l) => l.f + " (" + l.c + ")").join(" + ")).join("; ");
    _auditar("etiquetar", empleado.id, empleado.nombre, local + ": " + detalle);
    _invalidarCacheDatos(local);
    return { ok: true, id: r.id, ts: ts };
  } finally {
    lock.releaseLock();
  }
}

/** Corrige un vencimiento ya puesto: el lote que vencía el `de` (hoy con `c` unidades) pasa a tener `k`
 *  unidades con vencimiento `f`. Si k < c, las que sobran vuelven a «sin fecha»; si k > c, el resto se toma
 *  de las que están sin fecha. Igual que etiquetar(): no cambia el stock; se guarda como movimiento
 *  "etiquetado" con lotes [{f, c, de}] (`de` = lote de origen; sin `de` = sale de «sin fecha»; f vacío =
 *  vuelve a sin fecha) que el cliente lee en lotesPorSabor(). Mismos permisos que etiquetar(). */
function cambiarVencimiento(clienteId, local, id, de, f, k, c, empleado) {
  if (["admin", "supervisor", "encargado", "turno"].indexOf(empleado.rol) === -1) return { ok: false, error: "Solo el responsable de local o de turno puede cambiar vencimientos." };
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  const esFecha = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
  const nuevas = Math.floor(Number(k));
  const actuales = Math.floor(Number(c) || 0);
  if (!id || !(nuevas >= 0) || actuales <= 0) return { ok: false, error: "Falta el producto o la cantidad." };
  if (!esFecha(de)) return { ok: false, error: "Las fechas no son válidas." };
  if (nuevas > 0 && !esFecha(f)) return { ok: false, error: "Las fechas no son válidas." };
  if (nuevas > 0 && !_anioVencOk(f)) return { ok: false, error: "El año de la fecha no es válido (" + String(f).slice(0, 4) + "). Revisá la fecha." };
  if (nuevas === actuales && (f === de)) return { ok: false, error: "No hay nada para cambiar: misma fecha y misma cantidad." };

  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    if (clienteId) {
      const existente = _leerUltimasFilas("Registros", 500).filter((r) => r.clienteId && String(r.clienteId) === String(clienteId))[0];
      if (existente) return { ok: true, id: existente.id, repetido: true };
    }
    const sab = _leerCrudo("Sabores").filter((x) => String(x.id) === String(id))[0];
    if (!sab) return { ok: false, error: "No existe ese producto." };
    if ((sab.familia || "") !== "chocolateria") return { ok: false, error: "Solo se cambia el vencimiento de chocolatería." };
    if ((sab.categoria || "") === "Latas") return { ok: false, error: "Las latas carrusel no llevan vencimiento." };
    const actual = Number(_stockActualLocal(local)[String(id)]) || 0;
    if (Math.max(nuevas, actuales) > actual) return { ok: false, error: "Hay menos unidades en cámara de las que querés cambiar." };

    // Movimientos de lote: del lote `de` a la fecha nueva, lo que sobra a «sin fecha», y lo que falta de «sin fecha».
    const lotes = [];
    const movidas = Math.min(nuevas, actuales);
    if (movidas > 0 && f !== de) lotes.push({ f: f, c: movidas, de: de });
    if (nuevas < actuales) lotes.push({ f: "", c: actuales - nuevas, de: de });
    if (nuevas > actuales) lotes.push({ f: f, c: nuevas - actuales });
    const total = lotes.reduce((a, l) => a + l.c, 0);
    const items = {}; items[String(id)] = total;
    const venc = {}; venc[String(id)] = lotes;
    const ts = Date.now();
    const r = _escribirCrudo("Registros", {
      clienteId: clienteId || "", tipo: "etiquetado", local: local, empleadoId: empleado.id, empleado: empleado.nombre,
      items: JSON.stringify(items), total: total, remito: "", ts: ts, anulado_por: "", anulado_ts: "", motivo: "",
      foto_remito: "", subtipo: "", kilos: "", vencimientos: JSON.stringify(venc),
    });
    _auditar("cambiar_vencimiento", empleado.id, empleado.nombre, local + ": " + sab.nombre + " lote " + de + " (" + actuales + ") → " + (nuevas > 0 ? f : "sin fecha") + " (" + nuevas + ")");
    _invalidarCacheDatos(local);
    return { ok: true, id: r.id, ts: ts };
  } finally {
    lock.releaseLock();
  }
}

/** Stock actual de un local por sabor (base del último conteo + ingresos − salidas ± cambios de sabor). */
function _stockActualLocal(local, soloCamara) {
  return _stockDeInfo(_datosSinCache(local), soloCamara);
}

/** Stock de un local a partir de lo que devuelve _datosSinCache(): base del último conteo + ingresos − salidas ± cambios.
 *  (1.132.0) En CHOCOLATERÍA el stock es UN solo total, cámara + local: se suma lo que se contó en el Local en el último
 *  inventario vigente (_chocoLocalDe), siempre que ese inventario no sea anterior al último conteo físico de la cámara
 *  (ese conteo cuenta todo junto y ya lo reemplazó). `soloCamara` lo deja afuera (lo usa el propio inventario para
 *  guardar la parte «Cámara», que si no contaría dos veces el local). */
function _stockDeInfo(info, soloCamara) {
  const stock = Object.assign({}, info.stock ? info.stock.base : {});
  const bts = info.stock ? info.stock.ts : 0;
  info.registros.forEach((rg) => {
    if (rg.anulado || rg.ts <= bts) return;
    const signo = (rg.tipo === "ingreso" || rg.tipo === "cambio") ? 1 : rg.tipo === "salida" ? -1 : 0;
    if (!signo) return;
    Object.keys(rg.items || {}).forEach((id) => { stock[id] = (Number(stock[id]) || 0) + signo * (Number(rg.items[id]) || 0); });
  });
  const cl = soloCamara ? null : _chocoLocalVigente(info.chocoLocal, bts);
  if (cl) Object.keys(cl.items).forEach((id) => { stock[id] = (Number(stock[id]) || 0) + (Number(cl.items[id]) || 0); });
  // (1.150.0) Insumos secos: el stock es el último conteo de insumos + ingresos − envíos (planta), calculado en _insumosDeLocal().
  if (info.insumos && info.insumos.stock) Object.keys(info.insumos.stock).forEach((id) => { stock[id] = info.insumos.stock[id]; });
  return stock;
}

/** (1.132.0) Lo contado en el LOCAL (no en la cámara) de chocolatería en el último inventario vigente del local: tipo inicial o
 *  final (no parcial), no anulado, el más reciente. Usa el `items` actual (ya con correcciones). Devuelve
 *  {ts, tipo, items:{idSabor: unidades}} solo con sabores de chocolatería, o null si no hay. */
function _chocoLocalDe(local, saboresFilas) {
  let filas;
  try { filas = _leerCrudo("Inventarios"); } catch (err) { return null; } // la hoja se crea sola al primer inventario
  return _chocoLocalDeFilas(filas, local, _idsChoco(saboresFilas));
}
function _idsChoco(saboresFilas) {
  const choco = {};
  (saboresFilas || _leerCrudoCache("Sabores")).forEach((sb) => { if (String(sb.familia || "") === "chocolateria") choco[String(sb.id)] = 1; });
  return choco;
}
function _chocoLocalDeFilas(filas, local, choco) {
  let mejor = null;
  filas.forEach((r) => {
    if (String(r.local || "").trim() !== String(local).trim()) return;
    if (String(r.tipo) === "parcial" || r.anulado_ts || r.anulado_por) return;
    if (!mejor || Number(r.ts) > Number(mejor.ts)) mejor = r;
  });
  if (!mejor) return null;
  const crudo = _jsonObj(mejor.items, {}), items = {};
  Object.keys(crudo).forEach((id) => { const n = Number(crudo[id]) || 0; if (choco[String(id)] && n > 0) items[String(id)] = n; });
  return { ts: Number(mejor.ts) || 0, tipo: String(mejor.tipo) === "final" ? "final" : "inicial", items: items };
}

/** (1.132.0) ¿Ese inventario sigue sumando al stock? Solo si no es anterior al último conteo físico de la cámara.
 *  El conteo de cierre guarda primero el inventario y enseguida aplica su stock: se tolera esa diferencia de unos segundos. */
function _chocoLocalVigente(cl, bts) {
  if (!cl || !cl.items || !Object.keys(cl.items).length) return null;
  bts = Number(bts) || 0;
  if (cl.ts >= bts || (cl.tipo === "final" && bts - cl.ts <= 120000)) return cl;
  return null;
}

/** ¿Anular (o borrar) este movimiento dejaría algún sabor en negativo? Un ingreso, una devolución, una producción o el
 *  lado «hacia» de un cambio de sabor SUMARON stock: si esas unidades ya se sacaron, quitarlas dejaría stock negativo.
 *  Devuelve los nombres de los sabores que quedarían en negativo (vacío = se puede). Si el movimiento es anterior al
 *  último conteo, ese conteo ya reemplazó el stock y anular no lo toca. */
function _negativosSiSeQuita(local, tipoReg, items, tsReg) {
  const signo = (tipoReg === "ingreso" || tipoReg === "cambio") ? 1 : tipoReg === "salida" ? -1 : 0;
  if (signo !== 1) return []; // anular una salida suma stock: nunca lo deja en negativo
  const info = _datosSinCache(local);
  const bts = info.stock ? Number(info.stock.ts) || 0 : 0;
  const stock = _stockActualLocal(local);
  const nombres = {};
  info.sabores.forEach((sb) => { nombres[sb.id] = sb.nombre; });
  // (1.156.0) Insumos secos: tienen su propio conteo (ConteosInsumos), su propio stock y sus nombres en info.insumos.lista.
  const ins = info.insumos || null, esIns = {};
  if (ins) ins.lista.forEach((i) => { esIns[String(i.id)] = true; nombres[String(i.id)] = i.nombre; });
  return Object.keys(items || {}).filter((id) => {
    const quita = Number(items[id]) || 0;
    if (!(quita > 0)) return false;
    if (esIns[String(id)]) {
      // Anterior (o igual) al último conteo de ESE insumo: el conteo ya reemplazó el stock, anular no lo toca.
      const u = ins.ult[String(id)];
      if (u && Number(tsReg) <= u.ts) return false;
    } else if (Number(tsReg) <= bts) return false;
    return (Number(stock[id]) || 0) - quita < -0.0001;
  }).map((id) => nombres[id] || ("Sabor " + id));
}

/** (1.156.0) ¿Este ingreso de insumos es la CARGA INICIAL (la fila tipo=base de ConteosInsumos con el mismo ts)? Esa no se anula ni se borra:
 *  se corrige con «Corregir» (corregirCargaInsumos). */
function _esCargaInicialInsumos(local, tsReg) {
  const info = _datosSinCache(local);
  return !!(info.insumos && (info.insumos.cargas || []).some((c) => Number(c.ts) === Number(tsReg)));
}
const MSG_CARGA_INICIAL_INSUMOS = "La carga inicial se corrige con “Corregir”.";

/** Cambio de sabor: una caja/vasqueta venía rotulada como un sabor y era otro. Pasa N unidades de `desde` a
 *  `hacia` sin tocar el total. Se guarda UN movimiento tipo "cambio" con items firmados ({desde:-N, hacia:+N})
 *  y, en locales con kilos reales, kilos firmados. No cuenta como consumo (no es salida ni ingreso).
 *  Solo admin, supervisor, responsable de local y de turno. Solo vasquetas, baldes, icepops y gluten free (no chocolatería, pastelería ni bollería). */
/** Merma en kilos (Gabi 18/11/2026): una parte de una vasqueta que se pierde (un cucurucho que se cae, un pote mal hecho, un derrame,
 *  un corte de luz) sin sacar la vasqueta entera. Solo responsables (admin, supervisor, encargado, turno). No cambia las unidades: descuenta KILOS,
 *  de la cámara («merma_camara») o del local («merma_local»). Sin tope: cualquier cantidad vale, con motivo. Se guarda como una salida
 *  sin items con los kilos en «kilos» y no cuenta como consumo; el Control la resta del Esperado. Solo sabores que se miden en kilos. */
function registrarMerma(clienteId, local, saborId, kilos, lugar, motivo, empleado) {
  if (["admin", "supervisor", "encargado", "turno"].indexOf(empleado.rol) === -1) return { ok: false, error: "La merma la carga un responsable." };
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  const sub = String(lugar) === "local" ? "merma_local" : String(lugar) === "camara" ? "merma_camara" : "";
  if (!sub) return { ok: false, error: "Elegí de dónde sale la merma: cámara o local." };
  const kg = Math.round(Number(kilos) * 100) / 100;
  if (!isFinite(kg) || !(kg > 0)) return { ok: false, error: "Escribí cuántos kilos se perdieron." };
  const motivoTxt = String(motivo || "").trim().slice(0, 120);
  if (!motivoTxt) return { ok: false, error: "Escribí el motivo de la merma." };
  // El sabor es OPCIONAL: una merma (un cucurucho que se cayó, un derrame) no tiene por qué venir de una vasqueta puntual.
  // Sin sabor se guarda bajo el id "0" y cuenta en el total del helado.
  const id = String(saborId || "") || "0";
  let sab = { nombre: "sin sabor específico" };
  if (id !== "0") {
    const catalogo = _leerCrudo("Sabores");
    sab = catalogo.filter((x) => String(x.id) === id)[0];
    if (!sab) return { ok: false, error: "No se encontró el sabor." };
    if (String(sab.tipo || "") === "g") return { ok: false, error: "Para Geladot cargá el desperdicio en gramos (Salida › Desperdicio)." };
    if (!_invEsKg(sab)) return { ok: false, error: "La merma en kilos es solo para helado en vasquetas y productos por kilo." };
    const errPais = _errorPaisItems(local, { [id]: 1 }, catalogo);
    if (errPais) return { ok: false, error: errPais };
  }
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    if (clienteId) {
      const existente = _leerUltimasFilas("Registros", 500).filter((r) => r.clienteId && String(r.clienteId) === String(clienteId))[0];
      if (existente) return { ok: true, id: existente.id, repetido: true };
    }
    const kil = {}; kil[id] = kg;
    const ts = Date.now();
    const r = _escribirCrudo("Registros", {
      clienteId: clienteId || "", tipo: "salida", local: local, empleadoId: empleado.id, empleado: empleado.nombre,
      items: "{}", total: 0, remito: "", ts: ts, anulado_por: "", anulado_ts: "", motivo: motivoTxt,
      foto_remito: "", subtipo: sub, kilos: JSON.stringify(kil), vencimientos: "", pesos: "",
    });
    _auditar("merma", empleado.id, empleado.nombre, local + ": " + kg + " kg de " + sab.nombre + " (" + (sub === "merma_local" ? "local" : "cámara") + ") · " + motivoTxt);
    _invalidarCacheDatos(local);
    return { ok: true, id: r.id, ts: ts };
  } finally {
    lock.releaseLock();
  }
}

function cambioSabor(clienteId, local, desde, hacia, cantidad, kilos, motivo, empleado) {
  if (["admin", "supervisor", "encargado", "turno"].indexOf(empleado.rol) === -1) return { ok: false, error: "Solo el responsable de local o de turno puede cambiar el sabor." };
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  desde = String(desde || ""); hacia = String(hacia || "");
  if (!desde || !hacia || desde === hacia) return { ok: false, error: "Elegí dos sabores distintos." };
  const n = Math.floor(Number(cantidad) || 0);
  if (n < 1) return { ok: false, error: "La cantidad tiene que ser al menos 1." };
  const motivoTxt = String(motivo || "").trim().slice(0, 120);
  if (!motivoTxt) return { ok: false, error: "Escribí el motivo del cambio." };
  const catalogo = _leerCrudo("Sabores");
  const sd = catalogo.filter((x) => String(x.id) === desde)[0], sh = catalogo.filter((x) => String(x.id) === hacia)[0];
  if (!sd || !sh) return { ok: false, error: "No se encontró uno de los sabores." };
  const familiasCambio = ["vasquetas", "icepops", "glutenfree"]; // baldes tienen familia "vasquetas"
  if (familiasCambio.indexOf(String(sd.familia || "vasquetas")) === -1 || familiasCambio.indexOf(String(sh.familia || "vasquetas")) === -1) return { ok: false, error: "El cambio de sabor aplica a vasquetas, baldes, icepops y gluten free (no a chocolatería, pastelería ni bollería)." };
  const errPais = _errorPaisItems(local, { [desde]: 1, [hacia]: 1 }, catalogo);
  if (errPais) return { ok: false, error: errPais };
  const errRubro = _errorRubroItems(local, { [desde]: 1, [hacia]: 1 }, catalogo);
  if (errRubro) return { ok: false, error: errRubro };
  const filaLocal = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
  const kilosReales = !!filaLocal && _esVerdadero(filaLocal.kilos_reales) === true;
  const esKg = (x) => _esKgSab(_tagKR([x], kilosReales)[0]); // (1.130.0) con kilos reales también los baldes
  let kg = 0;
  // Local que solo fabrica (Locales.ingreso_solo_produccion=SI + produccion=SI) sin kilos reales: los kilos son opcionales
  // (se anotan «por las dudas» en el movimiento, para cuando pasen a kilos reales) y solo si las dos son vasquetas.
  const soloProduce = !!filaLocal && _esVerdadero(filaLocal.produccion) === true && _esVerdadero(filaLocal.ingreso_solo_produccion) === true;
  if (!kilosReales && soloProduce && esKg(sd) && esKg(sh) && Number(kilos) > 0) {
    kg = Math.round(Number(kilos) * 100) / 100;
    if (kg > 30 * n) return { ok: false, error: "Esos kilos no cuadran con la cantidad de vasquetas." };
  }
  if (kilosReales && (esKg(sd) || esKg(sh))) {
    if (!(esKg(sd) && esKg(sh)) || (String(sd.tipo || "") === "b") !== (String(sh.tipo || "") === "b")) return { ok: false, error: "Con kilos reales, una vasqueta solo se cambia por otra vasqueta y un balde por otro balde." };
    kg = Math.round((Number(kilos) || 0) * 100) / 100;
    if (!(kg > 0)) return { ok: false, error: "Faltan los kilos de esas vasquetas." };
  }

  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    if (clienteId) {
      const existente = _leerUltimasFilas("Registros", 500).filter((r) => r.clienteId && String(r.clienteId) === String(clienteId))[0];
      if (existente) return { ok: true, id: existente.id, repetido: true };
    }
    const stock = _stockActualLocal(local);
    if ((Number(stock[desde]) || 0) < n) return { ok: false, error: "No hay " + n + " de " + sd.nombre + " en cámara para cambiar (hay " + (Number(stock[desde]) || 0) + ")." };
    const items = {}; items[desde] = -n; items[hacia] = n;
    const kil = {}; if (kg > 0) { kil[desde] = -kg; kil[hacia] = kg; }
    const ts = Date.now();
    const r = _escribirCrudo("Registros", {
      clienteId: clienteId || "", tipo: "cambio", local: local, empleadoId: empleado.id, empleado: empleado.nombre,
      items: JSON.stringify(items), total: n, remito: "", ts: ts, anulado_por: "", anulado_ts: "", motivo: motivoTxt,
      foto_remito: "", subtipo: "cambio", kilos: Object.keys(kil).length ? JSON.stringify(kil) : "", vencimientos: "", pesos: "",
    });
    _auditar("cambio_sabor", empleado.id, empleado.nombre, local + ": " + n + " de " + sd.nombre + " → " + sh.nombre + (kg > 0 ? " (" + kg + " kg)" : "") + " · " + motivoTxt);
    _invalidarCacheDatos(local);
    return { ok: true, id: r.id, ts: ts };
  } finally {
    lock.releaseLock();
  }
}

/** Desde el 1/12/2026 el Conteo físico SUELTO se retira para los responsables: el stock de la cámara solo se vuelve a contar con
 *  el conteo inicial del mes (mientras no esté guardado), o con el conteo parcial / final que pide supervisión. Admin y supervisor
 *  pueden seguir corrigiendo. Bloqueado si ya hay un conteo inicial (o final) que cubre el mes actual: uno guardado este mes, o un
 *  final guardado el mes anterior (que es el inicial de este). */
function _mesSiguiente(m) { const a = String(m).split("-"); let y = Number(a[0]), mm = Number(a[1]) + 1; if (mm > 12) { mm = 1; y++; } return y + "-" + (mm < 10 ? "0" : "") + mm; }
/** ¿Qué conteo cubre el mes actual como «conteo inicial»? Uno inicial guardado este mes, o un FINAL guardado el mes anterior (el final es el
 *  inicial del mes siguiente). Devuelve {tipo, ts} o null. */
/** Período de práctica (Gabi, 17/11/2026): hasta el 29/11 el conteo inicial / Conteo cámara NO quedan con candado, así los locales pueden usar la app y recontar.
 *  Desde el último día del mes (30/11) rige todo: candado, un solo conteo inicial por mes. Cambiar CANDADO_DESDE para mover la fecha. */
const CANDADO_DESDE = "2026-11-30";
function _candadoActivo() { return _jornadaClave(Date.now()) >= CANDADO_DESDE; }

function _coberturaMes(local) {
  const ahora = Date.now();
  _hojaInventarios();
  const mes = _jornadaClave(ahora).slice(0, 7);
  let mejor = null;
  _leerCrudo("Inventarios").forEach((r) => {
    if (String(r.local || "").trim() !== String(local).trim()) return;
    if (String(r.tipo) === "parcial") return;
    const m = _jornadaClave(Number(r.ts)).slice(0, 7);
    if (m === mes || (String(r.tipo) === "final" && _mesSiguiente(m) === mes)) {
      if (!mejor || Number(r.ts) > mejor.ts) mejor = { tipo: String(r.tipo) === "final" ? "final" : "inicial", ts: Number(r.ts), id: r.id };
    }
  });
  return mejor;
}
/** Números imposibles en un conteo (errores de tipeo, ej. «2 vasquetas, 7400 kg»): una vasqueta no pesa más de CONTEO_KG_VASQ_MAX, no hay más de CONTEO_VASQ_MAX vasquetas de un sabor. Devuelve el mensaje o null. */
const CONTEO_KG_VASQ_MAX = 12, CONTEO_VASQ_MAX = 500, CONTEO_UNID_MAX = 50000, CONTEO_LOCAL_KG_MAX = 300;
/** Baldes (1.128.0, solo en los conteos con kilos reales): más de 15 kg cada uno es imposible; sin mínimo. */
const CONTEO_KG_BALDE_MAX = 15;
/** Vasqueta «normal»: tipo v de la familia vasquetas. */
function _esVasquetaSab(sab) { return String(sab.tipo || "v") === "v" && String(sab.familia || "vasquetas") === "vasquetas"; }
/** Marca los baldes de la lista con _kr cuando el local tiene kilos reales: así se manejan en kilos como las vasquetas (copias, no toca las filas originales). */
function _tagKR(lista, kr) { return kr ? lista.map((s) => String(s.tipo || "") === "b" ? Object.assign({}, s, { _kr: true }) : s) : lista; }
/** Balde de un local con kilos reales (tiene que venir marcado con _tagKR). */
/** (1.137.0) Kilos en los conteos: con kilos reales o con «Kilos solo en conteos» (los baldes van en kilos como las vasquetas). */
function _kgLocal(fila) { return !!fila && (_esVerdadero(fila.kilos_reales) === true || _kilosSoloConteo(fila)); }
/** (1.137.0) «Kilos solo en conteos»: vasquetas y baldes llevan peso promedio y diferencia en unidades. */
function _esVqOBalde(sab) { return !!sab && (_esVasquetaSab(sab) || String(sab.tipo || "") === "b"); }
function _esBaldeKg(sab) { return String(sab.tipo || "") === "b" && sab._kr === true; }
/** ¿Se controla en kilos por unidad? vasqueta, o balde con kilos reales. */
function _esKgSab(sab) { return _esVasquetaSab(sab) || _esBaldeKg(sab); }
function _kgMaxSab(sab) { return String(sab.tipo || "") === "b" ? CONTEO_KG_BALDE_MAX : CONTEO_KG_VASQ_MAX; }
function _unidSab(sab, n) { return String(sab.tipo || "") === "b" ? (n === 1 ? "balde" : "baldes") : (n === 1 ? "vasqueta" : "vasquetas"); }
function _conteoImposible(items, kilos, pesos, catalogo) {
  const lista = Array.isArray(catalogo) ? catalogo : Object.keys(catalogo || {}).map((k) => catalogo[k]);
  const porId = {};
  lista.forEach((sab) => { porId[String(sab.id)] = sab; });
  const malos = [];
  Object.keys(items || {}).forEach((id) => {
    const sab = porId[String(id)];
    if (!sab) return;
    const n = Number(items[id]) || 0;
    if (n <= 0) return;
    const esVasq = _esKgSab(sab), kMax = _kgMaxSab(sab), u1 = _unidSab(sab, 1), uN = _unidSab(sab, 2);
    if (esVasq) {
      const k = Number((kilos || {})[id]) || 0;
      const pp = ((pesos || {})[id] || []).map((x) => Number(x) || 0);
      if (n > CONTEO_VASQ_MAX) malos.push(sab.nombre + ": " + n + " " + uN + " no puede ser");
      else if (k > 0 && k / n > kMax) malos.push(sab.nombre + ": " + n + " " + (n === 1 ? u1 + " no puede pesar " : uN + " no pueden pesar ") + String(k).replace(".", ",") + " kg");
      else if (pp.some((x) => x > kMax)) malos.push(sab.nombre + ": un" + (u1 === "balde" ? " " : "a ") + u1 + " no puede pesar " + String(Math.max.apply(null, pp)).replace(".", ",") + " kg");
    } else if (String(sab.tipo || "v") !== "k" && n > CONTEO_UNID_MAX) malos.push(sab.nombre + ": " + n + " unidades no puede ser");
  });
  return malos.length ? "Revisá estos números, parecen un error de tipeo: " + malos.slice(0, 4).join("; ") + "." : null;
}

/** Kilos imposibles de vasquetas en un ingreso (remito, producción, devolución, transferencia): máx. 12 kg por vasqueta y, si son nuevas (remito o producción), mín. 1,5 kg. */
function _kgVasqImposible(subtipo, items, kilos, catalogo) {
  const nuevas = !subtipo || subtipo === "produccion";
  const malos = [];
  (catalogo || []).forEach((sab) => {
    const id = String(sab.id);
    if (!_esKgSab(sab)) return;
    const n = Number((items || {})[id]) || 0, k = Number((kilos || {})[id]) || 0;
    const u1 = _unidSab(sab, 1), uN = _unidSab(sab, 2), esBal = String(sab.tipo || "") === "b";
    if (n > CONTEO_VASQ_MAX) { malos.push(sab.nombre + ": " + n + " " + uN + " no puede ser"); return; }
    if (!(n > 0) || !(k > 0)) return;
    const prom = k / n;
    if (prom > _kgMaxSab(sab)) malos.push(sab.nombre + ": " + n + " " + (n === 1 ? u1 + " no puede pesar " : uN + " no pueden pesar ") + String(k).replace(".", ",") + " kg");
    else if (!esBal && nuevas && prom < 1.5) malos.push(sab.nombre + ": " + n + " vasquetas con " + String(k).replace(".", ",") + " kg pesarían " + String(Math.round(prom * 100) / 100).replace(".", ",") + " kg cada una");
  });
  return malos.length ? "Revisá los kilos, parecen un error de tipeo: " + malos.slice(0, 4).join("; ") + "." : null;
}

/** Último Conteo cámara (conteo físico) del local dentro del mes en curso, o null. Cuenta como parte del conteo inicial del mes. */
function _camaraContadaMes(local) {
  const mes = _jornadaClave(Date.now()).slice(0, 7);
  let mejor = null;
  _leerCrudo("Registros").forEach((r) => {
    if (String(r.tipo) !== "conteo" || r.anulado_ts || String(r.local || "").trim() !== String(local).trim()) return;
    const ts = Number(r.ts) || 0;
    if (_jornadaClave(ts).slice(0, 7) !== mes) return;
    if (!mejor || ts > mejor.ts) mejor = { ts: ts, empleado: r.empleado || "" };
  });
  return mejor;
}
/** (1.129.0) Reapertura del conteo inicial: supervisión habilita por 24 h el AJUSTE de la cámara y del local. Se guarda en la propiedad del script
 *  camaraDesb:<local> como JSON {hasta, mot, por, ts, inv} (el formato viejo era solo el número «hasta»). */
function _camaraDesb(local) {
  try {
    const v = PropertiesService.getScriptProperties().getProperty("camaraDesb:" + String(local).trim());
    if (!v) return null;
    if (/^\d+$/.test(String(v))) return { hasta: Number(v), mot: "", por: "", ts: 0, inv: "", rubro: "" };
    const o = JSON.parse(v);
    return o && Number(o.hasta) ? { hasta: Number(o.hasta), mot: String(o.mot || ""), por: String(o.por || ""), ts: Number(o.ts) || 0, inv: String(o.inv || ""), rubro: _normRubros(o.rubro) } : null;
  } catch (e) { return null; }
}
/** Hasta cuándo supervisión dejó ajustar la cámara de este local (el candado se cierra al terminar el ajuste). */
function _camaraDesbloqueadaHasta(local) { const d = _camaraDesb(local); return d ? d.hasta : 0; }
function _camaraRecerrar(local) {
  try { PropertiesService.getScriptProperties().deleteProperty("camaraDesb:" + String(local).trim()); } catch (e) { /* sin propiedad: nada que cerrar */ }
}
/** El Conteo cámara y el conteo suelto quedan cerrados para los responsables: ya hay un conteo inicial que cubre el mes, o la cámara ya se contó este mes (salvo que supervisión lo desbloquee). */
function _conteoSueltoBloqueado(local, empleado) {
  if (empleado && (empleado.rol === "admin" || empleado.rol === "supervisor")) return false;
  if (!_candadoActivo()) return false;
  // (1.136.0) Solicitud de conteo inicial pendiente: la cámara se vuelve a contar de cero aunque el mes ya tenga un inicial.
  if (_pedidoInicialPend(local)) return false;
  // (1.129.0) Reapertura de supervisión vigente: el responsable puede ajustar la cámara (por diferencia, con conteoParcial).
  if (_camaraDesbloqueadaHasta(local) > Date.now()) return false;
  // (1.126.0) La cámara se puede volver a contar hasta que se guarde el conteo inicial completo (cámara + local): recién ahí queda cerrada.
  return !!_coberturaMes(local);
}
const MSJ_CONTEO_SUELTO = "El conteo suelto ya no se usa: el stock de la cámara lo controla supervisión con el conteo parcial o de cierre.";

function conteo(clienteId, local, items, empleado, vencimientos, kilos, pesos, esFinal, rotulos) {
  if (empleado.rol === "colaborador") return { ok: false, error: "No tenés permiso para hacer el conteo físico." };
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  if (!items) return { ok: false, error: "Falta el conteo." };
  if (!esFinal && _conteoSueltoBloqueado(local, empleado)) return { ok: false, error: MSJ_CONTEO_SUELTO };

  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    if (clienteId) {
      const existente = _leerUltimasFilas("Registros", 500).filter((r) => r.clienteId && String(r.clienteId) === String(clienteId))[0];
      if (existente) return { ok: true, id: existente.id, repetido: true };
    }
    const items2 = {};
    Object.keys(items).forEach((id) => { items2[id] = Math.max(0, Number(items[id]) || 0); });
    // Chocolatería: vencimiento según categoría (alfajores y conitos son opcionales, el resto lo pide)
    const catalogoConteo = _leerCrudo("Sabores");
    // Lo que no se vende en el país de este local no entra al stock: se guarda en 0.
    const filaLocalConteo = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
    const paisConteo = _paisDeLocal(filaLocalConteo);
    catalogoConteo.forEach((sab) => { if (items2[String(sab.id)] !== undefined && !_saborEnPais(sab, paisConteo)) items2[String(sab.id)] = 0; });
    // (1.111.0) Rubros apagados del local: no se cuentan, quedan en 0. Sabores que el local excluyó a mano (sabores_excluidos):
    // no se ven en la pantalla del conteo, así que conservan lo que tenían en la base anterior (salvo los que el local produce).
    const apagadosConteo = _rubrosApagados(filaLocalConteo);
    const excluidosManual = filaLocalConteo ? String(filaLocalConteo.sabores_excluidos || "").split(",").map((x) => x.trim()).filter(Boolean) : [];
    const produceConteo = filaLocalConteo ? String(filaLocalConteo.produccion_sabores || "").split(",").map((x) => x.trim()).filter(Boolean) : [];
    const conservadosConteo = {};
    if (apagadosConteo.length || excluidosManual.length) {
      const stockPrevio = _leerCrudo("Stock").filter((r) => String(r.local || "").trim() === String(local).trim())[0];
      const basePrevia = stockPrevio ? _jsonObj(stockPrevio.base, {}) : {};
      catalogoConteo.forEach((sab) => {
        const id = String(sab.id);
        if (apagadosConteo.indexOf(_rubroDeSabor(sab)) !== -1) { if (items2[id] !== undefined) items2[id] = 0; return; }
        if (excluidosManual.indexOf(id) !== -1 && produceConteo.indexOf(id) === -1 && _saborEnPais(sab, paisConteo)) {
          const previo = Math.max(0, Number(basePrevia[id]) || 0);
          if (previo > 0 || items2[id] !== undefined) { items2[id] = previo; conservadosConteo[id] = true; }
        }
      });
    }
    const nombreConteo = {}, familiaConteo = {}, categoriaConteo = {};
    catalogoConteo.forEach((sab) => { nombreConteo[String(sab.id)] = sab.nombre; familiaConteo[String(sab.id)] = sab.familia || ""; categoriaConteo[String(sab.id)] = sab.categoria || ""; });
    const norm = _normalizarVencimientos(vencimientos, items2, "conteo");
    if (!norm.ok) return norm;
    const vencimientos2 = norm.vencimientos;
    // Kilos reales: en un conteo, cada vasqueta contada trae el peso total del sabor (Registros.kilos).
    const kilosConteo = {};
    Object.keys(kilos || {}).forEach((id) => { const k = Number(kilos[id]) || 0; if (k > 0 && items2[id] !== undefined) kilosConteo[id] = Math.round(k * 100) / 100; });
    if (filaLocalConteo && (_esVerdadero(filaLocalConteo.kilos_reales) === true || _kilosSoloConteo(filaLocalConteo))) {
      const conBaldes = true; // (1.137.0) también con «Kilos solo en conteos»
      const faltan = catalogoConteo.filter((sab) => (_esVasquetaSab(sab) || (conBaldes && String(sab.tipo || "") === "b")) && (items2[String(sab.id)] || 0) > 0 && !kilosConteo[String(sab.id)] && !conservadosConteo[String(sab.id)]).map((sab) => sab.nombre);
      if (faltan.length) return { ok: false, error: "Faltan los kilos totales de: " + faltan.join(", ") + "." };
    }
    const total = _totalItems(items2);
    const ts = Date.now();
    const pesosConteo = _normalizarPesosConteo(pesos, items2);
    const imposible = _conteoImposible(items2, kilosConteo, pesosConteo, _tagKR(catalogoConteo, _kgLocal(filaLocalConteo)));
    if (imposible) return { ok: false, error: imposible };

    _escribirCrudo("Registros", {
      clienteId: clienteId || "", tipo: "conteo", local: local, empleadoId: empleado.id, empleado: empleado.nombre,
      items: JSON.stringify(items2), total: total, remito: "", ts: ts, anulado_por: "", anulado_ts: "", motivo: "",
      kilos: Object.keys(kilosConteo).length ? JSON.stringify(kilosConteo) : "",
      vencimientos: Object.keys(vencimientos2).length ? JSON.stringify(vencimientos2) : "",
      pesos: Object.keys(pesosConteo).length ? JSON.stringify(pesosConteo) : "",
      rotulos: (function () { const r = _normalizarRotulosConteo(rotulos, pesosConteo); return Object.keys(r).length ? JSON.stringify(r) : ""; })(),
    });

    const sheet = _sheet("Stock");
    const filas = sheet.getDataRange().getValues();
    const headers = filas[0];
    const colLocal = headers.indexOf("local");
    let filaIdx = -1;
    for (let i = 1; i < filas.length; i++) {
      if (String(filas[i][colLocal]) === String(local)) { filaIdx = i; break; }
    }
    const fila = { local: local, base: JSON.stringify(items2), ts: ts, empleado: empleado.nombre };
    if (filaIdx === -1) {
      const destino = sheet.getLastRow() + 1;
      headers.forEach((h, i) => _escribirCeldaSinAdivinar(sheet.getRange(destino, i + 1), fila[h] !== undefined ? fila[h] : ""));
    } else {
      headers.forEach((h, i) => {
        if (fila[h] !== undefined) _escribirCeldaSinAdivinar(sheet.getRange(filaIdx + 1, i + 1), fila[h]);
      });
    }
    _invalidarCacheDatos(local);
    _camaraRecerrar(local);
    return { ok: true, ts: ts };
  } finally {
    lock.releaseLock();
  }
}

/** Conteo físico PARCIAL (solo un rubro): deja el stock de los sabores de ESE rubro en lo contado sin tocar nada
 *  más. No pisa la hoja Stock ni el último conteo del local: se guarda UN movimiento tipo "cambio" (mismo que el cambio de sabor,
 *  que ya suman todos los cálculos de stock y kilos) con subtipo "conteo_parcial" e items firmados = contado − stock actual
 *  de cada sabor. Así los demás rubros, sus vencimientos y lo que se movió mientras se contaba quedan intactos; lo que sobre
 *  en chocolatería queda «sin fecha» y lo que falte sale por FEFO. No cuenta como consumo. En locales con kilos reales las
 *  vasquetas llevan sus kilos totales (`kilos`) y la diferencia de kilos (`kilosDelta`, calculada por el cliente). */
function conteoParcial(clienteId, local, rubro, items, empleado, kilos, kilosDelta, pesos, rotulos, reapertura) {
  if (empleado.rol === "colaborador") return { ok: false, error: "No tenés permiso para hacer el conteo físico." };
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  rubro = String(rubro || "");
  if (RUBROS_LOCAL.indexOf(rubro) === -1) return { ok: false, error: "Elegí el rubro que vas a contar." };
  if (!items || typeof items !== "object") return { ok: false, error: "Falta el conteo." };
  if (_conteoSueltoBloqueado(local, empleado)) return { ok: false, error: MSJ_CONTEO_SUELTO };
  const filaLocal = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
  if (filaLocal && _rubrosApagados(filaLocal).indexOf(rubro) !== -1) return { ok: false, error: "Este local no lleva ese rubro." };
  if (!_soloSupervision(empleado) && _rubrosCerrados(local).indexOf(rubro) !== -1) return { ok: false, error: "El conteo de este rubro ya se cerró (guardado definitivo). Lo reabre supervisión." };
  if (reapertura === true) { // (1.146.0) reapertura de un solo rubro: solo esos rubros
    const dRea = _camaraDesb(local);
    if (dRea && dRea.hasta > Date.now() && dRea.rubro && _listaRubros(dRea.rubro).indexOf(rubro) === -1) return { ok: false, error: "Esta reapertura es solo de " + _txtRubro(dRea.rubro) + "." };
  }
  const pais = _paisDeLocal(filaLocal);
  const catalogo = _leerCrudo("Sabores");
  const deRubro = {};
  catalogo.forEach((sab) => { if (_rubroDeSabor(sab) === rubro && _saborEnPais(sab, pais)) deRubro[String(sab.id)] = sab; });
  const contados = {};
  let malos = false;
  Object.keys(items).forEach((id) => {
    if (!deRubro[String(id)]) return; // lo que no es de este rubro (o de este país) no se toca
    const n = Number(items[id]);
    if (!isFinite(n) || n < 0 || Math.floor(n) !== n) { malos = true; return; }
    contados[String(id)] = n;
  });
  if (malos) return { ok: false, error: "Las cantidades tienen que ser números enteros, 0 o más." };
  if (!Object.keys(contados).length) return { ok: false, error: "No hay nada para guardar en ese rubro." };
  const kilosReales = !!filaLocal && _esVerdadero(filaLocal.kilos_reales) === true;
  const imposibleP = _conteoImposible(contados, kilos, _normalizarPesosConteo(pesos, contados), _tagKR(Object.keys(deRubro).map((k) => deRubro[k]), _kgLocal(filaLocal)));
  if (imposibleP) return { ok: false, error: imposibleP };
  const esKg = (sab) => _esVasquetaSab(sab) || (kilosReales && String(sab.tipo || "") === "b");
  const kilosDeltaOk = {};
  const soloConteoK = _kilosSoloConteo(filaLocal);
  if (soloConteoK) { // (1.135.0) Kilos solo en conteos: se guardan los kilos contados (absolutos, como registro) de las vasquetas contadas
    const faltanK = Object.keys(contados).filter((id) => _esVqOBalde(deRubro[id]) && contados[id] > 0 && !(Number((kilos || {})[id]) > 0)).map((id) => deRubro[id].nombre);
    if (faltanK.length) return { ok: false, error: "Faltan los kilos totales de: " + faltanK.join(", ") + "." };
    Object.keys(contados).forEach((id) => { const k = Math.round((Number((kilos || {})[id]) || 0) * 100) / 100; if (_esVqOBalde(deRubro[id]) && contados[id] > 0 && k > 0) kilosDeltaOk[id] = k; });
  }
  if (kilosReales) {
    const faltan = Object.keys(contados).filter((id) => esKg(deRubro[id]) && contados[id] > 0 && !(Number((kilos || {})[id]) > 0)).map((id) => deRubro[id].nombre);
    if (faltan.length) return { ok: false, error: "Faltan los kilos totales de: " + faltan.join(", ") + "." };
    Object.keys(contados).forEach((id) => {
      if (!esKg(deRubro[id])) return;
      const d = Math.round((Number((kilosDelta || {})[id]) || 0) * 100) / 100;
      if (isFinite(d) && d !== 0) kilosDeltaOk[id] = d;
    });
  }
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    if (clienteId) {
      const existente = _leerUltimasFilas("Registros", 500).filter((r) => r.clienteId && String(r.clienteId) === String(clienteId))[0];
      if (existente) return { ok: true, id: existente.id, repetido: true };
    }
    const esReab = reapertura === true && _camaraDesbloqueadaHasta(local) > Date.now(); // (1.129.0) ajuste de una reapertura: queda marcado en el motivo
    const stock = _stockActualLocal(local);
    const deltas = {};
    Object.keys(contados).forEach((id) => { const d = contados[id] - (Number(stock[id]) || 0); if (d !== 0) deltas[id] = d; });
    if (!Object.keys(deltas).length && !Object.keys(kilosDeltaOk).length) return { ok: true, sinCambios: true };
    const total = Object.keys(deltas).reduce((a, id) => a + Math.abs(deltas[id]), 0);
    const ts = Date.now();
    const pesosParcial = {}; const pesosOk = _normalizarPesosConteo(pesos, contados);
    Object.keys(pesosOk).forEach((id) => { if (deltas[id] !== undefined) pesosParcial[id] = pesosOk[id]; });
    const r = _escribirCrudo("Registros", {
      clienteId: clienteId || "", tipo: "cambio", local: local, empleadoId: empleado.id, empleado: empleado.nombre,
      items: JSON.stringify(deltas), total: total, remito: "", ts: ts, anulado_por: "", anulado_ts: "", motivo: esReab ? "Reconteo por reapertura: " + _camaraDesb(local).mot : "Conteo parcial: " + rubro,
      foto_remito: "", subtipo: "conteo_parcial", kilos: Object.keys(kilosDeltaOk).length ? JSON.stringify(kilosDeltaOk) : "", vencimientos: "", pesos: Object.keys(pesosParcial).length ? JSON.stringify(pesosParcial) : "",
      rotulos: (function () { const r = _normalizarRotulosConteo(rotulos, pesosParcial); return Object.keys(r).length ? JSON.stringify(r) : ""; })(),
    });
    _auditar("conteo_parcial", empleado.id, empleado.nombre, local + ": conteo parcial de " + rubro + " (" + Object.keys(contados).length + " sabores contados, " + Object.keys(deltas).length + " cambian)");
    _invalidarCacheDatos(local);
    return { ok: true, id: r.id, ts: ts, cambios: Object.keys(deltas).length };
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================
   INVENTARIO DEL LOCAL (lo que hay fuera de la cámara)
   Hoja Inventarios (se crea sola la primera vez). Cada fila es una foto: lo contado en el local (items), la cámara en ese
   momento (camara: {id:{u: unidades, k: kilos|null, ap: 1 si los kilos son aproximados}}), los precios de lista y el valor.
   NO toca el stock ni cuenta como consumo: el stock de la cámara sigue siendo el de LogiStock.
   Vasquetas y tipo k (Crumble/Granella) se cuentan en kilos (hasta 2 decimales); el resto, en unidades enteras.
============================================================ */

const COLUMNAS_INVENTARIOS = ["id", "clienteId", "local", "ts", "fecha", "empleadoId", "empleado", "items", "camara", "precios", "valor_total", "aprox", "cambios", "camara_ts", "fuera_jornada", "tipo", "pedido_id", "items_original", "desbloqueado_hasta", "desbloqueo", "visible_resp_ts", "visible_resp_por", "rubro", "desbloqueo_rubro"];

/** Desde el 01/12/2026 00:00 (Argentina) el Conteo inicial (ex «Stock definitivo») queda FIJO: no se corrige. Lo guardado antes era de práctica y se puede seguir corrigiendo. */
const CONTEO_INICIAL_FIJO_DESDE = Date.parse("2026-12-01T00:00:00-03:00");
/** Jornada (día comercial) de un momento: corta a las 04:00, hora de Argentina. */
function _jornadaClave(ts) { return Utilities.formatDate(new Date(Number(ts) - 4 * 3600 * 1000), "America/Argentina/Buenos_Aires", "yyyy-MM-dd"); }

/** (1.129.1) Quién y cuándo habilitó (reabrió) por última vez ese conteo: lo guarda el log de desbloqueos con la marca rea. */
function _habilitoDe(r) { const x = _jsonObj(r.desbloqueo, []).filter((l) => l && l.rea).slice(-1)[0]; return x ? { q: String(x.q || ""), mot: String(x.mot || ""), ts: Number(x.ts) || 0 } : null; }

function _hojaInventarios() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName("Inventarios");
  if (!sh) {
    sh = ss.insertSheet("Inventarios");
    sh.getRange(1, 1, 1, COLUMNAS_INVENTARIOS.length).setValues([COLUMNAS_INVENTARIOS]).setFontWeight("bold").setBackground("#2A1E17").setFontColor("#FFFFFF");
    sh.setFrozenRows(1);
  } else {
    // Hoja que ya existe: suma sola las columnas nuevas que falten (así no hay que agregarlas a mano).
    const lastCol = Math.max(1, sh.getLastColumn());
    const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map((h) => String(h));
    const faltan = COLUMNAS_INVENTARIOS.filter((c) => headers.indexOf(c) === -1);
    if (faltan.length) {
      sh.getRange(1, lastCol + 1, 1, faltan.length).setValues([faltan]).setFontWeight("bold").setBackground("#2A1E17").setFontColor("#FFFFFF");
      if (HOJAS_CACHE["Inventarios"]) _invalidarHojaCache("Inventarios");
    }
  }
  return sh;
}

/** Primer mediodía (12:00, Argentina) posterior a un momento: a esa hora el conteo de cierre se muestra solo al responsable. */
function _liberaCierreTs(ts) {
  ts = Number(ts) || 0;
  const dia = Math.floor((ts - 3 * 3600 * 1000) / 86400000);
  let noon = dia * 86400000 + 15 * 3600 * 1000;
  if (noon <= ts) noon += 86400000;
  return noon;
}

const VISIBLE_RESP_MS = 3600000; // cuánto dura un conteo mostrado al responsable (1 hora)
/** ¿Lo ve el responsable de local? Inicial siempre; cierre desde las 12:00 o cuando supervisión lo libera; parcial solo si supervisión lo libera. Supervisión y los locales con ver_diferencias=SI ven todo. */
function _visibleParaResponsable(r, verTodo) {
  if (verTodo) return true;
  const tipo = String(r.tipo);
  if (tipo !== "parcial" && tipo !== "final") return true;
  const vts = Number(r.visible_resp_ts) || 0;
  if (vts > 0 && Date.now() < vts + VISIBLE_RESP_MS) return true; // lo muestra supervisión: dura 1 hora y se oculta solo
  return tipo === "final" && Date.now() >= _liberaCierreTs(r.ts);
}

function _jsonObj(texto, porDefecto) {
  try { const v = JSON.parse(String(texto || "")); return v && typeof v === "object" ? v : porDefecto; } catch (e) { return porDefecto; }
}

/** ¿Este sabor se cuenta en kilos? Vasquetas (tipo v), Crumble/Granella (tipo k), Geladot (gramos) y, con kilos reales, baldes (el catálogo se marca con _tagKR). */
function _invEsKg(sab) {
  return String(sab.tipo || "v") === "k" || String(sab.tipo || "") === "g" || _esVasquetaSab(sab) || _esBaldeKg(sab);
}

/** Valida y normaliza un valor contado: kilos con hasta 2 decimales, unidades enteras. null si es inválido. */
function _invNormalizar(sab, valor) {
  const n = Number(valor);
  if (!isFinite(n) || n < 0) return null;
  if (_invEsKg(sab)) { const r = Math.round(n * 100) / 100; return r > 5000 ? null : r; }
  if (Math.floor(n) !== n || n > 1000000) return null;
  return n;
}

/** Valor en pesos: (cámara + local) × precio de lista. Kilos para vasquetas/kilos, unidades para el resto. */
function _invValor(items, camara, precios, catalogoPorId) {
  let total = 0;
  const ids = {};
  Object.keys(items || {}).forEach((id) => { ids[id] = 1; });
  Object.keys(camara || {}).forEach((id) => { ids[id] = 1; });
  Object.keys(ids).forEach((id) => {
    const pr = Number((precios || {})[id]) || 0, sab = catalogoPorId[id];
    if (!pr || !sab) return;
    const cam = (camara || {})[id] || {}, local = Number((items || {})[id]) || 0;
    const qty = _invEsKg(sab) ? (Number(cam.k) || 0) + local : (Number(cam.u) || 0) + local;
    // Geladot: cam.k y el conteo del local están en KILOS (g/1000) y el precio de lista es por CAJA de 2.500 g → kilos × 1000 ÷ 2500 × precio.
    const f = String(sab.tipo || "") === "g" ? 1000 / 2500 : 1;
    total += qty * f * pr;
  });
  return Math.round(total);
}

function _invVerValor(filaLocal, empleado) {
  return !!filaLocal && _paisDeLocal(filaLocal) === PAIS_DEFECTO && _ve_valorizado(_esVerdadero(filaLocal.stock_valorizado) === true, empleado);
}

function _inventarioPublico(r, verValor) {
  return {
    id: r.id, ts: Number(r.ts) || 0, fecha: String(r.fecha || ""), local: r.local, empleado: r.empleado,
    items: _jsonObj(r.items, {}), camara: _jsonObj(r.camara, {}), aprox: _esVerdadero(r.aprox) === true,
    cambios: _jsonObj(r.cambios, []),
    camara_ts: Number(r.camara_ts) || 0, fuera_jornada: _esVerdadero(r.fuera_jornada) === true,
    tipo: String(r.tipo) === "parcial" ? "parcial" : String(r.tipo) === "final" ? "final" : "inicial",
    rubro: String(r.rubro || ""), desbloqueo_rubro: String(r.desbloqueo_rubro || ""), habilito: _habilitoDe(r),
    desbloqueado_hasta: Number(r.desbloqueado_hasta) || 0,
    visible_resp_ts: Number(r.visible_resp_ts) || 0,
    visible_hasta: (Number(r.visible_resp_ts) || 0) > 0 ? (Number(r.visible_resp_ts) || 0) + VISIBLE_RESP_MS : 0,
    libera_ts: String(r.tipo) === "final" ? _liberaCierreTs(r.ts) : 0,
    con_original: !!r.items_original,
    fijo: !((Number(r.desbloqueado_hasta) || 0) > Date.now()),
    precios: verValor ? _jsonObj(r.precios, null) : null,
    valor_total: verValor && r.valor_total !== "" && r.valor_total !== undefined ? Number(r.valor_total) || 0 : null,
  };
}

function _invPermiso(empleado, local) {
  if (empleado.rol === "colaborador") return "No tenés permiso para hacer el inventario del local.";
  if (!local) return "Falta el local.";
  if (!_puedeVerLocal(empleado, local)) return "No tenés acceso a ese local.";
  return "";
}

/** Guarda un inventario. items: {idSabor: lo contado en el local}; camaraKg: {idSabor: {k: kilos, ap: 1 si son aproximados}} (lo calcula el cliente con lo que ve). */
/** Guarda un inventario. Si es el CONTEO DE CIERRE (cierre del mes), además deja el stock de la cámara igual a lo contado: ese conteo
 *  es el inicial del mes que viene y el mes arranca con ese arrastre. Se aplica DESPUÉS de soltar el candado (conteo() toma el suyo). */
function guardarInventario(clienteId, local, items, camaraKg, empleado, pedidoId, camaraContada) {
  if (!pedidoId && empleado && empleado.rol !== "admin" && empleado.rol !== "supervisor" && _candadoActivo()) {
    const cob = _coberturaMes(local);
    if (cob) {
      let pi = null; try { pi = _pedidoPendiente(local); } catch (e) { pi = null; } // (1.110.0) una solicitud de inicial de supervisión habilita el conteo aunque ya hubiera uno
      if (!(pi && _tipoPedido(pi.tipo) === "inicial")) return { ok: false, error: cob.tipo === "final" ? "Este mes arranca con el conteo de cierre del mes anterior: no hace falta hacer un conteo inicial." : "Este mes ya tiene su conteo inicial: no se hace otro." };
    }
  }
  const r = _guardarInventarioInterno(clienteId, local, items, camaraKg, empleado, pedidoId, camaraContada);
  if (r && r.ok && r._final) {
    const c = conteo("final-" + r.inventario.id, local, r._final.items, empleado, null, r._final.kilos, null, true);
    if (c && c.ok) r.stockAplicado = true; else r.avisoStock = (c && c.error) || "No se pudo dejar el stock de la cámara igual al conteo de cierre.";
    Reflect.deleteProperty(r, "_final");
  } else if (r && r._final) {
    Reflect.deleteProperty(r, "_final");
  }
  return r;
}

/** Stock de la cámara que deja un conteo de cierre: lo contado en la cámara; lo que no se contó queda en 0 (se contó desde cero). */
function _armarStockFinal(catalogo, camara) {
  const items = {}, kilos = {};
  Object.keys(catalogo).forEach((id) => {
    const c = camara[id];
    items[id] = c ? Math.max(0, Math.round(Number(c.u) || 0)) : 0;
    if (c && Number(c.k) > 0) kilos[id] = Number(c.k);
  });
  return { items: items, kilos: kilos };
}

function _guardarInventarioInterno(clienteId, local, items, camaraKg, empleado, pedidoId, camaraContada) {
  const err = _invPermiso(empleado, local);
  if (err) return { ok: false, error: err };
  if (!items || typeof items !== "object") return { ok: false, error: "Falta el inventario." };
  _hojaInventarios();
  const filaLocal = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
  if (!filaLocal) return { ok: false, error: "No se encontró ese local." };
  const pais = _paisDeLocal(filaLocal);
  const catalogo = {};
  _tagKR(_leerCrudo("Sabores"), _kgLocal(filaLocal)).forEach((s) => { if (_saborEnPais(s, pais)) catalogo[String(s.id)] = s; });
  const errRubroInv = _errorRubroItems(local, items); // (1.111.0)
  if (errRubroInv) return { ok: false, error: errRubroInv };
  const contados = {};
  let malos = false;
  const imposiblesLocal = [];
  Object.keys(items).forEach((id) => {
    const sab = catalogo[String(id)];
    if (!sab) return;
    const n = _invNormalizar(sab, items[id]);
    if (n === null) { malos = true; return; }
    if (n > 0) contados[String(id)] = n;
    if (n > CONTEO_LOCAL_KG_MAX && _esKgSab(sab)) imposiblesLocal.push(sab.nombre + ": " + String(n).replace(".", ",") + " kg");
  });
  if (malos) return { ok: false, error: "Hay cantidades inválidas: los kilos de vasqueta pueden tener decimales; el resto va en unidades enteras." };
  if (imposiblesLocal.length) return { ok: false, error: "Revisá los kilos del local, parecen un error de tipeo: " + imposiblesLocal.slice(0, 4).join("; ") + "." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    if (clienteId) {
      const existente = _leerUltimasFilas("Inventarios", 50).filter((r) => r.clienteId && String(r.clienteId) === String(clienteId))[0];
      if (existente) return { ok: true, repetido: true, inventario: _inventarioPublico(existente, _invVerValor(filaLocal, empleado)) };
    }
    // Si hay un pedido de Conteo parcial pendiente de este local y se lo manda, este guardado ES ese conteo parcial.
    let pedidoFila = null;
    if (pedidoId) {
      pedidoFila = _hojaPedidosConteo() && _leerCrudo("PedidosConteo").filter((q) => String(q.id) === String(pedidoId) && String(q.local).trim() === String(local).trim() && String(q.estado) === "pendiente")[0];
      if (!pedidoFila) return { ok: false, error: "Ese pedido de conteo ya no está pendiente." };
    }
    // (1.113.0) Parcial de un solo rubro: lo contado (local y cámara) tiene que ser solo de ese rubro.
    const rubroPedido = pedidoFila ? _normRubros(pedidoFila.rubro) : "";
    if (rubroPedido) {
      const fuera = [];
      const fueraDeRubro = (id, n) => { const sb = catalogo[String(id)]; if (sb && n > 0 && !_rubroEnLista(sb, rubroPedido)) fuera.push(sb.nombre); };
      Object.keys(items).forEach((id) => fueraDeRubro(id, Number(items[id]) || 0));
      Object.keys(camaraContada || {}).forEach((id) => { const d = camaraContada[id] || {}; fueraDeRubro(id, (Number(d.u) || 0) + (Number(d.k) || 0)); });
      if (fuera.length) return { ok: false, error: "Esta solicitud es solo de " + _txtRubro(rubroPedido) + ". Sacá de la carga: " + fuera.slice(0, 5).join(", ") + "." };
    }
    const stock = _stockActualLocal(local, true); // solo la cámara: el local ya viene en `items`
    const camara = {};
    const aMirar = {};
    Object.keys(stock).forEach((id) => { if ((Number(stock[id]) || 0) > 0) aMirar[id] = 1; });
    Object.keys(contados).forEach((id) => { aMirar[id] = 1; });
    let aprox = false;
    // Conteo parcial: la cámara es la que CONTÓ el responsable (a ciegas), no el stock del sistema. No se toca el stock de trabajo.
    const imposibleCam = [];
    if (pedidoFila && camaraContada && typeof camaraContada === "object") {
      Object.keys(camaraContada).forEach((id) => {
        const sab = catalogo[id]; if (!sab) return;
        const d = camaraContada[id] || {};
        const u = Math.max(0, Math.round(Number(d.u) || 0));
        const c = { u: u };
        if (_invEsKg(sab)) { const k = Number(d.k); c.k = isFinite(k) && k >= 0 && k <= 100000 ? Math.round(k * 100) / 100 : 0; }
        if (c.k > 0 && u > 0 && (String(sab.tipo || "v") === "v" || _esBaldeKg(sab)) && c.k / u > _kgMaxSab(sab)) { imposibleCam.push(sab.nombre + ": " + u + " " + (u === 1 ? _unidSab(sab, 1) + " no puede pesar " : _unidSab(sab, 2) + " no pueden pesar ") + String(c.k).replace(".", ",") + " kg"); }
        if (u > 0 || (c.k || 0) > 0) camara[id] = c;
      });
      Object.keys(aMirar).forEach((k) => { delete aMirar[k]; });
    }
    if (imposibleCam.length) return { ok: false, error: "Revisá los kilos de la cámara, parecen un error de tipeo: " + imposibleCam.slice(0, 4).join("; ") + "." };
    Object.keys(aMirar).forEach((id) => {
      const sab = catalogo[id];
      if (!sab) return;
      const u = Math.max(0, Number(stock[id]) || 0);
      const c = { u: u };
      if (_invEsKg(sab)) {
        const dato = (camaraKg || {})[id] || {};
        const k = Number(dato.k);
        c.k = isFinite(k) && k >= 0 && k <= 100000 ? Math.round(k * 100) / 100 : 0;
        if (dato.ap) { c.ap = 1; if (u > 0) aprox = true; }
      }
      if (u > 0 || contados[id]) camara[id] = c;
    });
    let precios = {};
    const pr = _invVerValor(filaLocal, empleado) ? preciosStock(local, empleado) : null;
    if (pr && pr.ok) precios = pr.precios || {};
    const valor = Object.keys(precios).length ? _invValor(contados, camara, precios, catalogo) : "";
    const ts = Date.now();
    const fecha = Utilities.formatDate(new Date(ts - 4 * 3600 * 1000), "America/Argentina/Buenos_Aires", "yyyy-MM-dd");
    // Cada parte lleva su hora: la cámara es la del último conteo físico; el local, la de este guardado. Si el cierre cruza el corte de jornada (04:00) queda marcado para supervisión.
    const camaraTs = Number(((_datosSinCache(local) || {}).stock || {}).ts) || 0;
    const fueraJornada = camaraTs > 0 && _jornadaClave(camaraTs) !== _jornadaClave(ts);
    const r = _escribirCrudo("Inventarios", {
      clienteId: clienteId || "", local: local, ts: ts, fecha: fecha, empleadoId: empleado.id, empleado: empleado.nombre,
      items: JSON.stringify(contados), camara: JSON.stringify(camara), precios: Object.keys(precios).length ? JSON.stringify(precios) : "",
      valor_total: valor, aprox: aprox ? "SI" : "NO", cambios: "[]",
      camara_ts: camaraTs || "", fuera_jornada: fueraJornada ? "SI" : "NO",
      tipo: pedidoFila ? (String(pedidoFila.tipo) === "final" ? "final" : "parcial") : "inicial", pedido_id: pedidoFila ? pedidoFila.id : "",
      rubro: rubroPedido,
    });
    _invalidarCacheDatos(local); // (1.132.0) el local de chocolatería suma al stock
        if (pedidoFila) _actualizarCrudo("PedidosConteo", pedidoFila.id, { estado: "hecho", inventario_id: r.id, hecho_ts: ts, hecho_por: empleado.nombre });
    else { try { const pi = _pedidoPendiente(local); if (pi && _tipoPedido(pi.tipo) === "inicial") _actualizarCrudo("PedidosConteo", pi.id, { estado: "hecho", inventario_id: r.id, hecho_ts: ts, hecho_por: empleado.nombre }); } catch (e) { /* cerrar la solicitud no debe tumbar el guardado */ } }
    _auditar(pedidoFila ? (String(pedidoFila.tipo) === "final" ? "conteo_final_inventario" : "conteo_parcial_inventario") : "guardar_inventario", empleado.id, empleado.nombre, local + ": " + (pedidoFila ? "conteo " + (String(pedidoFila.tipo) === "final" ? "de cierre del mes" : "parcial" + (rubroPedido ? " de " + _txtRubro(rubroPedido) : "")) + " pedido por supervisión" : "inventario del local") + " (" + Object.keys(contados).length + " productos con algo en el local)");
    const _pub = {ok: true, _final: (pedidoFila && String(pedidoFila.tipo) === "final") ? _armarStockFinal(catalogo, camara) : null, inventario: _inventarioPublico({ id: r.id, ts: ts, fecha: fecha, local: local, empleado: empleado.nombre, camara_ts: camaraTs, fuera_jornada: fueraJornada ? "SI" : "NO", tipo: pedidoFila ? (String(pedidoFila.tipo) === "final" ? "final" : "parcial") : "inicial", rubro: rubroPedido, items: JSON.stringify(contados), camara: JSON.stringify(camara), precios: Object.keys(precios).length ? JSON.stringify(precios) : "", valor_total: valor, aprox: aprox ? "SI" : "NO", cambios: "[]" }, _invVerValor(filaLocal, empleado)) };
    if (!_soloSupervision(empleado) && (_pub.inventario.tipo === "parcial" || _pub.inventario.tipo === "final") && !_esVerdadero(filaLocal && filaLocal.ver_diferencias)) _pub.inventario = { id: _pub.inventario.id, ts: _pub.inventario.ts, local: _pub.inventario.local, tipo: _pub.inventario.tipo, rubro: rubroPedido, oculto: true };
    return _pub;
  } finally {
    lock.releaseLock();
  }
}

/** Corrige UN producto de un inventario ya guardado. Pide motivo y deja registrado qué había, qué quedó, quién y cuándo. */
function corregirInventario(local, inventarioId, saborId, valor, motivo, empleado) {
  const err = _invPermiso(empleado, local);
  if (err) return { ok: false, error: err };
  motivo = String(motivo || "").trim().slice(0, 200);
  if (motivo.length < 3) return { ok: false, error: "Escribí el motivo de la corrección." };
  _hojaInventarios();
  const filaLocal = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
  const pais = _paisDeLocal(filaLocal);
  const catalogo = {};
  _tagKR(_leerCrudo("Sabores"), _kgLocal(filaLocal)).forEach((s) => { if (_saborEnPais(s, pais)) catalogo[String(s.id)] = s; });
  const sab = catalogo[String(saborId)];
  if (!sab) return { ok: false, error: "No se encontró ese producto." };
  const nuevo = _invNormalizar(sab, valor);
  if (nuevo === null) return { ok: false, error: _invEsKg(sab) ? "Escribí los kilos (puede tener decimales)." : "Escribí una cantidad entera." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const fila = _leerCrudo("Inventarios").filter((r) => String(r.id) === String(inventarioId))[0];
    if (!fila || String(fila.local).trim() !== String(local).trim()) return { ok: false, error: "No se encontró ese inventario." };
    if (!_soloSupervision(empleado) && !_visibleParaResponsable(fila, _esVerdadero(filaLocal && filaLocal.ver_diferencias) === true)) return { ok: false, error: "No se encontró ese inventario." };
    const desbloqueado = (Number(fila.desbloqueado_hasta) || 0) > Date.now();
    if (!desbloqueado) return { ok: false, error: "El conteo tiene candado: no se puede corregir. Supervisión lo desbloquea con su PIN y un motivo; después de guardar una corrección vuelve a cerrarse." };
    // (1.113.0) Reconteo habilitado para un solo rubro: solo se pueden corregir productos de ese rubro. El candado sigue abierto (hasta que vence) para recontar el rubro entero.
    const rubroHab = _normRubros(fila.desbloqueo_rubro);
    const rubroDelProducto = _rubroDeSabor(sab);
    if (rubroHab && !_rubroEnLista(sab, rubroHab)) return { ok: false, error: "El reconteo está habilitado solo para " + _txtRubro(rubroHab) + ". " + sab.nombre + " es de " + _txtRubro(rubroDelProducto) + "." };
    const items = _jsonObj(fila.items, {}), camara = _jsonObj(fila.camara, {}), cambios = _jsonObj(fila.cambios, []);
    const antes = Number(items[String(saborId)]) || 0;
    if (antes === nuevo) return { ok: true, sinCambios: true, inventario: _inventarioPublico(fila, _invVerValor(filaLocal, empleado)) };
    if (nuevo > 0) items[String(saborId)] = nuevo; else delete items[String(saborId)];
    // La corrección del admin no deja marca visible (ni «corregido por» ni el original): queda solo en Auditoría. La de un supervisor sí.
    const logDesb = _jsonObj(fila.desbloqueo, []);
    const recId = logDesb.length ? Number(logDesb[logDesb.length - 1].ts) || 0 : 0; // (1.113.0) a qué habilitación de reconteo pertenece esta corrección
    if (empleado.rol !== "admin") cambios.push({ ts: Date.now(), q: empleado.nombre, r: empleado.rol, s: String(saborId), antes: antes, despues: nuevo, mot: motivo, rb: rubroDelProducto, rec: recId });
    const precios = _jsonObj(fila.precios, null);
    const valorTotal = precios && Object.keys(precios).length ? _invValor(items, camara, precios, catalogo) : (fila.valor_total === undefined ? "" : fila.valor_total);
    // La primera corrección de un conteo desbloqueado guarda la versión original: queda al lado, no se pisa.
    const cambiosFila = { items: JSON.stringify(items), cambios: JSON.stringify(cambios), valor_total: valorTotal };
    if (!rubroHab) cambiosFila.desbloqueado_hasta = 0; // una corrección y el candado vuelve a cerrarse (con un rubro habilitado queda abierto hasta que vence)
    if (!fila.items_original && empleado.rol !== "admin") cambiosFila.items_original = String(fila.items || "{}");
    _actualizarCrudo("Inventarios", fila.id, cambiosFila);
    _invalidarCacheDatos(local); // (1.132.0) el local de chocolatería suma al stock: datos() se rearma con el número corregido
    _auditar("corregir_inventario", empleado.id, empleado.nombre, local + ": inventario " + fila.id + ", " + sab.nombre + " " + antes + " → " + nuevo + " (" + motivo + ")");
    const publica = _inventarioPublico(Object.assign({}, fila, { desbloqueado_hasta: rubroHab ? fila.desbloqueado_hasta : 0, items: JSON.stringify(items), cambios: JSON.stringify(cambios), valor_total: valorTotal, items_original: fila.items_original || String(fila.items || "{}") }), _invVerValor(filaLocal, empleado));
    return { ok: true, inventario: publica };
  } finally {
    lock.releaseLock();
  }
}

/** (1.129.0) Ajuste del LOCAL en una reapertura: carga o corrige VARIOS productos de un inventario ya guardado de una vez (también productos que no estaban
 *  cargados). El conteo original se conserva en items_original y cada cambio queda con antes/después, quién, cuándo y motivo. `valores`: {idSabor: lo contado}.
 *  Con `cerrar` el candado vuelve a cerrarse al guardar. Solo vale con el conteo desbloqueado por una reapertura de supervisión. */
function corregirInventarioLote(local, inventarioId, valores, motivo, cerrar, empleado) {
  const err = _invPermiso(empleado, local);
  if (err) return { ok: false, error: err };
  motivo = String(motivo || "").trim().slice(0, 200);
  if (!valores || typeof valores !== "object") return { ok: false, error: "Faltan los valores." };
  _hojaInventarios();
  const filaLocal = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
  const pais = _paisDeLocal(filaLocal);
  const sabs = _leerCrudo("Sabores"), excl = filaLocal ? _excluidosDelLocal(filaLocal, sabs) : [];
  const catalogo = {};
  _tagKR(sabs, _kgLocal(filaLocal)).forEach((s) => { if (_saborEnPais(s, pais) && excl.indexOf(String(s.id)) === -1) catalogo[String(s.id)] = s; });
  const nuevos = {}, malos = [], imposibles = [];
  Object.keys(valores).forEach((id) => {
    const sab = catalogo[String(id)];
    if (!sab) { malos.push(String(id)); return; }
    const n = _invNormalizar(sab, valores[id]);
    if (n === null) { malos.push(sab.nombre); return; }
    if (n > CONTEO_LOCAL_KG_MAX && _esKgSab(sab)) imposibles.push(sab.nombre + ": " + String(n).replace(".", ",") + " kg");
    nuevos[String(id)] = n;
  });
  if (malos.length) return { ok: false, error: "Hay productos o valores inválidos: " + malos.slice(0, 4).join(", ") + "." };
  if (imposibles.length) return { ok: false, error: "Números imposibles en el local (más de " + CONTEO_LOCAL_KG_MAX + " kg): " + imposibles.join(", ") + "." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const fila = _leerCrudo("Inventarios").filter((r) => String(r.id) === String(inventarioId))[0];
    if (!fila || String(fila.local).trim() !== String(local).trim()) return { ok: false, error: "No se encontró ese inventario." };
    const log = _jsonObj(fila.desbloqueo, []), ult = log.length ? log[log.length - 1] : null;
    if (!((Number(fila.desbloqueado_hasta) || 0) > Date.now()) || !(ult && ult.rea)) return { ok: false, error: "El conteo tiene candado: supervisión lo reabre con su PIN y un motivo." };
    const rubReab = _normRubros(ult.rubro); // (1.146.0) reapertura de un solo rubro
    if (rubReab) {
      const fuera = Object.keys(nuevos).filter((id) => !_rubroEnLista(catalogo[id], rubReab)).map((id) => catalogo[id].nombre);
      if (fuera.length) return { ok: false, error: "Esta reapertura es solo de " + _txtRubro(rubReab) + ": " + fuera.slice(0, 4).join(", ") + " no se puede tocar." };
    }
    if (motivo.length < 3) motivo = "Reconteo por reapertura: " + String(ult.mot || "").trim();
    const items = _jsonObj(fila.items, {}), cambios = _jsonObj(fila.cambios, []), camara = _jsonObj(fila.camara, {});
    const ahora = Date.now(), recId = Number(ult.ts) || 0;
    let n = 0;
    Object.keys(nuevos).forEach((id) => {
      const antes = Number(items[id]) || 0, despues = nuevos[id];
      if (antes === despues) return;
      if (despues > 0) items[id] = despues; else delete items[id];
      cambios.push({ ts: ahora, q: empleado.nombre, r: empleado.rol, s: id, antes: antes, despues: despues, mot: motivo, rb: _rubroDeSabor(catalogo[id]), rec: recId, rea: 1 });
      n++;
    });
    const precios = _jsonObj(fila.precios, null);
    const valorTotal = precios && Object.keys(precios).length ? _invValor(items, camara, precios, catalogo) : (fila.valor_total === undefined ? "" : fila.valor_total);
    const cambiosFila = { items: JSON.stringify(items), cambios: JSON.stringify(cambios), valor_total: valorTotal };
    if (!fila.items_original) cambiosFila.items_original = String(fila.items || "{}"); // el conteo inicial original no se pierde
    if (cerrar === true) cambiosFila.desbloqueado_hasta = 0;
    if (n || cambiosFila.items_original) _actualizarCrudo("Inventarios", fila.id, cambiosFila);
    _auditar("corregir_inventario", empleado.id, empleado.nombre, local + ": reconteo del local, inventario " + fila.id + ", " + n + " productos cambian (" + motivo + ")");
    _invalidarCacheDatos(local);
    const publica = _inventarioPublico(Object.assign({}, fila, { desbloqueado_hasta: cerrar === true ? 0 : fila.desbloqueado_hasta, items: JSON.stringify(items), cambios: JSON.stringify(cambios), valor_total: valorTotal, items_original: fila.items_original || String(fila.items || "{}") }), _invVerValor(filaLocal, empleado));
    return { ok: true, cambios: n, sinCambios: n === 0, inventario: publica };
  } finally {
    lock.releaseLock();
  }
}

/** Últimos inventarios guardados de un local (los precios y el valor solo los ve quien puede ver el stock valorizado). */
/** (1.123.0) Cierre definitivo del conteo por rubro: «Guardar definitivo» cierra el candado de ese rubro en ese local durante el mes (hoja CierresConteo). Hasta entonces «Guardar y seguir contando» se puede repetir. Supervisión puede seguir contando. */
const COLUMNAS_CIERRES = ["id", "ts", "local", "rubro", "mes", "empleadoId", "empleado"];
function _hojaCierres() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName("CierresConteo");
  if (!sh) {
    sh = ss.insertSheet("CierresConteo");
    sh.getRange(1, 1, 1, COLUMNAS_CIERRES.length).setValues([COLUMNAS_CIERRES]).setFontWeight("bold").setBackground("#2A1E17").setFontColor("#FFFFFF");
    sh.setFrozenRows(1);
  }
  return sh;
}
function _mesClave(ts) { return Utilities.formatDate(new Date(ts), "America/Argentina/Buenos_Aires", "yyyy-MM"); }
/** Rubros con el conteo cerrado este mes en ese local. */
function _rubrosCerrados(local) {
  if (!_candadoActivo()) return []; // práctica: hasta CANDADO_DESDE «Guardar definitivo» no cierra el rubro
  const mes = _mesClave(Date.now()), out = [];
  let filas = [];
  try { if (SpreadsheetApp.getActiveSpreadsheet().getSheetByName("CierresConteo")) filas = _leerCrudo("CierresConteo"); } catch (e) { filas = []; } // sin la hoja (todavía nadie cerró) no hay cierres
  filas.forEach((r) => { if (String(r.local || "").trim() === String(local).trim() && String(r.mes) === mes && out.indexOf(String(r.rubro)) === -1) out.push(String(r.rubro)); });
  return out;
}
function cerrarConteoRubro(local, rubros, empleado) {
  if (empleado.rol === "colaborador") return { ok: false, error: "No tenés permiso para cerrar el conteo." };
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  const lista = (Array.isArray(rubros) ? rubros : [rubros]).map(String).filter((r) => RUBROS_LOCAL.indexOf(r) !== -1);
  if (!lista.length) return { ok: false, error: "Elegí el rubro que querés cerrar." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    _hojaCierres();
    if (!_candadoActivo()) return { ok: true, rubrosCerrados: [] }; // práctica: no se cierra
    const ya = _rubrosCerrados(local), ts = Date.now();
    lista.forEach((rb) => { if (ya.indexOf(rb) === -1) { _escribirCrudo("CierresConteo", { ts: ts, local: local, rubro: rb, mes: _mesClave(ts), empleadoId: empleado.id, empleado: empleado.nombre }); ya.push(rb); } });
    _auditar("cerrar_conteo_rubro", empleado.id, empleado.nombre, local + ": conteo cerrado de " + lista.join(", "));
    return { ok: true, rubrosCerrados: _rubrosCerrados(local) };
  } finally {
    lock.releaseLock();
  }
}

function inventarios(local, empleado) {
  const err = _invPermiso(empleado, local);
  if (err) return { ok: false, error: err };
  _hojaInventarios();
  const filaLocal = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
  const verValor = _invVerValor(filaLocal, empleado);
  const verTodo = _soloSupervision(empleado) || _esVerdadero(filaLocal && filaLocal.ver_diferencias) === true;
  const todos = _leerCrudo("Inventarios")
    .filter((r) => String(r.local || "").trim() === String(local).trim())
    .sort((a, b) => Number(b.ts) - Number(a.ts))
    .slice(0, 12);
  const lista = todos.filter((r) => _visibleParaResponsable(r, verTodo)).map((r) => _inventarioPublico(r, verValor));
  // Lo que todavía no se le muestra al responsable: solo que existe (tipo, fecha y si se libera sola), sin kilos.
  const ocultos = todos.filter((r) => !_visibleParaResponsable(r, verTodo)).map((r) => ({ id: r.id, empleado: r.empleado || "", tipo: String(r.tipo) === "final" ? "final" : "parcial", rubro: String(r.rubro || ""), ts: Number(r.ts) || 0, libera_ts: String(r.tipo) === "final" ? _liberaCierreTs(r.ts) : 0 }));
  const _piN = _pedidoInicialPend(local); // (1.136.0) con una solicitud de inicial pendiente, el mes arranca de cero para las tarjetas
  return { ok: true, rubrosCerrados: _rubrosCerrados(local), inventarios: lista, ocultos: ocultos, verValor: verValor, conteoBloqueado: !_piN && _candadoActivo() && !_soloSupervision(empleado) && !!_coberturaMes(local), reapertura: _reaperturaEstado(local), camaraBloqueada: _conteoSueltoBloqueado(local, empleado), camaraContada: _piN ? !!(_camaraContadaMes(local) && _camaraContadaMes(local).ts > Number(_piN.ts)) : !!_camaraContadaMes(local), cobertura: _piN ? null : _coberturaMes(local), verDiferencias: _soloSupervision(empleado) || _esVerdadero(filaLocal && filaLocal.ver_diferencias) === true };
}


/* ============================================================
   CONTEO PARCIAL (pedido por supervisión), CANDADO Y CONTROL DE STOCK
   - Supervisión (admin/supervisor) pide un Conteo parcial de un local: el responsable lo hace (cámara + local, igual que el
     inicial) y queda guardado como tipo «parcial». NO toca el stock operativo de la cámara: solo deja la diferencia a la vista.
   - Un conteo guardado queda con candado; solo admin/supervisor lo desbloquean con su PIN personal y un motivo (vale 24 h).
     La versión original se conserva al lado (items_original) y cada cambio queda en «cambios».
============================================================ */

const COLUMNAS_PEDIDOS_CONTEO = ["id", "local", "ts", "pedido_por_id", "pedido_por", "estado", "inventario_id", "hecho_ts", "hecho_por", "tipo", "rubro", "reabre", "motivo"];

function _hojaPedidosConteo() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName("PedidosConteo");
  if (!sh) {
    sh = ss.insertSheet("PedidosConteo");
    sh.getRange(1, 1, 1, COLUMNAS_PEDIDOS_CONTEO.length).setValues([COLUMNAS_PEDIDOS_CONTEO]).setFontWeight("bold").setBackground("#2A1E17").setFontColor("#FFFFFF");
    sh.setFrozenRows(1);
  } else {
    // (1.113.0) Hoja que ya existe: suma sola las columnas nuevas que falten (rubro).
    const lastCol = Math.max(1, sh.getLastColumn());
    const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map((h) => String(h));
    const faltan = COLUMNAS_PEDIDOS_CONTEO.filter((c) => headers.indexOf(c) === -1);
    if (faltan.length) {
      sh.getRange(1, lastCol + 1, 1, faltan.length).setValues([faltan]).setFontWeight("bold").setBackground("#2A1E17").setFontColor("#FFFFFF");
      if (HOJAS_CACHE["PedidosConteo"]) _invalidarHojaCache("PedidosConteo");
    }
  }
  return sh;
}

/** (1.113.0) Rubros que se pueden pedir en un parcial de un solo rubro (los mismos que ve el responsable en el Conteo). */
const RUBROS_PEDIDO = ["vasquetas", "baldes", "icepops", "glutenfree", "chocolateria", "pasteleria", "bolleria"];
const _TXT_RUBRO = { vasquetas: "Vasquetas", baldes: "Baldes", icepops: "Icepops", glutenfree: "Gluten Free", chocolateria: "Chocolatería", pasteleria: "Pastelería", bolleria: "Bollería", geladot: "Geladot" };
function _txtRubro(r) { return _listaRubros(r).map((x) => _TXT_RUBRO[x] || x).join(" + ") || String(r); }
/** (1.114.0) El rubro de un conteo puede ser uno o varios (texto separado por coma). Devuelve la lista limpia, sin repetidos y en orden fijo. */
function _listaRubros(r) {
  const v = String(r || "").split(",").map((x) => x.trim()).filter(Boolean);
  const orden = RUBROS_PEDIDO.concat(["geladot"]);
  return v.filter((x, i) => v.indexOf(x) === i).sort((a, b) => orden.indexOf(a) - orden.indexOf(b));
}
function _normRubros(r) { return _listaRubros(r).join(","); }
/** ¿El sabor es de alguno de los rubros de la lista? (lista vacía = todo el local) */
function _rubroEnLista(sab, r) { const l = _listaRubros(r); return !l.length || l.indexOf(_rubroDeSabor(sab)) !== -1; }
/** "" si el rubro pedido es válido para ese tipo y el local lo lleva; si no, el mensaje de error. Sin rubro (vacío) siempre es válido: es todo el local. */
function _errorRubroPedido(rubro, tipo, filaLocal) {
  const lista = _listaRubros(rubro);
  if (!lista.length) return "";
  if (_tipoPedido(tipo) !== "parcial") return "El rubro solo se elige en el conteo parcial: el inicial y el cierre son siempre de todo el local.";
  for (let i = 0; i < lista.length; i++) {
    if (RUBROS_PEDIDO.indexOf(lista[i]) === -1) return "Ese rubro no existe.";
    if (filaLocal && _rubrosApagados(filaLocal).indexOf(lista[i]) !== -1) return "Este local no lleva " + _txtRubro(lista[i]) + ".";
  }
  return "";
}

/** (1.110.0) Tipos de solicitud de conteo: «inicial» (stock de arranque), «parcial» (control del mes) y «final» (cierre). */
function _tipoPedido(t) { t = String(t || ""); return t === "final" ? "final" : t === "inicial" ? "inicial" : "parcial"; }
const _TXT_TIPO_PEDIDO = { inicial: "inicial", parcial: "parcial", final: "de cierre" };
function _pedidoPublico(q) { return q ? { id: q.id, local: q.local, ts: Number(q.ts) || 0, por: q.pedido_por || "", estado: q.estado || "", tipo: _tipoPedido(q.tipo), rubro: String(q.rubro || ""), reabre: String(q.reabre || "") === "SI" } : null; }

/** (1.136.0) La solicitud de conteo inicial pendiente del local, o null. */
function _pedidoInicialPend(local) {
  try { const p = _pedidoPendiente(local); return p && _tipoPedido(p.tipo) === "inicial" ? p : null; } catch (e) { return null; }
}
function _pedidoPendiente(local) {
  _hojaPedidosConteo();
  return _leerCrudo("PedidosConteo").filter((q) => String(q.local).trim() === String(local).trim() && String(q.estado) === "pendiente").sort((a, b) => Number(b.ts) - Number(a.ts))[0] || null;
}

function _soloSupervision(empleado) {
  return empleado.rol === "admin" || empleado.rol === "supervisor";
}

/** Supervisión pide un conteo a un local: «parcial» (control en el medio del mes) o «final» (cierre del mes: queda como el conteo inicial del mes que viene). */
function pedirConteo(local, tipo, empleado, rubro) {
  tipo = _tipoPedido(tipo);
  rubro = String(rubro || "").trim();
  if (!_soloSupervision(empleado)) return { ok: false, error: "Solo supervisión puede solicitar un conteo." };
  if (!local) return { ok: false, error: "Falta el local." };
  const filaLocal = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
  if (!filaLocal || _esVerdadero(filaLocal.operaciones) === true) return { ok: false, error: "No se encontró ese local." };
  rubro = _normRubros(rubro);
  const errRubro = _errorRubroPedido(rubro, tipo, filaLocal);
  if (errRubro) return { ok: false, error: errRubro };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const ya = _pedidoPendiente(local);
    if (ya) {
      if (_tipoPedido(ya.tipo) !== tipo) return { ok: false, error: "Ya hay una solicitud de conteo " + _TXT_TIPO_PEDIDO[_tipoPedido(ya.tipo)] + " para este local: anulala primero." };
      if (_normRubros(ya.rubro) !== rubro) return { ok: false, error: "Ya hay una solicitud de conteo parcial " + (ya.rubro ? "de " + _txtRubro(ya.rubro) : "de todo el local") + " para este local: anulala primero." };
      return { ok: true, repetido: true, pedido: _pedidoPublico(ya) };
    }
    // (1.136.0) Un inicial nuevo se puede pedir aunque el mes ya tenga uno: el nuevo pasa a ser la base (el anterior queda como historial).
    const r = _escribirCrudo("PedidosConteo", { local: local, ts: Date.now(), pedido_por_id: empleado.id, pedido_por: empleado.nombre, estado: "pendiente", tipo: tipo, rubro: rubro });
    _auditar("pedir_conteo_" + tipo, empleado.id, empleado.nombre, local + ": solicitó un conteo " + tipo + (rubro ? " solo de " + _txtRubro(rubro) : ""));
    return { ok: true, pedido: _pedidoPublico(Object.assign({ id: r.id, local: local, ts: Date.now(), pedido_por: empleado.nombre, estado: "pendiente", tipo: tipo, rubro: rubro })) };
  } finally {
    lock.releaseLock();
  }
}


/** (1.129.0) Estado de la reapertura de un local para el responsable: {camara: {hasta, mot, por}|null, local: {hasta, inventarioId}|null}. null si no hay nada abierto. */
function _reaperturaEstado(local) {
  const d = _camaraDesb(local), ahora = Date.now();
  const cam = d && d.hasta > ahora ? { hasta: d.hasta, mot: d.mot, por: d.por, ts: d.ts, rubro: d.rubro || "" } : null;
  let loc = null;
  try {
    _leerCrudo("Inventarios").forEach((r) => {
      if (String(r.local || "").trim() !== String(local).trim()) return;
      const h = Number(r.desbloqueado_hasta) || 0, log = _jsonObj(r.desbloqueo, []), ult = log.length ? log[log.length - 1] : null;
      if (h > ahora && ult && ult.rea && (!loc || h > loc.hasta)) loc = { hasta: h, inventarioId: String(r.id), mot: String(ult.mot || ""), por: String(ult.q || ""), rubro: _normRubros(ult.rubro) };
    });
  } catch (e) { loc = null; }
  return cam || loc ? { camara: cam, local: loc } : null;
}

/** (1.129.0) Supervisión REABRE el conteo inicial (o de cierre) de un local por 24 h, con su PIN y un motivo. El conteo inicial NO se modifica:
 *  queda siempre igual como estadística. Se habilitan dos ajustes: (a) la CÁMARA (el responsable cuenta con todo el catálogo y se aplica solo la
 *  diferencia al stock, con conteoParcial) y (b) el LOCAL (el conteo vigente queda desbloqueado para cargar o corregir cualquier producto, en la
 *  misma fila de Inventarios, con corregirInventarioLote). Cada ajuste se cierra solo al terminarlo (cerrarReapertura). */
function reabrirConteoInicial(local, pin, motivo, empleado, inventarioId, rubro) {
  if (!_soloSupervision(empleado)) return { ok: false, error: "Solo supervisión puede reabrir el conteo inicial." };
  motivo = String(motivo || "").trim().slice(0, 200);
  if (motivo.length < 3) return { ok: false, error: "Escribí el motivo." };
  if (!local) return { ok: false, error: "Falta el local." };
  const filaLocal = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
  if (!filaLocal || _esVerdadero(filaLocal.operaciones) === true) return { ok: false, error: "No se encontró ese local." };
  // (1.146.0) «Solo un rubro»: uno o varios rubros; vacío = todo el local, como antes.
  rubro = _normRubros(rubro);
  if (rubro) {
    const lr = _listaRubros(rubro);
    for (let i = 0; i < lr.length; i++) {
      if (RUBROS_PEDIDO.indexOf(lr[i]) === -1) return { ok: false, error: "Ese rubro no existe." };
      if (_rubrosApagados(filaLocal).indexOf(lr[i]) !== -1) return { ok: false, error: "Este local no lleva " + _txtRubro(lr[i]) + "." };
    }
  }
  const ePin = _exigirPinAdmin(empleado, pin, local);
  if (ePin) return ePin;
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    _hojaInventarios();
    const cob = _coberturaMes(local);
    const fila = _leerCrudo("Inventarios").filter((r) => String(r.local || "").trim() === String(local).trim() && String(r.id) === String(inventarioId || (cob && cob.id)))[0];
    if (!fila || String(fila.tipo) === "parcial") return { ok: false, error: "Este local no tiene un conteo inicial o de cierre para reabrir." };
    const ahora = Date.now(), hasta = ahora + 24 * 3600 * 1000;
    try { PropertiesService.getScriptProperties().setProperty("camaraDesb:" + String(local).trim(), JSON.stringify({ hasta: hasta, mot: motivo, por: empleado.nombre, ts: ahora, inv: String(fila.id), rubro: rubro })); } catch (e) { return { ok: false, error: "No se pudo guardar la reapertura." }; }
    const log = _jsonObj(fila.desbloqueo, []);
    log.push({ ts: ahora, q: empleado.nombre, mot: motivo, rubro: rubro, rea: 1 });
    _actualizarCrudo("Inventarios", fila.id, { desbloqueado_hasta: hasta, desbloqueo: JSON.stringify(log), desbloqueo_rubro: rubro });
    _auditar("reabrir_conteo_inicial", empleado.id, empleado.nombre, local + ": reabrió el conteo " + fila.id + " por 24 h para ajustar cámara y local" + (rubro ? ", solo " + _txtRubro(rubro) : "") + " (" + motivo + ")");
    _invalidarCacheDatos(local);
    return { ok: true, hasta: hasta, inventarioId: String(fila.id), reapertura: _reaperturaEstado(local) };
  } finally {
    lock.releaseLock();
  }
}

/** (1.129.0) El responsable termina un ajuste de reapertura: parte «camara», «local» o «todo». Cierra el candado de esa parte. */
function cerrarReapertura(local, parte, empleado) {
  const err = _invPermiso(empleado, local);
  if (err) return { ok: false, error: err };
  parte = String(parte || "todo");
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    if (parte === "camara" || parte === "todo") _camaraRecerrar(local);
    if (parte === "local" || parte === "todo") {
      _hojaInventarios();
      _leerCrudo("Inventarios").forEach((r) => {
        if (String(r.local || "").trim() !== String(local).trim() || (Number(r.desbloqueado_hasta) || 0) <= Date.now()) return;
        const log = _jsonObj(r.desbloqueo, []), ult = log.length ? log[log.length - 1] : null;
        if (ult && ult.rea) _actualizarCrudo("Inventarios", r.id, { desbloqueado_hasta: 0 });
      });
    }
    _auditar("cerrar_reapertura", empleado.id, empleado.nombre, local + ": terminó el ajuste (" + parte + "); el candado se cerró");
    _invalidarCacheDatos(local);
    return { ok: true, reapertura: _reaperturaEstado(local) };
  } finally {
    lock.releaseLock();
  }
}

/** (1.147.0) Supervisión/admin cierra a mano un conteo abierto (reapertura o reconteo habilitado), sin PIN: cerrar es seguro. Lo ya guardado se conserva. */
function cerrarConteoAbierto(local, inventarioId, empleado) {
  if (!_soloSupervision(empleado)) return { ok: false, error: "Solo supervisión puede cerrar un conteo abierto." };
  if (!local) return { ok: false, error: "Falta el local." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    _hojaInventarios();
    const ahora = Date.now();
    let cerro = 0;
    if (_camaraDesbloqueadaHasta(local) > ahora) { _camaraRecerrar(local); cerro++; }
    _leerCrudo("Inventarios").forEach((r) => {
      if (String(r.local || "").trim() !== String(local).trim() || (Number(r.desbloqueado_hasta) || 0) <= ahora) return;
      _actualizarCrudo("Inventarios", r.id, { desbloqueado_hasta: 0 });
      cerro++;
    });
    if (!cerro) return { ok: false, error: "No hay nada abierto para cerrar." };
    _auditar("cerrar_conteo_abierto", empleado.id, empleado.nombre, local + ": cerró a mano el conteo abierto" + (inventarioId ? " (" + inventarioId + ")" : ""));
    _invalidarCacheDatos(local);
    return { ok: true, reapertura: _reaperturaEstado(local) };
  } finally {
    lock.releaseLock();
  }
}

function pedirConteoParcial(local, empleado) { return pedirConteo(local, "parcial", empleado); }

/* (1.105.0) Grupos de locales para pedir conteos: cada supervisor (y el admin) arma los suyos; el admin ve los de todos.
   Hoja «GruposConteo» (se crea sola): id, owner_id, owner, nombre, locales (JSON), ts. El nombre «__ultimo__» guarda el último grupo al que se le pidió. */
const COLUMNAS_GRUPOS_CONTEO = ["id", "owner_id", "owner", "nombre", "locales", "ts"];
const GRUPO_ULTIMO = "__ultimo__";
function _hojaGruposConteo() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName("GruposConteo");
  if (!sh) {
    sh = ss.insertSheet("GruposConteo");
    sh.getRange(1, 1, 1, COLUMNAS_GRUPOS_CONTEO.length).setValues([COLUMNAS_GRUPOS_CONTEO]).setFontWeight("bold").setBackground("#2A1E17").setFontColor("#FFFFFF");
    sh.setFrozenRows(1);
  }
  return sh;
}
function _grupoLista(g) { try { const l = JSON.parse(g.locales || "[]"); return Array.isArray(l) ? l.map((x) => String(x)) : []; } catch (e) { return []; } }
function gruposConteo(empleado) {
  if (!_soloSupervision(empleado)) return { ok: false, error: "Solo supervisión." };
  _hojaGruposConteo();
  const todos = _leerCrudo("GruposConteo");
  const mios = todos.filter((g) => String(g.owner_id) === String(empleado.id));
  const ult = mios.filter((g) => String(g.nombre) === GRUPO_ULTIMO)[0];
  const visibles = (empleado.rol === "admin" ? todos : mios).filter((g) => String(g.nombre) !== GRUPO_ULTIMO);
  return { ok: true, ultimo: ult ? _grupoLista(ult) : [], grupos: visibles.map((g) => ({ id: g.id, nombre: String(g.nombre), locales: _grupoLista(g), ownerId: String(g.owner_id), owner: String(g.owner || ""), propio: String(g.owner_id) === String(empleado.id) })) };
}
function guardarGrupoConteo(nombre, locales, empleado) {
  if (!_soloSupervision(empleado)) return { ok: false, error: "Solo supervisión." };
  nombre = String(nombre || "").trim().slice(0, 30);
  if (!nombre) return { ok: false, error: "Poné un nombre para el grupo." };
  if (!Array.isArray(locales)) return { ok: false, error: "Faltan los locales." };
  if (locales.length > 200) return { ok: false, error: "Demasiados locales." };
  const lista = []; const vistos = {};
  locales.forEach((l) => { l = String(l || "").trim(); if (l && !vistos[l]) { vistos[l] = 1; lista.push(l); } });
  _hojaGruposConteo();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, error: "El servidor está ocupado. Probá de nuevo." };
  try {
    const ya = _leerCrudo("GruposConteo").filter((g) => String(g.owner_id) === String(empleado.id) && String(g.nombre).toLowerCase() === nombre.toLowerCase())[0];
    if (ya) _actualizarCrudo("GruposConteo", ya.id, { locales: JSON.stringify(lista), ts: Date.now() });
    else _escribirCrudo("GruposConteo", { owner_id: empleado.id, owner: empleado.nombre, nombre: nombre, locales: JSON.stringify(lista), ts: Date.now() });
    return { ok: true };
  } finally { lock.releaseLock(); }
}
function borrarGrupoConteo(id, empleado) {
  if (!_soloSupervision(empleado)) return { ok: false, error: "Solo supervisión." };
  _hojaGruposConteo();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, error: "El servidor está ocupado. Probá de nuevo." };
  try {
    const g = _leerCrudo("GruposConteo").filter((x) => String(x.id) === String(id))[0];
    if (!g) return { ok: true };
    if (String(g.owner_id) !== String(empleado.id) && empleado.rol !== "admin") return { ok: false, error: "Ese grupo es de otra persona." };
    const sh = _sheet("GruposConteo"); const datos = sh.getDataRange().getValues(); const col = datos[0].indexOf("id");
    for (let i = 1; i < datos.length; i++) { if (String(datos[i][col]) === String(id)) { sh.deleteRow(i + 1); break; } }
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/** (1.104.0) Pedido de conteo a varios locales de una vez: un solo candado, una lectura de Locales y de PedidosConteo y UNA fila de Auditoría
 *  (antes de esto, cada local hacía todo eso por separado y 130 locales no entraban en el tiempo). */
function pedirConteoMasivo(locales, tipo, empleado, rubro) {
  tipo = _tipoPedido(tipo);
  rubro = _normRubros(rubro);
  const errRubroM = _errorRubroPedido(rubro, tipo, null);
  if (errRubroM) return { ok: false, error: errRubroM };
  if (!_soloSupervision(empleado)) return { ok: false, error: "Solo supervisión puede solicitar un conteo." };
  if (!Array.isArray(locales) || !locales.length) return { ok: false, error: "Elegí al menos un local." };
  if (locales.length > 200) return { ok: false, error: "Demasiados locales de una vez." };
  const validos = {};
  _leerCrudo("Locales").forEach((l) => { if (_esVerdadero(l.operaciones) !== true) validos[String(l.nombre || "").trim()] = l; });
  _hojaPedidosConteo();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: "El servidor está ocupado. Probá de nuevo en un momento." };
  const res = { ok: true, pedidos: 0, repetidos: [], errores: [], sinRubro: [] };
  try {
    const pendientes = {};
    _leerCrudo("PedidosConteo").forEach((q) => { if (String(q.estado) === "pendiente") pendientes[String(q.local).trim()] = q; });
    const vistos = {}, hechos = [];
    locales.forEach((l) => {
      l = String(l || "").trim();
      if (!l || vistos[l]) return;
      vistos[l] = 1;
      if (!validos[l]) { res.errores.push({ local: l, error: "No se encontró ese local." }); return; }
      const _apL = _listaRubros(rubro).filter((x) => _rubrosApagados(validos[l]).indexOf(x) !== -1);
      if (_apL.length) { res.sinRubro.push(l); res.errores.push({ local: l, error: "No lleva " + _txtRubro(_apL.join(",")) + ": se omite." }); return; }
      const ya = pendientes[l];
      if (ya) {
        if (_tipoPedido(ya.tipo) !== tipo) res.errores.push({ local: l, error: "Ya tiene una solicitud " + _TXT_TIPO_PEDIDO[_tipoPedido(ya.tipo)] + ": anulala primero." });
        else if (_normRubros(ya.rubro) !== rubro) res.errores.push({ local: l, error: "Ya tiene una solicitud parcial " + (ya.rubro ? "de " + _txtRubro(ya.rubro) : "de todo el local") + ": anulala primero." });
        else res.repetidos.push(l);
        return;
      }
      _escribirCrudo("PedidosConteo", { local: l, ts: Date.now(), pedido_por_id: empleado.id, pedido_por: empleado.nombre, estado: "pendiente", tipo: tipo, rubro: rubro });
      res.pedidos++; hechos.push(l);
    });
    if (hechos.length) _auditar("pedir_conteo_" + tipo, empleado.id, empleado.nombre, "Solicitó un conteo " + tipo + (rubro ? " solo de " + _txtRubro(rubro) : "") + " a " + hechos.length + " locales: " + hechos.join(", ").slice(0, 900));
    return res;
  } finally {
    lock.releaseLock();
  }
}

/** (1.104.0) Cancela los pedidos de conteo pendientes de varios locales (un candado, una lectura, una fila de Auditoría). */
function cancelarPedidosMasivo(locales, empleado) {
  if (!_soloSupervision(empleado)) return { ok: false, error: "Solo supervisión puede cancelar pedidos." };
  if (!Array.isArray(locales) || !locales.length) return { ok: false, error: "Elegí al menos un local." };
  if (locales.length > 200) return { ok: false, error: "Demasiados locales de una vez." };
  _hojaPedidosConteo();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: "El servidor está ocupado. Probá de nuevo en un momento." };
  try {
    const quiero = {}; locales.forEach((l) => { quiero[String(l || "").trim()] = 1; });
    const cancelados = [];
    _leerCrudo("PedidosConteo").forEach((q) => {
      if (String(q.estado) === "pendiente" && quiero[String(q.local).trim()]) { _actualizarCrudo("PedidosConteo", q.id, { estado: "cancelado", hecho_ts: Date.now(), hecho_por: empleado.nombre }); cancelados.push(String(q.local).trim()); }
    });
    if (cancelados.length) _auditar("cancelar_pedido_conteo", empleado.id, empleado.nombre, "Canceló el pedido de conteo de " + cancelados.length + " locales: " + cancelados.join(", ").slice(0, 900));
    return { ok: true, cancelados: cancelados.length };
  } finally {
    lock.releaseLock();
  }
}

function cancelarPedidoConteo(local, empleado) {
  if (!_soloSupervision(empleado)) return { ok: false, error: "Solo supervisión puede cancelar el pedido." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const q = _pedidoPendiente(local);
    if (!q) return { ok: true, sinPedido: true };
    _actualizarCrudo("PedidosConteo", q.id, { estado: "cancelado", hecho_ts: Date.now(), hecho_por: empleado.nombre });
    _auditar("cancelar_pedido_conteo", empleado.id, empleado.nombre, local + ": anuló la solicitud de conteo");
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/** ¿Hay un conteo parcial pedido para este local? (lo ve quien hace el conteo; el colaborador no) */
function pedidoConteo(local, empleado) {
  const err = _invPermiso(empleado, local);
  if (err) return { ok: false, error: err };
  return { ok: true, pedido: _pedidoPublico(_pedidoPendiente(local)) };
}

/** Supervisión muestra (o vuelve a ocultar) un conteo parcial o de cierre al responsable del local. Pide el PIN personal y queda en Auditoría. */
function liberarInventario(local, inventarioId, pin, mostrar, empleado) {
  if (!_soloSupervision(empleado)) return { ok: false, error: "Solo supervisión puede mostrar un conteo al responsable." };
  const ePin = _exigirPinAdmin(empleado, pin, local);
  if (ePin) return ePin;
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    _hojaInventarios();
    const fila = _leerCrudo("Inventarios").filter((r) => String(r.id) === String(inventarioId))[0];
    if (!fila || String(fila.local).trim() !== String(local).trim()) return { ok: false, error: "No se encontró ese conteo." };
    if (String(fila.tipo) !== "parcial" && String(fila.tipo) !== "final") return { ok: false, error: "El conteo inicial ya lo ve el responsable." };
    const ts = mostrar ? Date.now() : 0;
    const r = _actualizarCrudo("Inventarios", fila.id, { visible_resp_ts: ts, visible_resp_por: mostrar ? empleado.nombre : "" });
    if (r && r.ok === false) return r;
    _auditar(mostrar ? "mostrar_conteo_responsable" : "ocultar_conteo_responsable", empleado.id, empleado.nombre, local + ": " + (mostrar ? "mostró" : "volvió a ocultar") + " el conteo " + fila.id + " (" + (String(fila.tipo) === "final" ? "cierre" : "parcial") + ") al responsable");
    return { ok: true, visible_resp_ts: ts };
  } finally {
    lock.releaseLock();
  }
}

/** Supervisión deja recontar la cámara de un local UNA vez (vale 24 h): PIN personal y motivo. Al guardarse el conteo, el candado se cierra solo. */
function desbloquearConteoCamara(local, pin, motivo, empleado) {
  if (!_soloSupervision(empleado)) return { ok: false, error: "Solo supervisión puede desbloquear el Conteo cámara." };
  motivo = String(motivo || "").trim().slice(0, 200);
  if (motivo.length < 3) return { ok: false, error: "Escribí el motivo del desbloqueo." };
  const ePin = _exigirPinAdmin(empleado, pin, local);
  if (ePin) return ePin;
  const hasta = Date.now() + 24 * 3600 * 1000;
  try { PropertiesService.getScriptProperties().setProperty("camaraDesb:" + String(local).trim(), String(hasta)); } catch (e) { return { ok: false, error: "No se pudo guardar el desbloqueo." }; }
  _auditar("desbloquear_conteo_camara", empleado.id, empleado.nombre, local + ": desbloqueó el Conteo cámara por 24 h (" + motivo + ")");
  return { ok: true, desbloqueado_hasta: hasta };
}

/** Desbloquea UN conteo guardado por 24 horas: solo admin/supervisor, con su PIN personal y un motivo. */
function desbloquearInventario(local, inventarioId, pin, motivo, empleado, rubro) {
  if (!_soloSupervision(empleado)) return { ok: false, error: "Solo supervisión puede desbloquear un conteo." };
  motivo = String(motivo || "").trim().slice(0, 200);
  if (motivo.length < 3) return { ok: false, error: "Escribí el motivo del desbloqueo." };
  const ePin = _exigirPinAdmin(empleado, pin, local);
  if (ePin) return ePin;
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    _hojaInventarios();
    const fila = _leerCrudo("Inventarios").filter((r) => String(r.id) === String(inventarioId))[0];
    if (!fila || String(fila.local).trim() !== String(local).trim()) return { ok: false, error: "No se encontró ese conteo." };
    // (1.113.0) Reconteo de un solo rubro: los demás rubros, sus kilos y sus vencimientos quedan como están. Un parcial de un solo rubro solo se recuenta de ese rubro.
    rubro = _normRubros(rubro);
    const rubroConteo = _normRubros(fila.rubro);
    if (rubroConteo && !rubro) rubro = rubroConteo;
    if (rubro) {
      const lr = _listaRubros(rubro);
      if (rubroConteo && lr.some((x) => _listaRubros(rubroConteo).indexOf(x) === -1)) return { ok: false, error: "Este conteo es solo de " + _txtRubro(rubroConteo) + ": solo se puede habilitar el reconteo de esos rubros." };
      const filaLocalD = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
      for (let i = 0; i < lr.length; i++) {
        if (RUBROS_PEDIDO.indexOf(lr[i]) === -1) return { ok: false, error: "Ese rubro no existe." };
        if (filaLocalD && _rubrosApagados(filaLocalD).indexOf(lr[i]) !== -1) return { ok: false, error: "Este local no lleva " + _txtRubro(lr[i]) + "." };
      }
    }
    const ahora = Date.now();
    const hasta = ahora + 24 * 3600 * 1000;
    const log = _jsonObj(fila.desbloqueo, []);
    log.push({ ts: ahora, q: empleado.nombre, mot: motivo, rubro: rubro });
    _actualizarCrudo("Inventarios", fila.id, { desbloqueado_hasta: hasta, desbloqueo: JSON.stringify(log), desbloqueo_rubro: rubro });
    _auditar("desbloquear_inventario", empleado.id, empleado.nombre, local + ": desbloqueó el conteo " + fila.id + " por 24 h" + (rubro ? ", solo " + _txtRubro(rubro) : "") + " (" + motivo + ")");
    return { ok: true, desbloqueado_hasta: hasta, rubro: rubro };
  } finally {
    lock.releaseLock();
  }
}

/** Lo que hay en la CÁMARA según un conteo, por sabor: kilos en vasquetas/kilos, unidades en el resto. El control se hace sobre la cámara;
 *  el local se cuenta aparte y suma al total. */
function _camaraPorProducto(inv, catalogo) {
  const camara = _jsonObj(inv.camara, {});
  const out = {};
  Object.keys(camara).forEach((id) => {
    const sab = catalogo[id];
    if (!sab) return;
    const c = camara[id] || {};
    out[id] = _invEsKg(sab) ? { kg: true, v: Math.round((Number(c.k) || 0) * 100) / 100 } : { kg: false, v: Number(c.u) || 0 };
  });
  return out;
}

/** Resumen de un conteo guardado: cámara y local, en kilos (vasquetas y kilos) y en unidades (el resto). */
function _resumenConteo(inv, catalogo) {
  const items = _jsonObj(inv.items, {}), camara = _jsonObj(inv.camara, {});
  const ids = {};
  Object.keys(items).forEach((id) => { ids[id] = 1; });
  Object.keys(camara).forEach((id) => { ids[id] = 1; });
  const r = { camKg: 0, camU: 0, locKg: 0, locU: 0 };
  Object.keys(ids).forEach((id) => {
    const sab = catalogo[id];
    if (!sab) return;
    const c = camara[id] || {}, l = Number(items[id]) || 0;
    if (_invEsKg(sab)) { r.camKg += Number(c.k) || 0; r.locKg += l; } else { r.camU += Number(c.u) || 0; r.locU += l; }
  });
  r.camKg = Math.round(r.camKg * 100) / 100; r.locKg = Math.round(r.locKg * 100) / 100;
  return r;
}

/** Lo que el sistema dice que debería haber EN LA CÁMARA: el conteo inicial (o el cierre del mes anterior) + ingresos − salidas
 *  (y cambios de sabor) hasta el momento del conteo. La base es SIEMPRE el inicial: no se encadena de un parcial a otro. */
function _deberiaHaber(inicial, tsHasta, local, catalogo, regs) {
  const base = _camaraPorProducto(inicial, catalogo);
  const t0 = Number(inicial.ts) || 0;
  (regs || _leerCrudo("Registros")).forEach((r) => {
    if (String(r.local).trim() !== String(local).trim() || r.anulado_ts) return;
    const ts = Number(r.ts) || 0;
    if (ts <= t0 || ts > tsHasta) return;
    if (r.tipo === "cambio" && (String(r.subtipo) === "conteo_parcial" || String(r.subtipo) === "ajuste_camara")) return; // el ajuste de un conteo (o de cámara) no es un movimiento real: el de cámara va en su propia línea
    const signo = (r.tipo === "ingreso" || r.tipo === "cambio") ? 1 : r.tipo === "salida" ? -1 : 0;
    if (!signo) return;
    if (String(r.subtipo) === "merma_camara") { // merma en kilos de la cámara: resta kilos, no unidades
      const km = _jsonObj(r.kilos, {});
      Object.keys(km).forEach((id) => { const sb = catalogo[id]; if (!sb || !_invEsKg(sb)) return; if (!base[id]) base[id] = { kg: true, v: 0 }; base[id].v = Math.round((base[id].v - (Number(km[id]) || 0)) * 100) / 100; });
      return;
    }
    if (String(r.subtipo) === "merma_local") return; // la merma del local no toca la cámara
    const items = _jsonObj(r.items, {}), kilos = _jsonObj(r.kilos, {}), pesos = _jsonObj(r.pesos, {});
    Object.keys(items).forEach((id) => {
      const sab = catalogo[id];
      if (!sab) return;
      const n = Number(items[id]) || 0;
      if (!base[id]) base[id] = { kg: _invEsKg(sab), v: 0 };
      if (!base[id].kg) { base[id].v += signo * n; return; }
      if (String(sab.tipo || "") === "g") { base[id].v = Math.round((base[id].v + signo * Math.abs(n) / 1000) * 100) / 100; return; } // Geladot: el stock está en gramos
      let kg;
      if (r.tipo === "salida") { const pp = pesos[id]; kg = Array.isArray(pp) && pp.length ? pp.reduce((a, x) => a + (Number(x) || 0), 0) : n * (Number(sab.peso) || 0); }
      else if (kilos[id] !== undefined && kilos[id] !== "") kg = Math.abs(Number(kilos[id]) || 0) * (r.tipo === "cambio" ? (n < 0 ? -1 : 1) : 1);
      else kg = Math.abs(n) * (Number(sab.peso) || 0) * (n < 0 ? -1 : 1);
      base[id].v = Math.round((base[id].v + (r.tipo === "cambio" ? kg : signo * kg)) * 100) / 100;
    });
  });
  return base;
}

/** Lo que mueve el Esperado entre el inicial y un conteo: ingresos y salidas del período (en kg de cámara y unidades de otros rubros), por semana las salidas, y los anulados. */
function _movimientosPeriodo(inicial, tsHasta, local, catalogo, regs) {
  const t0 = Number(inicial.ts) || 0;
  const ing = { n: 0, kg: 0, u: 0, lista: [] }, sal = { n: 0, kg: 0, u: 0, semanas: {} }, merma = { n: 0, kg: 0, u: 0, lista: [] }, ajustes = { n: 0, kg: 0, u: 0, lista: [] }, anulados = [];
  const promMov = _pesoPromedioConteo(inicial, tsHasta, local, catalogo, regs); // (1.135.0) «Kilos solo en conteos»: salidas estimadas con el peso promedio
  const pesoMov = (id, sab) => promMov[id] > 0 ? promMov[id] : (Number(sab.peso) || 0);
  (regs || _leerCrudo("Registros")).forEach((r) => {
    if (String(r.local).trim() !== String(local).trim()) return;
    const ts = Number(r.ts) || 0;
    if (ts <= t0 || ts > tsHasta) return;
    if (_esAjusteReg(r) && !r.anulado_ts) { // (1.158.0) ajuste de cámara: línea aparte, no es ingreso ni salida
      const ai = _jsonObj(r.items, {}), ak = _jsonObj(r.kilos, {});
      let akg = 0, au = 0;
      Object.keys(ai).forEach((id) => {
        const sab = catalogo[id]; if (!sab) return;
        const n = Number(ai[id]) || 0;
        if (!_invEsKg(sab)) { au += n; return; }
        if (String(sab.tipo || "") === "g") { akg += n / 1000; return; }
        akg += (ak[id] !== undefined && ak[id] !== "") ? Number(ak[id]) || 0 : n * pesoMov(id, sab);
      });
      ajustes.n++; ajustes.kg += akg; ajustes.u += au;
      ajustes.lista.push({ ts: ts, kg: Math.round(akg * 100) / 100, u: au, empleado: r.empleado || "", motivo: String(r.motivo || "").replace(/^Ajuste de (stock|cámara) habilitado por [^:]*: ?/, "") });
      return;
    }
    if (r.tipo !== "ingreso" && r.tipo !== "salida") return;
    if (String(r.subtipo) === "merma_camara" || String(r.subtipo) === "merma_local") { // merma en kilos: línea aparte, no es una salida
      if (r.anulado_ts) return;
      const km = _jsonObj(r.kilos, {});
      let kgm = 0; Object.keys(km).forEach((id) => { const sb = catalogo[id]; if (sb && _invEsKg(sb)) kgm += Number(km[id]) || 0; });
      merma.n++; merma.kg += kgm; merma.lista.push({ ts: ts, kg: Math.round(kgm * 100) / 100, lugar: String(r.subtipo) === "merma_local" ? "local" : "cámara", motivo: r.motivo || "", empleado: r.empleado || "" });
      return;
    }
    const items = _jsonObj(r.items, {}), kilos = _jsonObj(r.kilos, {}), pesos = _jsonObj(r.pesos, {});
    let kg = 0, u = 0;
    Object.keys(items).forEach((id) => {
      const sab = catalogo[id];
      if (!sab) return;
      const n = Number(items[id]) || 0;
      if (!_invEsKg(sab)) { u += n; return; }
      if (String(sab.tipo || "") === "g") { kg += Math.abs(n) / 1000; return; } // Geladot: gramos -> kilos
      if (r.tipo === "salida") { const pp = pesos[id]; kg += Array.isArray(pp) && pp.length ? pp.reduce((a, x) => a + (Number(x) || 0), 0) : n * pesoMov(id, sab); }
      else if (kilos[id] !== undefined && kilos[id] !== "") kg += Math.abs(Number(kilos[id]) || 0);
      else kg += Math.abs(n) * pesoMov(id, sab);
    });
    kg = Math.round(kg * 100) / 100;
    if (r.anulado_ts) { anulados.push({ ts: ts, tipo: r.tipo, kg: kg, u: u, empleado: r.empleado || "", anulado_por: r.anulado_por || "", motivo: r.motivo || "" }); return; }
    if (r.tipo === "salida" && String(r.subtipo) === "desperdicio") { // desperdicio de cualquier rubro: va a la línea de Merma
      merma.n++; merma.kg += kg; merma.u += u;
      merma.lista.push({ ts: ts, kg: Math.round(kg * 100) / 100, u: u, lugar: "desperdicio", motivo: r.motivo || "", empleado: r.empleado || "" });
      return;
    }
    if (r.tipo === "ingreso") {
      ing.n++; ing.kg += kg; ing.u += u;
      ing.lista.push({ ts: ts, remito: String(r.remito || ""), kg: kg, u: u, empleado: r.empleado || "", sub: String(r.subtipo || "") });
    } else {
      sal.n++; sal.kg += kg; sal.u += u;
      const sem = Math.floor((Math.floor((ts - 7 * 3600 * 1000) / 86400000) + 3) / 7);
      const w = sal.semanas[sem] || (sal.semanas[sem] = { ts: ts, n: 0, kg: 0, u: 0 });
      w.n++; w.kg += kg; w.u += u; if (ts < w.ts) w.ts = ts;
    }
  });
  ing.kg = Math.round(ing.kg * 100) / 100; sal.kg = Math.round(sal.kg * 100) / 100;
  ing.lista.sort((a, b) => a.ts - b.ts); ing.lista = ing.lista.slice(-40);
  const semanas = Object.keys(sal.semanas).map((k) => { const w = sal.semanas[k]; return { ts: w.ts, n: w.n, kg: Math.round(w.kg * 100) / 100, u: w.u }; }).sort((a, b) => a.ts - b.ts);
  anulados.sort((a, b) => a.ts - b.ts);
  merma.kg = Math.round(merma.kg * 100) / 100; merma.lista.sort((a, b) => a.ts - b.ts); merma.lista = merma.lista.slice(-40);
  ajustes.kg = Math.round(ajustes.kg * 100) / 100; ajustes.lista.sort((a, b) => a.ts - b.ts); ajustes.lista = ajustes.lista.slice(-20);
  return { ing: ing, sal: { n: sal.n, kg: sal.kg, u: sal.u, semanas: semanas }, merma: merma, ajustes: ajustes, anulados: anulados.slice(-20) };
}

/** Lo que hay en la CÁMARA + el LOCAL según un conteo, por sabor (kilos en vasquetas/kilos, unidades en el resto). */
function _totalPorProducto(inv, catalogo) {
  const cam = _camaraPorProducto(inv, catalogo), items = _jsonObj(inv.items, {}), out = {};
  Object.keys(cam).forEach((id) => { out[id] = { kg: cam[id].kg, v: cam[id].v }; });
  Object.keys(items).forEach((id) => {
    const sab = catalogo[id];
    if (!sab) return;
    const l = Number(items[id]) || 0;
    if (!out[id]) out[id] = { kg: _invEsKg(sab), v: 0 };
    out[id].v = Math.round((out[id].v + l) * 100) / 100;
  });
  return out;
}

/** Lo que dice el sistema para el TOTAL del local (cámara + local), por sabor: el inicial total + ingresos − salidas − merma, entre el
 *  inicial y un conteo. Devuelve, por sabor, cada pieza de la cuenta para mostrarla: {kg, ini, ing, sal, merma, esperado}.
 *  (Gabi 18/11/2026: el Control compara el total contra el total; los ingresos incluyen los cambios de sabor, con su signo.) */
function _esperadoTotal(inicial, tsHasta, local, catalogo, regs) {
  const out = {};
  const ini = _totalPorProducto(inicial, catalogo);
  Object.keys(ini).forEach((id) => { out[id] = { kg: ini[id].kg, ini: ini[id].v, ing: 0, sal: 0, merma: 0 }; });
  const t0 = Number(inicial.ts) || 0;
  const slot = (id, sab) => out[id] || (out[id] = { kg: _invEsKg(sab), ini: 0, ing: 0, sal: 0, merma: 0 });
  const red = (x) => Math.round(x * 100) / 100;
  const prom = _pesoPromedioConteo(inicial, tsHasta, local, catalogo, regs); // (1.135.0) solo locales con «Kilos solo en conteos»; si no, {}
  const pesoDe = (id, sab) => prom[id] > 0 ? prom[id] : (Number(sab.peso) || 0);
  (regs || _leerCrudo("Registros")).forEach((r) => {
    if (String(r.local).trim() !== String(local).trim() || r.anulado_ts) return;
    const ts = Number(r.ts) || 0;
    if (ts <= t0 || ts > tsHasta) return;
    if (r.tipo === "cambio" && (String(r.subtipo) === "conteo_parcial" || String(r.subtipo) === "ajuste_camara")) return;
    const kilos = _jsonObj(r.kilos, {});
    if (String(r.subtipo) === "merma_camara" || String(r.subtipo) === "merma_local") {
      Object.keys(kilos).forEach((id) => { const sab = catalogo[id]; if (!sab || !_invEsKg(sab)) return; const o = slot(id, sab); o.merma = red(o.merma + (Number(kilos[id]) || 0)); });
      return;
    }
    if (r.tipo !== "ingreso" && r.tipo !== "salida" && r.tipo !== "cambio") return;
    const items = _jsonObj(r.items, {}), pesos = _jsonObj(r.pesos, {});
    Object.keys(items).forEach((id) => {
      const sab = catalogo[id];
      if (!sab) return;
      const n = Number(items[id]) || 0, o = slot(id, sab);
      const dest = r.tipo === "salida" && String(r.subtipo) === "desperdicio" ? "merma" : "sal"; // el desperdicio (de cualquier rubro) se cuenta como merma
      if (!o.kg) { if (r.tipo === "salida") o[dest] += n; else o.ing += n; return; }
      if (String(sab.tipo || "") === "g") { const kgG = Math.abs(n) / 1000; if (r.tipo === "salida") o[dest] = red(o[dest] + kgG); else o.ing = red(o.ing + kgG); return; } // Geladot: gramos -> kilos
      if (r.tipo === "salida") { const pp = pesos[id]; o[dest] = red(o[dest] + (Array.isArray(pp) && pp.length ? pp.reduce((a, x) => a + (Number(x) || 0), 0) : n * pesoDe(id, sab))); return; }
      let kg;
      if (kilos[id] !== undefined && kilos[id] !== "") kg = Math.abs(Number(kilos[id]) || 0) * (r.tipo === "cambio" ? (n < 0 ? -1 : 1) : 1);
      else kg = Math.abs(n) * pesoDe(id, sab) * (n < 0 ? -1 : 1);
      o.ing = red(o.ing + kg);
    });
  });
  Object.keys(out).forEach((id) => { const o = out[id]; o.esperado = red(o.ini + o.ing - o.sal - o.merma); });
  return out;
}

/** (1.135.0) Peso promedio por vasqueta para los locales con «Kilos solo en conteos» (Locales.kilos_conteo=SI): por sabor,
 *  (kilos de la cámara en el conteo base + kilos de los remitos del período) ÷ (vasquetas de la cámara en la base + vasquetas de esos remitos).
 *  Solo cuentan los ingresos que trajeron kilos. Con eso se estiman los kilos de lo que salió (que va por vasqueta, sin pesar).
 *  Devuelve {} si el local no usa ese modo (los demás siguen como antes). */
function _pesoPromedioConteo(inicial, tsHasta, local, catalogo, regs) {
  const fila = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
  if (!_kilosSoloConteo(fila)) return {};
  const kg = {}, vq = {};
  const soloLista = _paisDeLocal(fila) === "Chile"; // (1.150.0) Chile no hace conteo inicial: el promedio sale siempre de la lista (Sabores.peso)
  const cam = soloLista ? {} : _jsonObj(inicial.camara, {});
  Object.keys(cam).forEach((id) => {
    const sab = catalogo[id]; if (!sab || !_esVqOBalde(sab)) return;
    const u = Number((cam[id] || {}).u) || 0, k = Number((cam[id] || {}).k) || 0;
    if (u > 0 && k > 0) { kg[id] = (kg[id] || 0) + k; vq[id] = (vq[id] || 0) + u; }
  });
  const t0 = Number(inicial.ts) || 0;
  (soloLista ? [] : regs || _leerCrudo("Registros")).forEach((r) => {
    if (String(r.local).trim() !== String(local).trim() || r.anulado_ts || r.tipo !== "ingreso") return;
    const ts = Number(r.ts) || 0;
    if (ts <= t0 || ts > tsHasta) return;
    const items = _jsonObj(r.items, {}), kilos = _jsonObj(r.kilos, {});
    Object.keys(items).forEach((id) => {
      const sab = catalogo[id]; if (!sab || !_esVqOBalde(sab)) return;
      const n = Math.abs(Number(items[id]) || 0), k = Math.abs(Number(kilos[id]) || 0);
      if (n > 0 && k > 0) { kg[id] = (kg[id] || 0) + k; vq[id] = (vq[id] || 0) + n; }
    });
  });
  const out = {};
  Object.keys(kg).forEach((id) => { if (vq[id] > 0) out[id] = Math.round(kg[id] / vq[id] * 1000) / 1000; });
  // (1.140.0) Sin kilos en el conteo ni en remitos para ese sabor: se usa el peso general del sabor (Sabores.peso, o el de su país).
  const pais = _paisDeLocal(fila);
  Object.keys(catalogo).forEach((id) => {
    const sab = catalogo[id];
    if (out[id] > 0 || !sab || !_esVqOBalde(sab)) return;
    const pg = _pesoDeSabor(sab, pais);
    if (pg > 0) out[id] = Math.round(pg * 1000) / 1000;
  });
  return out;
}

/** (1.138.0) Peso promedio por sabor al momento de un retiro (solo vasquetas y baldes del retiro), con base en el último
 *  conteo inicial o de cierre del local. {sabor: kg por unidad}; {} si no hay base o el local no usa «Kilos solo en conteos». */
function _kgPromRetiro(local, items, tsHasta) {
  const ids = Object.keys(items || {}).filter((id) => (Number(items[id]) || 0) > 0);
  if (!ids.length) return {};
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const filaLoc = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
  const sinConteo = _filaSinConteo(filaLoc); // sin conteo inicial: si hay uno viejo sirve de base; si no, se arranca de cero (remitos y lista de sabores)
  const soloLista = !!filaLoc && _paisDeLocal(filaLoc) === "Chile"; // Chile: siempre el promedio de la lista
  const hayInv = !!ss.getSheetByName("Inventarios");
  if (!sinConteo && !hayInv) return {};
  const base = (soloLista || !hayInv ? null : _leerCrudo("Inventarios").filter((r) => String(r.local || "").trim() === String(local).trim() && String(r.tipo) !== "parcial" && (Number(r.ts) || 0) <= tsHasta)
    .sort((a, b) => Number(a.ts) - Number(b.ts)).pop()) || (sinConteo ? { camara: "{}", ts: 0 } : null);
  if (!base) return {};
  const catalogo = {};
  _leerCrudo("Sabores").forEach((sb) => { catalogo[String(sb.id)] = sb; });
  const prom = _pesoPromedioConteo(base, tsHasta, local, catalogo, null);
  const out = {};
  ids.forEach((id) => { if (_esVqOBalde(catalogo[id]) && prom[id] > 0) out[id] = prom[id]; });
  return out;
}

/** Agrega una columna al final de Registros si todavía no existe (así no hay que crearla a mano en la planilla). */
function _columnaRegistrosSiFalta(col) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Registros");
  if (!sh) return;
  const lastCol = Math.max(1, sh.getLastColumn());
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map((h) => String(h));
  if (headers.indexOf(col) !== -1) return;
  sh.getRange(1, lastCol + 1).setValue(col).setFontWeight("bold");
  delete _MEMO_HOJAS["Registros"];
  if (HOJAS_CACHE["Registros"]) _invalidarHojaCache("Registros");
}

/** (1.135.0) «Kilos solo en conteos»: vasquetas que debería haber EN LA CÁMARA (en unidades, la diferencia oficial):
 *  vasquetas de la cámara en la base + ingresos (y cambios de sabor) − salidas (desperdicio incluido) del período. {sabor: vasquetas} */
function _vasqCamaraEsperada(base, tsHasta, local, catalogo, regs) {
  const out = {};
  const cam = _jsonObj(base.camara, {});
  Object.keys(cam).forEach((id) => { const sab = catalogo[id]; if (_esVqOBalde(sab)) out[id] = Number((cam[id] || {}).u) || 0; });
  const t0 = Number(base.ts) || 0;
  (regs || _leerCrudo("Registros")).forEach((r) => {
    if (String(r.local).trim() !== String(local).trim() || r.anulado_ts) return;
    const ts = Number(r.ts) || 0;
    if (ts <= t0 || ts > tsHasta) return;
    if (r.tipo === "cambio" && (String(r.subtipo) === "conteo_parcial" || String(r.subtipo) === "ajuste_camara")) return;
    if (String(r.subtipo) === "merma_camara" || String(r.subtipo) === "merma_local") return;
    const signo = (r.tipo === "ingreso" || r.tipo === "cambio") ? 1 : r.tipo === "salida" ? -1 : 0;
    if (!signo) return;
    const items = _jsonObj(r.items, {});
    Object.keys(items).forEach((id) => { const sab = catalogo[id]; if (!sab || !_esVqOBalde(sab)) return; out[id] = (out[id] || 0) + (r.tipo === "cambio" ? 1 : signo) * (Number(items[id]) || 0); });
  });
  return out;
}

/** Compara el TOTAL (cámara + local) de un conteo parcial o de cierre contra lo esperado desde el inicial total: por sabor,
 *  {kg, ini, ing, sal, merma, esperado, cont, dif, locIni}. La diferencia incluye la variación del local (locIni sirve para mostrarla). */
function _compararConteoTotal(base, conteo, local, catalogo, regs) {
  const esp = _esperadoTotal(base, Number(conteo.ts) || 0, local, catalogo, regs);
  const cont = _totalPorProducto(conteo, catalogo);
  const baseLoc = _jsonObj(base.items, {}), contLoc = _jsonObj(conteo.items, {});
  const ids = {};
  Object.keys(esp).forEach((id) => { ids[id] = 1; });
  Object.keys(cont).forEach((id) => { ids[id] = 1; });
  const out = {};
  const rb = _normRubros(conteo.rubro); // (1.113.0/1.114.0) un parcial de uno o más rubros se compara solo en esos rubros
  Object.keys(ids).forEach((id) => {
    const sab = catalogo[id];
    if (!sab) return;
    if (rb && !_rubroEnLista(sab, rb)) return;
    const e = esp[id] || { kg: _invEsKg(sab), ini: 0, ing: 0, sal: 0, merma: 0, esperado: 0 };
    const c = cont[id] ? cont[id].v : 0;
    out[id] = { kg: e.kg, ini: e.ini, ing: e.ing, sal: e.sal, merma: e.merma, esperado: e.esperado, cont: c, dif: Math.round((c - e.esperado) * 100) / 100, locIni: Number(baseLoc[id]) || 0, locCont: Number(contLoc[id]) || 0 };
  });
  return out;
}

/** Compara un conteo (parcial o cierre) contra lo esperado desde su base (el inicial). La diferencia es de la CÁMARA y el porcentaje es sobre el inicial. */
function _compararConteo(base, conteo, local, catalogo, regs) {
  const debe = _deberiaHaber(base, Number(conteo.ts) || 0, local, catalogo, regs);
  const conto = _camaraPorProducto(conteo, catalogo);
  const ids = {};
  Object.keys(debe).forEach((id) => { ids[id] = 1; });
  Object.keys(conto).forEach((id) => { ids[id] = 1; });
  const items = {};
  const rb = _normRubros(conteo.rubro); // (1.113.0/1.114.0) un parcial de uno o más rubros se compara solo en esos rubros
  Object.keys(ids).forEach((id) => {
    const sab = catalogo[id];
    if (!sab) return;
    if (rb && !_rubroEnLista(sab, rb)) return;
    const e = debe[id] ? debe[id].v : 0, c = conto[id] ? conto[id].v : 0;
    items[id] = { esperado: Math.round(e * 100) / 100, cam: Math.round(c * 100) / 100, dif: Math.round((c - e) * 100) / 100, kg: _invEsKg(sab) };
  });
  return items;
}

function _pct(dif, base) { return base > 0 ? Math.round(dif / base * 1000) / 10 : null; }

/** Control de stock (solo supervisión): por local, el conteo inicial (base), los parciales y el cierre, y la diferencia de la cámara del último conteo. */
function controlStock(empleado) {
  if (!_soloSupervision(empleado)) return { ok: false, error: "Solo supervisión." };
  _hojaInventarios(); _hojaPedidosConteo();
  const locales = _leerCrudo("Locales").filter((l) => _esVerdadero(l.operaciones) !== true && _esVerdadero(l.activo) !== false);
  const invs = _leerCrudo("Inventarios");
  const pedidos = _leerCrudo("PedidosConteo");
  const sabores = _leerCrudo("Sabores");
  const regs = _leerCrudo("Registros");
  const filas = [];
  locales.forEach((l) => {
    const nombre = String(l.nombre).trim();
    const pais = _paisDeLocal(l);
    const catalogo = {};
    const excl = _excluidosDelLocal(l, sabores); // (1.111.0) lo que el local no puede contar (rubro apagado o excluido) no entra al control
    sabores.forEach((sb) => { if (_saborEnPais(sb, pais) && excl.indexOf(String(sb.id)) === -1) catalogo[String(sb.id)] = sb; });
    catalogo["0"] = { id: "0", nombre: "Sin sabor específico", tipo: "v", familia: "vasquetas", peso: 0 }; // merma sin sabor: cuenta en el total del helado
    const mios = invs.filter((r) => String(r.local || "").trim() === nombre).sort((a, b) => Number(a.ts) - Number(b.ts));
    const pend = pedidos.filter((q) => String(q.local).trim() === nombre && String(q.estado) === "pendiente")[0];
    // (1.104.0) ya no se saltea a los locales sin conteo: Control los lista a todos para poder pedirles uno
    // base = el último conteo inicial o cierre (un cierre es el inicial del mes siguiente); lo comparado = los parciales y cierres posteriores a esa base
    const comparados = mios.filter((r) => String(r.tipo) === "parcial" || String(r.tipo) === "final");
    const ultimoCmp = comparados.length ? comparados[comparados.length - 1] : null;
    const base = mios.filter((r) => String(r.tipo) !== "parcial" && (!ultimoCmp || Number(r.ts) < Number(ultimoCmp.ts))).pop() || null;
    const resumenDe = (r) => Object.assign({ id: r.id, tipo: String(r.tipo) === "final" ? "final" : String(r.tipo) === "parcial" ? "parcial" : "inicial", rubro: String(r.rubro || ""), ts: Number(r.ts) || 0, empleado: r.empleado || "" }, _resumenConteo(r, catalogo));
    const posteriores = base ? comparados.filter((r) => Number(r.ts) > Number(base.ts)) : [];
    const fila = { local: nombre, rubrosOff: _rubrosApagados(l), grupo: String(l.grupo || "").trim(), region: String(l.region || "").trim(), pedido: _pedidoPublico(pend), base: base ? resumenDe(base) : null, conteos: posteriores.map(resumenDe), estado: "", difKg: 0, difU: 0, pctKg: null, pctU: null };
    if (base && posteriores.length) {
      const ult = posteriores[posteriores.length - 1];
      const cmp = _compararConteoTotal(base, ult, nombre, catalogo, regs); // el control mide el TOTAL (cámara + local)
      let dk = 0, du = 0;
      Object.keys(cmp).forEach((id) => { if (cmp[id].kg) dk += cmp[id].dif; else du += cmp[id].dif; });
      fila.difKg = Math.round(dk * 100) / 100; fila.difU = Math.round(du * 100) / 100;
      fila.pctKg = _pct(fila.difKg, fila.base.camKg + fila.base.locKg); fila.pctU = _pct(fila.difU, fila.base.camU + fila.base.locU);
      fila.estado = pend ? "pedido" : "controlado";
    } else {
      fila.estado = pend ? "pedido" : (base ? "sin_pedir" : "sin_inicial");
    }
    filas.push(fila);
  });
  return { ok: true, locales: filas, ajustes: _ajustesAbiertos() };
}

/** Detalle de un conteo de un local (solo supervisión): cámara + local = total por rubro y por producto, y la diferencia de la cámara contra el inicial. */
function controlDetalle(local, inventarioId, empleado) {
  if (!_soloSupervision(empleado)) return { ok: false, error: "Solo supervisión." };
  if (!local) return { ok: false, error: "Falta el local." };
  _hojaInventarios();
  const filaLocal = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
  if (!filaLocal) return { ok: false, error: "No se encontró ese local." };
  const pais = _paisDeLocal(filaLocal);
  const catalogo = {};
  const saboresCtl = _leerCrudo("Sabores"), exclCtl = _excluidosDelLocal(filaLocal, saboresCtl); // (1.111.0) sin lo que el local no puede contar
  saboresCtl.forEach((sb) => { if (_saborEnPais(sb, pais) && exclCtl.indexOf(String(sb.id)) === -1) catalogo[String(sb.id)] = sb; });
  catalogo["0"] = { id: "0", nombre: "Sin sabor específico", tipo: "v", familia: "vasquetas", peso: 0 }; // merma sin sabor: cuenta en el total del helado
  const mios = _leerCrudo("Inventarios").filter((r) => String(r.local || "").trim() === String(local).trim()).sort((a, b) => Number(a.ts) - Number(b.ts));
  if (!mios.length) return { ok: true, conteos: [], grupos: [], pedido: _pedidoPublico(_pedidoPendiente(local)) }; // (1.109.2) con el pedido, para poder cancelarlo aunque no haya ningún conteo
  const elegido = inventarioId ? mios.filter((r) => String(r.id) === String(inventarioId))[0] : mios[mios.length - 1];
  if (!elegido) return { ok: false, error: "No se encontró ese conteo." };
  const esCmp = String(elegido.tipo) === "parcial" || String(elegido.tipo) === "final";
  const base = esCmp ? (mios.filter((r) => String(r.tipo) !== "parcial" && Number(r.ts) < Number(elegido.ts)).pop() || null) : null;
  const resumenDe = (r) => Object.assign({ id: r.id, tipo: String(r.tipo) === "final" ? "final" : String(r.tipo) === "parcial" ? "parcial" : "inicial", rubro: String(r.rubro || ""), desbloqueo_rubro: String(r.desbloqueo_rubro || ""), habilito: _habilitoDe(r), ts: Number(r.ts) || 0, empleado: r.empleado || "", fijo: _inventarioPublico(r, false).fijo, desbloqueado_hasta: Number(r.desbloqueado_hasta) || 0, visible_resp_ts: Number(r.visible_resp_ts) || 0, visible_hasta: (Number(r.visible_resp_ts) || 0) > 0 ? (Number(r.visible_resp_ts) || 0) + VISIBLE_RESP_MS : 0, cambios: _jsonObj(r.cambios, []).slice(-1), libera_ts: String(r.tipo) === "final" ? _liberaCierreTs(r.ts) : 0 }, _resumenConteo(r, catalogo));
  const regsCtl = base ? _leerCrudo("Registros") : null;
  const cmp = base ? _compararConteoTotal(base, elegido, local, catalogo, regsCtl) : null;   // TOTAL: cámara + local
  const cmpCam = base ? _compararConteo(base, elegido, local, catalogo, regsCtl) : null;     // solo cámara (dato secundario)
  // (1.135.0) Kilos solo en conteos: la diferencia oficial es en vasquetas de la cámara; los kilos se estiman con el peso promedio.
  const soloConteoK = _kilosSoloConteo(filaLocal);
  const vqEsp = soloConteoK && base ? _vasqCamaraEsperada(base, Number(elegido.ts) || 0, local, catalogo, regsCtl) : null;
  const promK = soloConteoK && base ? _pesoPromedioConteo(base, Number(elegido.ts) || 0, local, catalogo, regsCtl) : {};
  const items = _jsonObj(elegido.items, {}), camara = _jsonObj(elegido.camara, {});
  const baseCam = base ? _camaraPorProducto(base, catalogo) : {};
  const grupos = {};
  const ids = {};
  Object.keys(items).forEach((id) => { ids[id] = 1; });
  Object.keys(camara).forEach((id) => { ids[id] = 1; });
  if (cmp) Object.keys(cmp).forEach((id) => { ids[id] = 1; });
  Object.keys(ids).forEach((id) => {
    const sab = catalogo[id];
    if (!sab) return;
    const esKg = _invEsKg(sab), g = _rubroDeSabor(sab);
    const cam = esKg ? Number((camara[id] || {}).k) || 0 : Number((camara[id] || {}).u) || 0, loc = Number(items[id]) || 0;
    if (!cam && !loc && !(cmp && cmp[id] && (cmp[id].esperado || cmp[id].dif))) return;
    const gr = grupos[g] || (grupos[g] = { g: g, kg: false, cam: 0, loc: 0, esperado: 0, dif: 0, baseV: 0, baseT: 0, ini: 0, ing: 0, sal: 0, merma: 0, locIni: 0, productos: [] });
    if (esKg) gr.kg = true;
    const t = cmp && cmp[id] ? cmp[id] : null;
    const e = t ? t.esperado : null, d = t ? t.dif : null;
    gr.cam += cam; gr.loc += loc;
    if (t) { gr.esperado += e || 0; gr.dif += d || 0; gr.ini += t.ini; gr.ing += t.ing; gr.sal += t.sal; gr.merma += t.merma; gr.locIni += t.locIni; }
    gr.baseV += baseCam[id] ? baseCam[id].v : 0;
    if (base) gr.baseT += (baseCam[id] ? baseCam[id].v : 0) + (Number(_jsonObj(base.items, {})[id]) || 0);
    gr.productos.push({ id: id, nombre: sab.nombre, kg: esKg, cam: Math.round(cam * 100) / 100, loc: Math.round(loc * 100) / 100, tot: Math.round((cam + loc) * 100) / 100, esperado: e, dif: d,
      ini: t ? t.ini : null, ing: t ? t.ing : null, sal: t ? t.sal : null, merma: t ? t.merma : null, locIni: t ? t.locIni : null,
      difCam: cmpCam && cmpCam[id] ? cmpCam[id].dif : null,
      vq: vqEsp && _esVqOBalde(sab) ? { esp: vqEsp[id] || 0, cont: Number((camara[id] || {}).u) || 0, dif: (Number((camara[id] || {}).u) || 0) - (vqEsp[id] || 0), prom: promK[id] || (Number(sab.peso) || 0) } : null });
  });
  const lista = Object.keys(grupos).map((g) => {
    const x = grupos[g];
    x.cam = Math.round(x.cam * 100) / 100; x.loc = Math.round(x.loc * 100) / 100; x.tot = Math.round((x.cam + x.loc) * 100) / 100;
    x.esperado = cmp ? Math.round(x.esperado * 100) / 100 : null; x.dif = cmp ? Math.round(x.dif * 100) / 100 : null;
    ["ini", "ing", "sal", "merma", "locIni"].forEach((k) => { x[k] = cmp ? Math.round(x[k] * 100) / 100 : null; });
    x.pct = cmp ? _pct(x.dif, x.baseT) : null;
    x.productos.sort((a, b) => Math.abs(b.dif || 0) - Math.abs(a.dif || 0) || String(a.nombre).localeCompare(String(b.nombre)));
    return x;
  });
  // (1.109.0) Qué sabores se recontaron en cada conteo: {sabor: {n: veces, antes: valor original, sup: lo corrigió supervisión}}. Las correcciones del admin no dejan rastro.
  const rolPorNombre = {};
  _leerCrudo("Empleados").forEach((e) => { rolPorNombre[String(e.nombre || "").trim()] = e.rol; });
  const correccionesDe = (r) => {
    const out = {};
    _jsonObj(r.cambios, []).forEach((c) => {
      const k = String(c.s), x = out[k] || (out[k] = { n: 0, antes: Number(c.antes) || 0, sup: false });
      x.n++; if ((c.r || rolPorNombre[String(c.q || "").trim()]) === "supervisor") x.sup = true;
    });
    return out;
  };
  // (1.113.0) Reconteos por rubro: {rubro: {n: veces que se recontó ese rubro, ts, q}} (cada habilitación de reconteo cuenta una vez, sin importar cuántos productos corrigió).
  const corrRubrosDe = (r) => {
    const out = {}, vistos = {};
    _jsonObj(r.cambios, []).forEach((c) => {
      const rb = String(c.rb || ""); if (!rb) return;
      const o = out[rb] || (out[rb] = { n: 0, ts: 0, q: "" }), k = rb + "|" + (c.rec || c.ts);
      if (!vistos[k]) { vistos[k] = 1; o.n++; }
      if ((Number(c.ts) || 0) >= o.ts) { o.ts = Number(c.ts) || 0; o.q = String(c.q || ""); }
    });
    return out;
  };
  // (1.129.0) Reconteos de la CÁMARA hechos después de un conteo inicial/cierre (reapertura): ajustes por diferencia, uno por rubro guardado.
  // recCam: {sabor: {n, u (unidades), kg, ts, q}} y recCamLista: cada ajuste con quién, cuándo, motivo y qué cambió. El conteo original no se toca.
  let recCam = {}, recCamLista = [];
  if (String(elegido.tipo) !== "parcial") {
    const tsDesde = Number(elegido.ts) || 0, sig = mios.filter((r) => String(r.tipo) !== "parcial" && Number(r.ts) > tsDesde)[0], tsHasta = sig ? Number(sig.ts) : Infinity;
    _leerCrudo("Registros").forEach((r) => {
      if (String(r.local || "").trim() !== String(local).trim() || r.anulado_ts || String(r.tipo) !== "cambio" || String(r.subtipo) !== "conteo_parcial") return;
      if (String(r.motivo || "").indexOf("Reconteo por reapertura") !== 0) return;
      const ts = Number(r.ts) || 0; if (ts <= tsDesde || ts >= tsHasta) return;
      const it = _jsonObj(r.items, {}), ks = _jsonObj(r.kilos, {}), prods = [];
      Object.keys(it).forEach((id) => {
        const sab = catalogo[id]; if (!sab) return;
        const d = Number(it[id]) || 0, dk = Number(ks[id]) || 0, esKg = _invEsKg(sab);
        const x = recCam[id] || (recCam[id] = { n: 0, u: 0, kg: 0, ts: 0, q: "" });
        x.n++; x.u += d; x.kg = Math.round((x.kg + dk) * 100) / 100; if (ts >= x.ts) { x.ts = ts; x.q = String(r.empleado || ""); }
        prods.push({ id: id, nombre: sab.nombre, kg: esKg, u: d, k: dk });
      });
      recCamLista.push({ ts: ts, q: String(r.empleado || ""), mot: String(r.motivo || "").replace(/^Reconteo por reapertura:\s*/, ""), prods: prods });
    });
    recCamLista.sort((a, b) => a.ts - b.ts);
  }
  const sel = Object.assign(resumenDe(elegido), { correcciones: correccionesDe(elegido), corrRubros: corrRubrosDe(elegido), recCam: recCam, recCamLista: recCamLista });
  const bsel = base ? Object.assign(resumenDe(base), { correcciones: correccionesDe(base), corrRubros: corrRubrosDe(base) }) : null;
  let dk = 0, du = 0;
  let lk = 0, lu = 0; // variación del local (cuánto cambió lo que hay en el local entre el inicial y este conteo)
  if (cmp) Object.keys(cmp).forEach((id) => { if (cmp[id].kg) { dk += cmp[id].dif; lk += cmp[id].locCont - cmp[id].locIni; } else { du += cmp[id].dif; lu += cmp[id].locCont - cmp[id].locIni; } });
  return {
    ok: true, local: local,
    conteos: mios.map(resumenDe),
    conteo: sel, base: bsel, grupos: lista,
    dif: cmp ? { kg: Math.round(dk * 100) / 100, u: Math.round(du * 100) / 100, pctKg: _pct(Math.round(dk * 100) / 100, bsel.camKg + bsel.locKg), pctU: _pct(Math.round(du * 100) / 100, bsel.camU + bsel.locU) } : null,
    varLocal: cmp ? { kg: Math.round(lk * 100) / 100, u: Math.round(lu * 100) / 100 } : null,
    camaraCont: (function () { const c = _camaraContadaMes(local); return c ? { ts: c.ts, empleado: c.empleado, desbloqueado_hasta: _camaraDesbloqueadaHasta(local) } : null; })(),
    mov: cmp ? _movimientosPeriodo(base, Number(elegido.ts) || 0, local, catalogo, null) : null,
    pedido: _pedidoPublico(_pedidoPendiente(local)),
    reapertura: _reaperturaEstado(local),
    kilosSoloConteo: soloConteoK,
    difVq: vqEsp && cmp ? (function () { let e = 0, c = 0; lista.forEach((g) => g.productos.forEach((p) => { if (p.vq) { e += p.vq.esp; c += p.vq.cont; } })); return { esp: e, cont: c, dif: c - e }; })() : null,
  };
}

/* ============================================================
   ANULAR / ELIMINAR
============================================================ */

function anular(registroId, motivo, empleado, pin) {
  if (!registroId) return { ok: false, error: "Falta el movimiento a anular." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const sheet = _sheet("Registros");
    const filas = sheet.getDataRange().getValues();
    const headers = filas[0];
    const col = {};
    headers.forEach((h, i) => { col[h] = i; });
    let idx = -1;
    for (let i = 1; i < filas.length; i++) {
      if (String(filas[i][col.id]) === String(registroId)) { idx = i; break; }
    }
    if (idx === -1) return { ok: false, error: "No se encontró el movimiento." };
    if (filas[idx][col.anulado_ts]) return { ok: false, error: "Ese movimiento ya estaba anulado." };

    const ts = Number(filas[idx][col.ts]);
    const local = filas[idx][col.local];
    const empleadoIdDueño = String(filas[idx][col.empleadoId]);
    const edad = Date.now() - ts;

    let permitido = false;
    if (empleado.rol === "admin" || empleado.rol === "supervisor") permitido = true;
    else if ((empleado.rol === "encargado" || empleado.rol === "turno" || empleado.rol === "produccion") && _esDeLocal(empleado, local) && edad <= VENTANA_ANULAR_ENCARGADO_MS) permitido = true;
    else if (empleado.rol === "colaborador" && empleadoIdDueño === String(empleado.id) && edad <= VENTANA_ANULAR_COLABORADOR_MS) permitido = true;

    if (!permitido) return { ok: false, error: "No tenés permiso para anular ese movimiento (o ya pasó el tiempo permitido)." };

    // Un movimiento anterior al último conteo guardado (inicial, parcial o cierre) ya forma parte de lo que se controló: solo supervisión
    // lo anula, con su PIN y un motivo. Si no, se podría tapar o inventar una diferencia.
    let tsUltimoConteo = 0;
    if (String(filas[idx][col.tipo]) !== "conteo") {
      _hojaInventarios();
      _leerCrudo("Inventarios").forEach((r) => { if (String(r.local || "").trim() === String(local).trim() && Number(r.ts) > tsUltimoConteo) tsUltimoConteo = Number(r.ts); });
    }
    if (tsUltimoConteo && ts < tsUltimoConteo) {
      const fecha = Utilities.formatDate(new Date(tsUltimoConteo), "America/Argentina/Buenos_Aires", "dd/MM");
      if (empleado.rol !== "admin" && empleado.rol !== "supervisor") return { ok: false, error: "Es anterior al conteo del " + fecha + ". Lo anula supervisión." };
      if (String(motivo || "").trim().length < 3) return { ok: false, pideMotivo: true, error: "Es anterior al conteo del " + fecha + ": escribí el motivo." };
      if (!pin) return { ok: false, pidePin: true, error: "Es anterior al conteo del " + fecha + ": confirmá con tu PIN." };
      const ePin = _exigirPinAdmin(empleado, pin, local);
      if (ePin) return ePin;
      _auditar("anular_antes_de_conteo", empleado.id, empleado.nombre, local + ": anuló el movimiento " + registroId + " anterior al conteo del " + fecha + " (" + String(motivo).trim() + ")");
    }

    // Si esto es una Salida (no Desperdicio, que nunca tiene devolución
    // asociada) y la misma persona ya cargó una Devolución vigente
    // DESPUÉS de esta Salida en el mismo local, anular la Salida dejaría
    // esa Devolución "huérfana" — el stock quedaría de más, sin ninguna
    // salida real que la justifique. Se bloquea y se pide anular primero
    // la Devolución (orden inverso al que se cargaron).
    const tipoReg = filas[idx][col.tipo];
    const subtipoReg = filas[idx][col.subtipo];
    if (tipoReg === "salida" && !subtipoReg) {
      const hayDevolucionPosterior = filas.some((fila, i) => {
        if (i === 0) return false;
        return fila[col.tipo] === "ingreso" &&
          fila[col.subtipo] === "devolucion" &&
          String(fila[col.local]) === String(local) &&
          Number(fila[col.ts]) > ts &&
          !fila[col.anulado_ts];
      });
      if (hayDevolucionPosterior) {
        return { ok: false, error: "No se puede anular: ya hay una devolución cargada después de esta salida. Anulá primero esa devolución y después esta salida." };
      }
    }

    // Anular un ingreso, una devolución, una producción o un cambio de sabor RESTA stock: si esas unidades ya se
    // sacaron, el stock quedaría negativo. Se rechaza con el detalle (hay que anular antes las salidas posteriores
    // o corregir el stock con un conteo físico).
    if (tipoReg === "ingreso" || tipoReg === "cambio") {
      let itemsReg = {};
      try { itemsReg = JSON.parse(filas[idx][col.items] || "{}"); } catch (e) { itemsReg = {}; }
      if (tipoReg === "ingreso" && String(filas[idx][col.subtipo]) === "insumos" && _esCargaInicialInsumos(local, ts)) return { ok: false, error: MSG_CARGA_INICIAL_INSUMOS };
      const negativos = _negativosSiSeQuita(local, tipoReg, itemsReg, ts);
      if (negativos.length) return { ok: false, error: "No se puede anular: ya se sacó parte de lo que sumó este movimiento y el stock quedaría en negativo (" + negativos.join(", ") + "). Anulá primero las salidas posteriores o corregí el stock con un conteo físico." };
    }

    sheet.getRange(idx + 1, col.anulado_por + 1).setValue(empleado.nombre);
    sheet.getRange(idx + 1, col.anulado_ts + 1).setValue(Date.now());
    sheet.getRange(idx + 1, col.motivo + 1).setValue(motivo || "");
    _auditar("anular", empleado.id, empleado.nombre, "Movimiento " + registroId + " (" + filas[idx][col.tipo] + ", " + local + ")" + (motivo ? ": " + motivo : ""));
    _invalidarCacheDatos(local);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function eliminarRegistro(registroId, empleado) {
  if (empleado.rol !== "admin") return { ok: false, error: "Solo un administrador puede borrar el historial real." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    // Necesitamos el local ANTES de borrar la fila, para poder invalidar el
    // cache de datos() de ese local — si no, un admin que borra una
    // salida/ingreso de prueba puede ver el stock viejo hasta 45s (lo que
    // dure el cache) en vez de corregirse al toque.
    const objetivo = _leerCrudo("Registros").filter((x) => String(x.id) === String(registroId))[0];
    // Mismas protecciones que anular(): borrar un ingreso ya consumido dejaría stock negativo, y borrar una salida con
    // una devolución posterior dejaría esa devolución sin respaldo. Un movimiento ya anulado no cuenta en el stock.
    if (objetivo && !objetivo.anulado_ts) {
      let itemsObj = {};
      try { itemsObj = JSON.parse(objetivo.items || "{}"); } catch (e) { itemsObj = {}; }
      if (objetivo.tipo === "ingreso" || objetivo.tipo === "cambio") {
        if (objetivo.tipo === "ingreso" && String(objetivo.subtipo) === "insumos" && _esCargaInicialInsumos(objetivo.local, Number(objetivo.ts))) return { ok: false, error: MSG_CARGA_INICIAL_INSUMOS };
        const negativos = _negativosSiSeQuita(objetivo.local, objetivo.tipo, itemsObj, Number(objetivo.ts));
        if (negativos.length) return { ok: false, error: "No se puede borrar: ya se sacó parte de lo que sumó este movimiento y el stock quedaría en negativo (" + negativos.join(", ") + "). Anulá o corregí primero las salidas posteriores, o hacé un conteo físico." };
      }
      if (objetivo.tipo === "salida" && (!objetivo.subtipo || objetivo.subtipo === "evento")) {
        const hayDevol = _leerCrudo("Registros").some((x) => x.tipo === "ingreso" && x.subtipo === "devolucion" && !x.anulado_ts && String(x.local) === String(objetivo.local) && Number(x.ts) > Number(objetivo.ts));
        if (hayDevol) return { ok: false, error: "No se puede borrar: ya hay una devolución cargada después de esta salida. Anulá primero esa devolución." };
      }
    }
    const r = _eliminarCrudo("Registros", registroId);
    if (r.ok) {
      _auditar("eliminar_registro", empleado.id, empleado.nombre, "Registro " + registroId + " borrado definitivamente");
      if (objetivo && objetivo.local) _invalidarCacheDatos(objetivo.local);
    }
    return r;
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================
   EMPLEADOS — alta, baja, reset de PIN (matriz de roles)
============================================================ */

const ROLES = ["admin", "supervisor", "encargado", "turno", "colaborador", "produccion"];

function empleadosAdmin(local, empleado) {
  let filas = _leerCrudo("Empleados");
  if (empleado.rol === "encargado") {
    filas = filas.filter((e) => String(e.local || "").trim() === String(empleado.local).trim());
  } else if (empleado.rol === "supervisor" || empleado.rol === "admin") {
    // Sin local: gestión general (admins y supervisores, que no pertenecen a
    // ningún local puntual) — nunca la nómina completa de todos los locales.
    filas = local
      ? filas.filter((e) => String(e.local || "").trim() === String(local).trim())
      : filas.filter((e) => e.rol === "admin" || e.rol === "supervisor");
  } else {
    return { ok: false, error: "No tenés permiso para ver empleados." };
  }
  return {
    ok: true,
    empleados: filas.map((e) => ({
      id: e.id, nombre: e.nombre, rol: e.rol, local: e.local || "", activo: _esVerdadero(e.activo) !== false,
      tienePin: !!e.pin_hash,
    })),
  };
}

function altaEmpleado(nombre, rol, local, empleado) {
  nombre = String(nombre || "").trim();
  if (!nombre) return { ok: false, error: "Falta el nombre y apellido." };
  if (ROLES.indexOf(rol) === -1) return { ok: false, error: "Rol inválido." };
  if ((rol === "encargado" || rol === "turno" || rol === "colaborador" || rol === "produccion") && !local) return { ok: false, error: "Falta el local." };

  if (rol === "admin" || rol === "supervisor") {
    if (empleado.rol !== "admin") return { ok: false, error: "Solo un administrador puede crear admins o supervisores." };
  } else if (rol === "encargado") {
    if (empleado.rol !== "admin" && empleado.rol !== "supervisor") return { ok: false, error: "No tenés permiso para crear encargados." };
  } else if (rol === "turno" || rol === "colaborador" || rol === "produccion") {
    if (empleado.rol === "turno" || empleado.rol === "colaborador" || empleado.rol === "produccion") return { ok: false, error: "No tenés permiso para dar de alta empleados." };
    if (empleado.rol === "encargado" && String(empleado.local) !== String(local)) {
      return { ok: false, error: "Un encargado solo puede dar de alta empleados de su propio local." };
    }
    if (rol === "produccion") {
      const filaLocalProd = _leerCrudo("Locales").filter((l) => String(l.nombre) === String(local))[0];
      if (!filaLocalProd || _esVerdadero(filaLocalProd.produccion) !== true) {
        return { ok: false, error: "Ese local no tiene Producción activada." };
      }
    }
  }

  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const r = _escribirCrudo("Empleados", {
      nombre: nombre, rol: rol, local: (rol === "admin" || rol === "supervisor") ? "" : local,
      pin_hash: "", salt: "", activo: true, creado_por: empleado.nombre, creado_ts: Date.now(),
      intentos: 0, bloqueado_hasta: "",
    });
    _auditar("alta_empleado", empleado.id, empleado.nombre, "Alta de " + nombre + " (" + rol + (local ? ", " + local : "") + ")");
    return { ok: true, id: r.id };
  } finally {
    lock.releaseLock();
  }
}

function _empleadoPorId(id) {
  const filas = _leerCrudo("Empleados").filter((e) => String(e.id) === String(id));
  return filas[0] || null;
}

function bajaEmpleado(empleadoId, empleado) {
  const objetivo = _empleadoPorId(empleadoId);
  if (!objetivo) return { ok: false, error: "No se encontró ese empleado." };

  let permitido = false;
  if (empleado.rol === "admin") permitido = true;
  else if (empleado.rol === "supervisor" && objetivo.rol !== "admin") permitido = true;
  else if (empleado.rol === "encargado" && (objetivo.rol === "colaborador" || objetivo.rol === "turno" || objetivo.rol === "produccion") && String(objetivo.local) === String(empleado.local)) permitido = true;
  if (!permitido) return { ok: false, error: "No tenés permiso para dar de baja a ese empleado." };

  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const r = _actualizarCrudo("Empleados", empleadoId, { activo: false });
    if (r.ok) _auditar("baja_empleado", empleado.id, empleado.nombre, "Baja de " + objetivo.nombre);
    return r;
  } finally {
    lock.releaseLock();
  }
}

/** Borrado real (no soft-delete) — solo admin, y solo sobre alguien ya
 *  dado de baja, para evitar borrar por error a alguien todavía activo
 *  sin pasar primero por "Dar de baja". Pensado para limpiar altas
 *  duplicadas por error (p. ej. cargar el mismo nombre varias veces). */
function eliminarEmpleado(empleadoId, empleado) {
  if (empleado.rol !== "admin") return { ok: false, error: "Solo un administrador puede eliminar empleados del todo." };
  const objetivo = _empleadoPorId(empleadoId);
  if (!objetivo) return { ok: false, error: "No se encontró ese empleado." };
  if (_esVerdadero(objetivo.activo) !== false) return { ok: false, error: "Primero tenés que dar de baja a este empleado antes de eliminarlo del todo." };

  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const r = _eliminarCrudo("Empleados", empleadoId);
    if (r.ok) _auditar("eliminar_empleado", empleado.id, empleado.nombre, "Empleado " + objetivo.nombre + " (id " + empleadoId + ") borrado definitivamente");
    return r;
  } finally {
    lock.releaseLock();
  }
}

function resetPin(empleadoId, empleado) {
  const objetivo = _empleadoPorId(empleadoId);
  if (!objetivo) return { ok: false, error: "No se encontró ese empleado." };

  let permitido = false;
  if (empleado.rol === "admin") permitido = true;
  else if (empleado.rol === "supervisor" && objetivo.rol !== "admin" && objetivo.rol !== "supervisor") permitido = true; // el PIN de supervisores y admins lo resetea solo un admin
  else if (empleado.rol === "encargado" && (objetivo.rol === "colaborador" || objetivo.rol === "turno" || objetivo.rol === "produccion") && String(objetivo.local || "").trim() === String(empleado.local || "").trim()) permitido = true;
  else if (empleado.rol === "encargado" && String(objetivo.id) === String(empleado.id)) permitido = true; // su propio PIN
  if (!permitido) return { ok: false, error: empleado.rol === "encargado" ? "Un responsable de local solo puede resetear su propio PIN y el de turno, colaboradores y producción de su local. Para el PIN de otro responsable, pedíselo a un supervisor o admin." : (empleado.rol === "supervisor" && (objetivo.rol === "admin" || objetivo.rol === "supervisor") ? "El PIN de un supervisor o de un administrador lo resetea solo un administrador." : "No tenés permiso para resetear el PIN de ese empleado.") };

  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const r = _actualizarCrudo("Empleados", empleadoId, { pin_hash: "", salt: "", intentos: 0, bloqueado_hasta: "" });
    if (r.ok) _auditar("reset_pin", empleado.id, empleado.nombre, "Reset de PIN de " + objetivo.nombre);
    return r;
  } finally {
    lock.releaseLock();
  }
}

/** A diferencia de actualizarMiNombre() (que cada uno usa para su
 *  propio nombre), esta la usa quien gestiona el equipo para corregir
 *  el nombre de un colaborador o responsable de turno — mismo permiso
 *  que resetear el PIN. */
function editarNombreEmpleado(empleadoId, nombre, empleado) {
  const objetivo = _empleadoPorId(empleadoId);
  if (!objetivo) return { ok: false, error: "No se encontró ese empleado." };
  nombre = String(nombre || "").trim();
  if (!nombre) return { ok: false, error: "Falta el nombre." };

  let permitido = false;
  if (empleado.rol === "admin") permitido = true;
  else if (empleado.rol === "supervisor" && objetivo.rol !== "admin") permitido = true;
  else if (empleado.rol === "encargado" && (objetivo.rol === "colaborador" || objetivo.rol === "turno" || objetivo.rol === "produccion") && String(objetivo.local) === String(empleado.local)) permitido = true;
  if (!permitido) return { ok: false, error: "No tenés permiso para editar el nombre de ese empleado." };

  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const r = _actualizarCrudo("Empleados", empleadoId, { nombre: nombre });
    if (r.ok) _auditar("editar_nombre_empleado", empleado.id, empleado.nombre, "Nombre de \"" + objetivo.nombre + "\" -> \"" + nombre + "\"");
    return r;
  } finally {
    lock.releaseLock();
  }
}

/** Antes, para pasar a alguien de colaborador a turno (o viceversa) había
 *  que darlo de baja, eliminarlo y volver a darlo de alta — una encargada
 *  lo reportó como un trámite innecesario. Esto solo cambia Empleados.rol,
 *  nunca el local ni el PIN. Mismo criterio de "quién puede asignar qué
 *  rol" que altaEmpleado(): a propósito NO deja pasar a nadie a admin o
 *  supervisor desde acá (esos dos locales quedan sin `local`, y promover
 *  a alguien a gestión general es una decisión más grande que merece el
 *  alta normal, no un <select> de la fila). */
function cambiarRolEmpleado(empleadoId, nuevoRol, empleado) {
  const objetivo = _empleadoPorId(empleadoId);
  if (!objetivo) return { ok: false, error: "No se encontró ese empleado." };
  const puedeSerEncargado = objetivo.rol === "encargado" && (empleado.rol === "admin" || empleado.rol === "supervisor"); // admin/supervisor pueden cambiar al responsable de local (ej. pasarlo a turno) y sumar otro
  if (objetivo.rol !== "colaborador" && objetivo.rol !== "turno" && objetivo.rol !== "produccion" && !puedeSerEncargado) {
    return { ok: false, error: "Ese rol no se puede cambiar desde acá." };
  }
  if (["encargado", "turno", "colaborador", "produccion"].indexOf(nuevoRol) === -1) {
    return { ok: false, error: "Rol inválido." };
  }

  let permitido = false;
  if (empleado.rol === "admin" || empleado.rol === "supervisor") permitido = true;
  else if (empleado.rol === "encargado" && nuevoRol !== "encargado" && String(objetivo.local) === String(empleado.local)) permitido = true;
  if (!permitido) return { ok: false, error: "No tenés permiso para cambiar el rol de ese empleado." };

  if (nuevoRol === "produccion") {
    const filaLocalProd = _leerCrudo("Locales").filter((l) => String(l.nombre) === String(objetivo.local))[0];
    if (!filaLocalProd || _esVerdadero(filaLocalProd.produccion) !== true) {
      return { ok: false, error: "Ese local no tiene Producción activada." };
    }
  }

  if (nuevoRol === objetivo.rol) return { ok: true };

  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const r = _actualizarCrudo("Empleados", empleadoId, { rol: nuevoRol });
    if (r.ok) _auditar("cambiar_rol_empleado", empleado.id, empleado.nombre, "Rol de \"" + objetivo.nombre + "\": \"" + objetivo.rol + "\" -> \"" + nuevoRol + "\"");
    return r;
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================
   ADMIN — sabores y locales (alta/edición, solo admin)
============================================================ */

function adminSabor(sabor, empleado) {
  if (empleado.rol !== "admin") return { ok: false, error: "Solo un administrador puede editar los sabores." };
  if (!sabor || !String(sabor.nombre || "").trim()) return { ok: false, error: "Falta el nombre del sabor." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const todos = _leerCrudo("Sabores");
    const existente = sabor.id ? todos.filter((s) => String(s.id) === String(sabor.id))[0] : null;
    let orden = Number(sabor.orden) || 0;
    if (!existente && !orden) {
      orden = todos.reduce((max, s) => Math.max(max, Number(s.orden) || 0), 0) + 1;
    }
    const cambios = {
      nombre: sabor.nombre, tipo: sabor.tipo, minimo: Number(sabor.minimo) || 0,
      activo: sabor.activo !== false, orden: orden, categoria: sabor.categoria || "Cremas",
      peso: Number(sabor.peso) || 0, familia: sabor.familia || "vasquetas",
      cantidad_maestra: Number(sabor.cantidad_maestra) || 0,
    };
    // Países: solo si vienen en el pedido, para que un guardado que no los manda (ej. Desactivar) no los pise.
    if (sabor.paises !== undefined) cambios.paises = (Array.isArray(sabor.paises) ? sabor.paises : _listaPaises(sabor.paises)).join(",");
    if (sabor.paises_excluidos !== undefined) cambios.paises_excluidos = (Array.isArray(sabor.paises_excluidos) ? sabor.paises_excluidos : _listaPaises(sabor.paises_excluidos)).join(",");
    const r = existente ? _actualizarCrudo("Sabores", sabor.id, cambios) : _escribirCrudo("Sabores", cambios);
    if (r.ok) _auditar("admin_sabor", empleado.id, empleado.nombre, "Sabor " + r.id + " (" + sabor.nombre + ")");
    return r;
  } finally {
    lock.releaseLock();
  }
}

/** Borra de verdad un sabor que nunca se usó (creado por error o de prueba). Solo admin.
 *  Si ya tiene movimientos o figura en algún conteo se rechaza: borrarlo rompería el historial
 *  (los movimientos viejos quedarían sin nombre); en ese caso se desactiva o se saca del país. */
function eliminarSabor(saborId, empleado) {
  if (empleado.rol !== "admin") return { ok: false, error: "Solo un administrador puede eliminar sabores." };
  const id = String(saborId || "").trim();
  if (!id) return { ok: false, error: "Falta el sabor." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const sabor = _leerCrudo("Sabores").filter((s) => String(s.id) === id)[0];
    if (!sabor) return { ok: false, error: "No se encontró ese sabor." };
    const enItems = (texto) => {
      let o = {};
      try { o = JSON.parse(String(texto || "{}")) || {}; } catch (e) { o = {}; }
      return Object.prototype.hasOwnProperty.call(o, id);
    };
    const usado = _leerCrudo("Registros").some((r) => enItems(r.items)) || _leerCrudo("Stock").some((f) => enItems(f.base));
    if (usado) return { ok: false, error: "«" + sabor.nombre + "» ya tiene movimientos o conteos cargados: si lo borrás se rompe el historial. Desactivalo, o sacalo del país con «Elegir varios»." };
    const r = _eliminarCrudo("Sabores", id);
    if (r.ok) _auditar("eliminar_sabor", empleado.id, empleado.nombre, "Sabor " + id + " (" + sabor.nombre + ") eliminado");
    return r;
  } finally {
    lock.releaseLock();
  }
}

/** Suma o quita varios sabores a un país de una sola vez (solo admin).
 *  accion "agregar": el sabor pasa a venderse en ese país. "quitar": deja de venderse ahí.
 *  Un sabor de «todos los países» se maneja con paises_excluidos; uno «solo en…» con su lista. */
function saborPaisMasivo(ids, pais, accion, empleado) {
  if (empleado.rol !== "admin") return { ok: false, error: "Solo un administrador puede cambiar los países de un sabor." };
  pais = String(pais || "").trim();
  if (!pais) return { ok: false, error: "Falta el país." };
  if (accion !== "agregar" && accion !== "quitar") return { ok: false, error: "Acción inválida." };
  if (!Array.isArray(ids) || !ids.length) return { ok: false, error: "No hay sabores elegidos." };
  if (ids.length > 1000) return { ok: false, error: "Demasiados sabores en un solo cambio." };
  const quiero = {};
  ids.forEach((id) => { quiero[String(id)] = true; });
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const sheet = _sheet("Sabores");
    const datos = sheet.getDataRange().getValues();
    const headers = datos[0];
    const colId = headers.indexOf("id"), colP = headers.indexOf("paises"), colE = headers.indexOf("paises_excluidos");
    if (colId === -1 || colP === -1 || colE === -1) return { ok: false, error: "Faltan las columnas paises y paises_excluidos en la hoja Sabores." };
    const p = _normPais(pais);
    let cambiados = 0;
    for (let i = 1; i < datos.length; i++) {
      const id = String(datos[i][colId]);
      if (!quiero[id]) continue;
      let lista = _listaPaises(datos[i][colP]).filter((x) => x !== PAIS_NINGUNO);
      let excl = _listaPaises(datos[i][colE]);
      const esNinguno = _listaPaises(datos[i][colP]).indexOf(PAIS_NINGUNO) !== -1;
      const esTodos = !esNinguno && lista.length === 0;
      if (accion === "quitar") {
        if (esTodos) { if (!excl.some((x) => _normPais(x) === p)) excl.push(pais); }
        else lista = lista.filter((x) => _normPais(x) !== p);
      } else {
        excl = excl.filter((x) => _normPais(x) !== p);
        if (!esTodos && !lista.some((x) => _normPais(x) === p)) lista.push(pais);
      }
      const quedaNinguno = !esTodos && lista.length === 0;
      _escribirCeldaSinAdivinar(sheet.getRange(i + 1, colP + 1), _sanitizarCelda(quedaNinguno ? PAIS_NINGUNO : lista.join(",")));
      _escribirCeldaSinAdivinar(sheet.getRange(i + 1, colE + 1), _sanitizarCelda(excl.join(",")));
      cambiados++;
    }
    _auditar("sabor_pais_masivo", empleado.id, empleado.nombre, (accion === "agregar" ? "Sumó " : "Quitó ") + cambiados + " sabores " + (accion === "agregar" ? "a " : "de ") + pais);
    return { ok: true, cambiados: cambiados };
  } finally {
    lock.releaseLock();
  }
}

/** Cambia el mínimo de muchos sabores en una sola llamada (un rubro
 *  entero, o el mínimo por defecto de cada tipo). Solo admin. Escribe la
 *  columna "minimo" en una sola pasada, sin reemplazar el resto del sabor.
 *  cambios: [{id, minimo}] — el valor va por sabor, así sirve tanto para
 *  "todo el rubro en 6" como para "cada uno a su default". */
function minimoMasivo(cambios, detalle, empleado) {
  if (empleado.rol !== "admin") return { ok: false, error: "Solo un administrador puede cambiar los mínimos." };
  if (!Array.isArray(cambios) || cambios.length === 0) return { ok: false, error: "No hay sabores para cambiar." };
  if (cambios.length > 1000) return { ok: false, error: "Demasiados sabores en un solo cambio." };
  const porId = {};
  for (let k = 0; k < cambios.length; k++) {
    const c = cambios[k];
    const m = Number(c && c.minimo);
    if (!c || !c.id || !isFinite(m) || m < 0 || Math.floor(m) !== m) return { ok: false, error: "Mínimo inválido." };
    porId[String(c.id)] = m;
  }
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const sheet = _sheet("Sabores");
    const datos = sheet.getDataRange().getValues();
    const headers = datos[0];
    const colId = headers.indexOf("id");
    const colMin = headers.indexOf("minimo");
    if (colId === -1 || colMin === -1) return { ok: false, error: "Faltan columnas id/minimo en Sabores." };
    let actualizados = 0;
    for (let i = 1; i < datos.length; i++) {
      const clave = String(datos[i][colId]);
      if (!porId.hasOwnProperty(clave)) continue;
      _escribirCeldaSinAdivinar(sheet.getRange(i + 1, colMin + 1), _sanitizarCelda(porId[clave]));
      actualizados++;
    }
    _auditar("minimo_masivo", empleado.id, empleado.nombre, actualizados + " sabores" + (detalle ? " (" + detalle + ")" : ""));
    return { ok: true, actualizados: actualizados };
  } finally {
    lock.releaseLock();
  }
}

/** Todos los sabores, activos e inactivos — a diferencia de datos(),
 *  que solo devuelve los activos (lo que ve el personal para registrar
 *  movimientos). Solo admin: hace falta ver los inactivos para poder
 *  reactivarlos o corregirlos desde la pantalla de administración. */
function saboresAdmin(empleado) {
  if (empleado.rol !== "admin") return { ok: false, error: "Solo un administrador puede ver esto." };
  const sabores = _leerCrudo("Sabores")
    .map((s) => ({
      id: String(s.id), nombre: s.nombre, tipo: s.tipo, minimo: Number(s.minimo) || 0,
      orden: Number(s.orden) || 0, categoria: s.categoria || "Cremas", activo: _esVerdadero(s.activo) !== false,
      peso: Number(s.peso) || 0, familia: s.familia || "vasquetas", cantidad_maestra: Number(s.cantidad_maestra) || 0,
      paises: _listaPaises(s.paises), paises_excluidos: _listaPaises(s.paises_excluidos),
      peso_paises: (function () { try { return JSON.parse(String(s.peso_paises || "{}")) || {}; } catch (e) { return {}; } })(),
      nombre_paises: (function () { try { return JSON.parse(String(s.nombre_paises || "{}")) || {}; } catch (e) { return {}; } })(),
      categoria_paises: (function () { try { return JSON.parse(String(s.categoria_paises || "{}")) || {}; } catch (e) { return {}; } })(),
    }))
    .sort((a, b) => a.orden - b.orden);
  return { ok: true, sabores: sabores };
}

function adminLocal(local, empleado) {
  if (empleado.rol !== "admin") return { ok: false, error: "Solo un administrador puede editar los locales." };
  if (!local || !local.nombre) return { ok: false, error: "Falta el nombre del local." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const existente = _leerCrudo("Locales").filter((l) => String(l.nombre) === String(local.nombre))[0];
    const cambios = { grupo: local.grupo || "", activo: local.activo !== false };
    let r;
    if (existente) {
      const sheet = _sheet("Locales");
      const filas = sheet.getDataRange().getValues();
      const headers = filas[0];
      const colNombre = headers.indexOf("nombre");
      let idx = -1;
      for (let i = 1; i < filas.length; i++) if (String(filas[i][colNombre]) === String(local.nombre)) { idx = i; break; }
      headers.forEach((h, i) => { if (cambios[h] !== undefined) _escribirCeldaSinAdivinar(sheet.getRange(idx + 1, i + 1), cambios[h]); });
      r = { ok: true };
    } else {
      const sheet = _sheet("Locales");
      const headers = sheet.getDataRange().getValues()[0];
      const fila = Object.assign({ nombre: local.nombre }, cambios);
      const destino = sheet.getLastRow() + 1;
      headers.forEach((h, i) => _escribirCeldaSinAdivinar(sheet.getRange(destino, i + 1), fila[h] !== undefined ? fila[h] : ""));
      r = { ok: true };
    }
    _auditar("admin_local", empleado.id, empleado.nombre, "Local " + local.nombre);
    return r;
  } finally {
    lock.releaseLock();
  }
}

/** (1.135.0) Locales.kilos_conteo=SI («Kilos solo en conteos», piloto Oroño): el día a día va por vasqueta (sin pesar ni escáner)
 *  y los kilos se cargan solo en los conteos (inicial, parcial, cierre) y, como dato, en el Ingreso (los del remito). Si el local
 *  también tiene kilos_reales, manda kilos_reales y esto no aplica. */
function _kilosSoloConteo(fila) {
  return !!fila && _esVerdadero(fila.kilos_reales) !== true && _esVerdadero(fila.kilos_conteo) === true;
}

/** (1.118.0) Panel de locales (solo admin): opciones que se prenden y apagan por local, en vez de editar la hoja a mano. */
const LOCAL_OPCIONES = ["activo", "venta_dia", "control_equipos", "stock_valorizado", "ver_diferencias", "kilos_reales", "kilos_conteo", "escaner_salida", "escaner_conteo", "sin_escaner", "produccion", "ingreso_solo_produccion", "ajuste_stock", "lleva_insumos"]
  .concat(RUBROS_PEDIDO.map((r) => "lleva_" + r))
  .concat(["vasquetas", "baldes", "icepops", "glutenfree", "chocolateria"].map((r) => "produce_" + r));
/** (1.120.0) Rubros que fabrica un local: la columna Locales.produccion_rubros es una lista («vasquetas,icepops»; vacía = todos). En el panel se ven como un interruptor por rubro (produce_<rubro>). */
const RUBROS_PRODUCCION = ["vasquetas", "baldes", "icepops", "glutenfree", "chocolateria"];
function _produceDeFila(fila) { const l = _rubrosProduccion(fila && fila.produccion_rubros); return l.length ? l : RUBROS_PRODUCCION.slice(); }
/** Aplica los pedidos produce_<rubro> sobre la lista actual del local. Devuelve {lista, igual}: la lista nueva (en orden fijo) y si no cambia nada. */
function _aplicarProduce(fila, pedido) {
  const antes = _produceDeFila(fila);
  const set = antes.slice();
  Object.keys(pedido).forEach((k) => {
    if (k.indexOf("produce_") !== 0) return;
    const r = k.slice(8), i = set.indexOf(r);
    if (pedido[k] && i < 0) set.push(r);
    if (!pedido[k] && i >= 0) set.splice(i, 1);
  });
  const lista = RUBROS_PRODUCCION.filter((r) => set.indexOf(r) >= 0);
  return { lista: lista, igual: lista.join(",") === RUBROS_PRODUCCION.filter((r) => antes.indexOf(r) >= 0).join(",") };
}
const LOCAL_GRUPOS = ["Propios", "Franquicias"];
/** Valor de cada opción de un local. Vacío = su valor por defecto: «activo» y los rubros (lleva_…) arrancan en SÍ; el resto en NO. */
function _opcionesDeLocal(fila) {
  const o = {};
  const prod = _produceDeFila(fila);
  LOCAL_OPCIONES.forEach((k) => {
    if (k.indexOf("produce_") === 0) { o[k] = prod.indexOf(k.slice(8)) >= 0; return; }
    const v = _esVerdadero(fila[k]); o[k] = v === null ? (k === "activo" || (k.indexOf("lleva_") === 0 && k !== "lleva_insumos")) : v; // los insumos secos arrancan APAGADOS (vacío = no los lleva)
  });
  return o;
}
/** Cupo de dispositivos de un local (columna max_equipos: vacía o fuera de 1–20 = el de siempre). */
function _cupoDeFila(fila) { const n = Math.floor(Number(fila && fila.max_equipos)); return n >= 1 && n <= 20 ? n : EQUIPOS_MAX; }
function _cupoValido(v) { const n = Math.floor(Number(v)); return n >= 1 && n <= 20 && String(Math.floor(Number(v))) === String(Number(v)) ? n : 0; }
function _localPublico(l) { return { nombre: String(l.nombre).trim(), grupo: String(l.grupo || "").trim(), region: String(l.region || "").trim(), pais: _paisDeLocal(l), maxEquipos: _cupoDeFila(l), opciones: _opcionesDeLocal(l) }; }
function _soloAdminLocales(empleado) { return empleado.rol === "admin" ? null : { ok: false, error: "Solo un administrador puede editar los locales." }; }
function localesAdmin(empleado) {
  const e = _soloAdminLocales(empleado); if (e) return e;
  const filas = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() && _esVerdadero(l.operaciones) !== true);
  return { ok: true, locales: filas.map(_localPublico) };
}
/** Escribe valores en la fila de un local de la hoja Locales, por nombre de columna. Devuelve {ok} o {ok:false, error} si falta una columna. */
function _escribirEnLocal(nombre, valores) {
  const sheet = _sheet("Locales");
  const filas = sheet.getDataRange().getValues();
  const headers = filas[0].map((h) => String(h).trim());
  const colNombre = headers.indexOf("nombre");
  let idx = -1;
  for (let i = 1; i < filas.length; i++) if (String(filas[i][colNombre]).trim() === String(nombre).trim()) { idx = i; break; }
  if (idx < 0) return { ok: false, error: "No se encontró el local " + nombre + "." };
  if (valores.ajuste_stock !== undefined && headers.indexOf("ajuste_stock") < 0) { // (1.151.0) esta columna se crea sola la primera vez que se prende la opción
    if (sheet.getMaxColumns() <= headers.length) sheet.insertColumnAfter(sheet.getMaxColumns());
    sheet.getRange(1, headers.length + 1).setValue("ajuste_stock");
    headers.push("ajuste_stock");
  }
  const faltan = Object.keys(valores).filter((k) => headers.indexOf(k) < 0);
  if (faltan.length) return { ok: false, error: "Falta la columna «" + faltan.join("», «") + "» en la hoja Locales." };
  Object.keys(valores).forEach((k) => _escribirCeldaSinAdivinar(sheet.getRange(idx + 1, headers.indexOf(k) + 1), valores[k]));
  if (HOJAS_CACHE["Locales"]) _invalidarHojaCache("Locales");
  return { ok: true };
}
function _siNo(b) { return b ? "SI" : "NO"; }
function guardarLocalAdmin(local, opciones, grupo, region, pais, empleado, maxEquipos) {
  const e = _soloAdminLocales(empleado); if (e) return e;
  local = String(local || "").trim();
  if (!local) return { ok: false, error: "Falta el local." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const fila = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === local)[0];
    if (!fila || _esVerdadero(fila.operaciones) === true) return { ok: false, error: "No se encontró ese local." };
    const antes = _opcionesDeLocal(fila), valores = {}, detalle = [], pedidoProd = {};
    Object.keys(opciones || {}).forEach((k) => {
      if (LOCAL_OPCIONES.indexOf(k) === -1) return;
      const nuevo = opciones[k] === true || opciones[k] === "SI";
      if (k.indexOf("produce_") === 0) { pedidoProd[k] = nuevo; return; }
      if (nuevo !== antes[k]) { valores[k] = _siNo(nuevo); detalle.push(k + ": " + _siNo(antes[k]) + " → " + _siNo(nuevo)); }
    });
    if (Object.keys(pedidoProd).length) {
      const rp = _aplicarProduce(fila, pedidoProd);
      if (!rp.lista.length) return { ok: false, error: "Dejá al menos un rubro que produce el local." };
      if (!rp.igual) { valores.produccion_rubros = rp.lista.join(","); detalle.push("rubros que produce → " + rp.lista.join(", ")); }
    }
    if (grupo !== undefined && grupo !== null && String(grupo).trim() !== String(fila.grupo || "").trim()) {
      if (LOCAL_GRUPOS.indexOf(String(grupo).trim()) === -1) return { ok: false, error: "El tipo de local es Propios o Franquicias." };
      valores.grupo = String(grupo).trim(); detalle.push("grupo → " + valores.grupo);
    }
    if (region !== undefined && region !== null && String(region).trim().slice(0, 40) !== String(fila.region || "").trim()) { valores.region = String(region).trim().slice(0, 40); detalle.push("región → " + valores.region); }
    if (pais !== undefined && pais !== null && String(pais).trim().slice(0, 30) !== _paisDeLocal(fila)) { valores.pais = String(pais).trim().slice(0, 30); detalle.push("país → " + valores.pais); }
    if (maxEquipos !== undefined && maxEquipos !== null && maxEquipos !== "") {
      const c = _cupoValido(maxEquipos);
      if (!c) return { ok: false, error: "El cupo de dispositivos es un número de 1 a 20." };
      if (c !== _cupoDeFila(fila)) { valores.max_equipos = c; detalle.push("dispositivos permitidos: " + _cupoDeFila(fila) + " → " + c); }
    }
    if (!Object.keys(valores).length) return { ok: true, sinCambios: true };
    const r = _escribirEnLocal(local, valores);
    if (!r.ok) return r;
    _auditar("admin_local_opciones", empleado.id, empleado.nombre, local + ": " + detalle.join("; "));
    const nueva = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === local)[0];
    return { ok: true, local: _localPublico(nueva) };
  } finally {
    lock.releaseLock();
  }
}
function crearLocalAdmin(nombre, grupo, region, pais, empleado) {
  const e = _soloAdminLocales(empleado); if (e) return e;
  nombre = String(nombre || "").trim();
  if (nombre.length < 2 || nombre.length > 60) return { ok: false, error: "Poné el nombre del local (entre 2 y 60 letras)." };
  if (/[,|]/.test(nombre)) return { ok: false, error: "El nombre no puede llevar comas." };
  grupo = String(grupo || "Franquicias").trim();
  if (LOCAL_GRUPOS.indexOf(grupo) === -1) return { ok: false, error: "El tipo de local es Propios o Franquicias." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const ya = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim().toLowerCase() === nombre.toLowerCase())[0];
    if (ya) return { ok: false, error: "Ya existe un local con ese nombre." };
    const sheet = _sheet("Locales");
    const headers = sheet.getDataRange().getValues()[0].map((h) => String(h).trim());
    const base = { nombre: nombre, grupo: grupo, activo: "SI", region: String(region || "").trim().slice(0, 40), pais: String(pais || "Argentina").trim().slice(0, 30), control_equipos: "SI", venta_dia: "SI", max_equipos: 3 };
    RUBROS_PEDIDO.forEach((r) => { base["lleva_" + r] = "SI"; });
    if (headers.indexOf("pais") < 0) return { ok: false, error: "Falta la columna «pais» en la hoja Locales." };
    const destino = sheet.getLastRow() + 1;
    headers.forEach((h, i) => _escribirCeldaSinAdivinar(sheet.getRange(destino, i + 1), base[h] !== undefined ? base[h] : ""));
    if (HOJAS_CACHE["Locales"]) _invalidarHojaCache("Locales");
    _auditar("crear_local", empleado.id, empleado.nombre, nombre + " (" + grupo + ", " + base.pais + ")");
    const nueva = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === nombre)[0];
    return { ok: true, local: _localPublico(nueva || { nombre: nombre, grupo: grupo, region: base.region, pais: base.pais }) };
  } finally {
    lock.releaseLock();
  }
}
/** Cambia una o varias opciones en varios locales de una vez (hasta 200 por pedido). `opciones` = {clave: true|false}; sin eso, `clave`/`valor` (una sola). */
function localesAdminMasivo(locales, clave, valor, empleado, opciones, cupo) {
  const e = _soloAdminLocales(empleado); if (e) return e;
  let pedido = {};
  if (opciones && typeof opciones === "object" && Object.keys(opciones).length) Object.keys(opciones).forEach((k) => { pedido[k] = opciones[k] === true || opciones[k] === "SI"; });
  else if (clave) pedido[clave] = valor === true || valor === "SI";
  const claves = Object.keys(pedido);
  let cupoNuevo = 0;
  if (cupo !== undefined && cupo !== null && cupo !== "") { cupoNuevo = _cupoValido(cupo); if (!cupoNuevo) return { ok: false, error: "El cupo de dispositivos es un número de 1 a 20." }; }
  if ((!claves.length && !cupoNuevo) || claves.some((k) => LOCAL_OPCIONES.indexOf(k) === -1)) return { ok: false, error: "Esa opción no existe." };
  if (!Array.isArray(locales) || !locales.length) return { ok: false, error: "Elegí al menos un local." };
  if (locales.length > 200) return { ok: false, error: "Demasiados locales de una vez." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const filas = {};
    _leerCrudo("Locales").forEach((l) => { filas[String(l.nombre || "").trim()] = l; });
    const cambiados = [], iguales = [], noEncontrados = [];
    locales.forEach((n) => {
      n = String(n || "").trim();
      const f = filas[n];
      if (!f || _esVerdadero(f.operaciones) === true) { noEncontrados.push(n); return; }
      const antes = _opcionesDeLocal(f), valores = {};
      claves.forEach((k) => { if (k.indexOf("produce_") !== 0 && antes[k] !== pedido[k]) valores[k] = _siNo(pedido[k]); });
      if (claves.some((k) => k.indexOf("produce_") === 0)) {
        const rp = _aplicarProduce(f, pedido);
        if (!rp.lista.length) { noEncontrados.push(n + " (quedaría sin rubros que producir)"); return; }
        if (!rp.igual) valores.produccion_rubros = rp.lista.join(",");
      }
      if (cupoNuevo && _cupoDeFila(f) !== cupoNuevo) valores.max_equipos = cupoNuevo;
      if (!Object.keys(valores).length) { iguales.push(n); return; }
      const r = _escribirEnLocal(n, valores);
      if (!r.ok) { noEncontrados.push(n); return; }
      cambiados.push(n);
    });
    if (cambiados.length) _auditar("admin_local_masivo", empleado.id, empleado.nombre, claves.map((k) => k + " → " + _siNo(pedido[k])).concat(cupoNuevo ? ["dispositivos permitidos → " + cupoNuevo] : []).join("; ") + " en " + cambiados.length + " locales: " + cambiados.join(", ").slice(0, 400));
    return { ok: true, cambiados: cambiados.length, iguales: iguales.length, noEncontrados: noEncontrados };
  } finally {
    lock.releaseLock();
  }
}

/** (1.121.0) Informe de salud (solo admin): devuelve lo que escribe el auditor en la hoja «Alertas». Si la hoja todavía no existe,
 *  devuelve la lista vacía (no es un error). Solo lectura: nunca escribe. Las más nuevas primero, hasta 200. */
function informeAlertas(empleado) {
  const e = _soloAdminLocales(empleado); if (e) return e;
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Alertas");
  if (!sh) return { ok: true, alertas: [], sinHoja: true, backend: BACKEND_VERSION };
  const filas = _filasComoObjetos(sh).filter((f) => String(f.id || "").trim() !== "");
  const alertas = filas.map((f) => ({
    id: Number(f.id) || 0,
    ts: Number(f.ts) || 0,
    jornada: String(f.jornada || "").trim(),
    local: String(f.local || "").trim(),
    severidad: String(f.severidad || "").trim().toLowerCase(),
    regla: String(f.regla || "").trim(),
    titulo: String(f.titulo || "").trim(),
    detalle: String(f.detalle || "").trim(),
    sugerencia: String(f.sugerencia || "").trim(),
    estado: String(f.estado || "pendiente").trim().toLowerCase()
  })).sort((a, b) => b.id - a.id).slice(0, 200);
  return { ok: true, alertas: alertas, backend: BACKEND_VERSION };
}

/* ============================================================
   AUDITORÍA (solo admin): detecta en el período y los locales elegidos los problemas que se repiten y guarda
   la decisión tomada para cada uno. Solo LEE Registros/Sabores/Locales; lo único que escribe es la hoja «Decisiones».
   ============================================================ */
const AUD_NO_LOCALES = ["Operaciones", "Local prueba", "Dot simulado"];
const AUD_RUBROS = ["vasquetas", "baldes", "icepops", "glutenfree", "chocolateria", "pasteleria", "bolleria", "geladot"];

function _audTsDeJornada(iso, fin) {
  // 04:00 de Argentina (UTC-3) = 07:00 UTC. El fin es exclusivo (04:00 del día siguiente).
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || "")); if (!m) return 0;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], 7, 0, 0) + (fin ? 86400000 : 0);
}
function _audMediana(arr) { if (!arr.length) return 0; const a = arr.slice().sort((x, y) => x - y); const k = Math.floor(a.length / 2); return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2; }

function auditoriaDatos(p, empleado) {
  const e = _soloAdminLocales(empleado); if (e) return e;
  p = p || {};
  const hoy = _jornadaClave(Date.now());
  const hasta = /^\d{4}-\d{2}-\d{2}$/.test(String(p.hasta || "")) ? String(p.hasta) : hoy;
  let desde = /^\d{4}-\d{2}-\d{2}$/.test(String(p.desde || "")) ? String(p.desde) : "";
  if (!desde) desde = _jornadaClave(_audTsDeJornada(hasta, false) - 6 * 86400000 + 3600000);
  const t0 = _audTsDeJornada(desde, false), t1 = _audTsDeJornada(hasta, true);
  if (!t0 || !t1 || t1 <= t0) return { ok: false, error: "Revisá las fechas." };
  if (t1 - t0 > 62 * 86400000) return { ok: false, error: "Elegí un período de hasta 60 días." };
  const sel = Array.isArray(p.locales) ? p.locales.map((x) => String(x)) : [];
  const enSel = (l) => !AUD_NO_LOCALES.some((n) => n === l) && (!sel.length || sel.indexOf(l) !== -1);

  const sabores = {}; _leerCrudo("Sabores").forEach((s) => { sabores[String(s.id)] = s; });
  const rubroDe = (id) => { const s = sabores[String(id)]; return s ? _rubroDeSabor(s) : ""; };
  const regs = [];
  _leerCrudo("Registros").forEach((r) => {
    const ts = Number(r.ts) || 0; if (!ts || String(r.anulado_por || "").trim() !== "") return;
    const tipo = String(r.tipo || ""); if (tipo === "etiquetado") return;
    regs.push({ id: String(r.id), ts: ts, tipo: tipo, sub: String(r.subtipo || ""), local: String(r.local || "").trim(), items: _jsonObj(r.items, {}), venc: String(r.vencimientos || ""), emp: String(r.empleado || "") });
  });
  regs.sort((a, b) => a.ts - b.ts);
  const jor = (ts) => _jornadaClave(ts);
  const fmt = (ts) => Utilities.formatDate(new Date(ts), "America/Argentina/Buenos_Aires", "dd/MM HH:mm");
  const problemas = {};
  const agregar = (clave, nombre, sev, local, detalle, peso) => {
    if (!problemas[clave]) problemas[clave] = { clave: clave, nombre: nombre, severidad: sev, locales: {}, casos: 0 };
    const pr = problemas[clave]; pr.casos += (peso || 1);
    if (!pr.locales[local]) pr.locales[local] = [];
    if (pr.locales[local].length < 6) pr.locales[local].push(detalle);
  };

  // 1) Conteos en ráfaga: 3 o más conteos del mismo local en la misma jornada (o 3 en 60 minutos).
  const conteosPorLocalJor = {};
  regs.forEach((r) => {
    if (r.tipo !== "conteo" && !(r.tipo === "cambio" && r.sub === "conteo_parcial")) return;
    if (r.ts < t0 || r.ts >= t1 || !enSel(r.local)) return;
    const k = r.local + "|" + jor(r.ts); (conteosPorLocalJor[k] = conteosPorLocalJor[k] || []).push(r);
  });
  Object.keys(conteosPorLocalJor).forEach((k) => {
    const L = conteosPorLocalJor[k]; if (L.length < 3) return;
    const loc = k.split("|")[0], dia = k.split("|")[1];
    const dif = Math.round((L[L.length - 1].ts - L[0].ts) / 60000);
    agregar("rafaga", "Conteos en ráfaga", L.length >= 6 ? "r" : "n", loc, L.length + " conteos el " + dia.split("-").reverse().slice(0, 2).join("/") + " en " + dif + " min", 1);
  });

  // 2) Unidades equivocadas: cantidad muy por encima de lo habitual de ese producto (mediana de todos los locales).
  const med = _audMedianasUnidades(regs);
  regs.forEach((r) => {
    if (r.tipo !== "ingreso" && r.tipo !== "salida" && r.tipo !== "conteo") return;
    if (r.ts < t0 || r.ts >= t1 || !enSel(r.local)) return;
    Object.keys(r.items).forEach((id) => {
      const s = sabores[String(id)]; if (!s) return;
      const t = String(s.tipo || "v"); if (t === "g" || t === "k") return; // Geladot va en gramos y Crumble/Granella en kilos
      const q = Number(r.items[id]) || 0, m = med[id] || 0;
      if (q >= 300 && q > 5 * Math.max(m, 10)) agregar("unidades", "Unidades equivocadas", "r", r.local, String(s.nombre || id) + ": " + q + " (" + r.tipo + " del " + fmt(r.ts) + "; lo normal es ~" + Math.round(m) + ")", 1);
    });
  });

  // 3) Rubros pisados: un conteo completo deja en 0 un rubro que en el conteo anterior tenía stock.
  const ultConteo = {};
  regs.forEach((r) => {
    if (r.tipo !== "conteo") return;
    const prev = ultConteo[r.local];
    if (prev && r.ts >= t0 && r.ts < t1 && enSel(r.local)) {
      const suma = (items) => { const o = {}; Object.keys(items).forEach((id) => { const rb = rubroDe(id); if (!rb || rb === "geladot") return; o[rb] = (o[rb] || 0) + (Number(items[id]) || 0); }); return o; };
      const a = suma(prev.items), b = suma(r.items);
      Object.keys(a).forEach((rb) => { if (a[rb] >= 10 && !(b[rb] > 0)) agregar("pisados", "Rubros pisados", "n", r.local, rb + " pasó de " + a[rb] + " a 0 en el conteo del " + fmt(r.ts), 1); });
    }
    ultConteo[r.local] = r;
  });

  // 4) Salidas sin cargar: 3 o más jornadas seguidas sin ninguna salida en un local que sí tuvo movimiento en el período.
  const diasSal = {}, activo = {};
  regs.forEach((r) => {
    if (r.ts < t0 || r.ts >= t1 || !enSel(r.local)) return;
    activo[r.local] = true;
    if (r.tipo === "salida" && r.sub !== "transferencia") (diasSal[r.local] = diasSal[r.local] || {})[jor(r.ts)] = true;
  });
  const dias = []; for (let t = t0; t < t1; t += 86400000) dias.push(jor(t + 3600000));
  Object.keys(activo).forEach((loc) => {
    let racha = 0, mejor = 0;
    dias.forEach((d) => { if (diasSal[loc] && diasSal[loc][d]) racha = 0; else { racha++; if (racha > mejor) mejor = racha; } });
    if (mejor >= 3 && dias.length >= 5) agregar("sinsalidas", "Salidas sin cargar", mejor >= 5 ? "n" : "a", loc, mejor + " jornadas seguidas sin ninguna salida cargada", 1);
  });

  // 5) Datos mal cargados: vencimientos con año imposible.
  regs.forEach((r) => {
    if (r.ts < t0 || r.ts >= t1 || !enSel(r.local) || !r.venc) return;
    const ms = r.venc.match(/\b(\d{4})-\d{2}-\d{2}\b/g) || [];
    const mal = ms.filter((x) => +x.slice(0, 4) < 2020 || +x.slice(0, 4) > 2040);
    if (mal.length) agregar("datos", "Datos mal cargados", "a", r.local, "Vencimiento con año " + mal[0].slice(0, 4) + " (" + r.tipo + " del " + fmt(r.ts) + ")", 1);
  });

  const SEV = { r: 0, n: 1, a: 2 };
  const lista = Object.keys(problemas).map((k) => {
    const pr = problemas[k];
    const locs = Object.keys(pr.locales).map((l) => ({ local: l, detalle: pr.locales[l] })).sort((x, y) => y.detalle.length - x.detalle.length);
    return { clave: pr.clave, nombre: pr.nombre, severidad: pr.severidad, casos: pr.casos, cantLocales: locs.length, locales: locs.slice(0, 12) };
  }).sort((x, y) => (SEV[x.severidad] - SEV[y.severidad]) || (y.casos - x.casos));
  return { ok: true, desde: desde, hasta: hasta, locales: sel, problemas: lista, backend: BACKEND_VERSION };
}

const COLUMNAS_DECISIONES = ["id", "ts", "clave", "problema", "opcion", "titulo", "nota", "por", "desde", "hasta"];
function _hojaDecisiones() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName("Decisiones");
  if (!sh) {
    sh = ss.insertSheet("Decisiones");
    sh.getRange(1, 1, 1, COLUMNAS_DECISIONES.length).setValues([COLUMNAS_DECISIONES]).setFontWeight("bold").setBackground("#2A1E17").setFontColor("#FFFFFF");
    sh.setFrozenRows(1);
  }
  return sh;
}

function auditoriaDecisiones(empleado) {
  const e = _soloAdminLocales(empleado); if (e) return e;
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Decisiones");
  if (!sh) return { ok: true, decisiones: [] };
  const ult = {};
  _filasComoObjetos(sh).forEach((f) => { ult[String(f.clave)] = { clave: String(f.clave), problema: String(f.problema || ""), opcion: String(f.opcion), titulo: String(f.titulo || ""), nota: String(f.nota || ""), por: String(f.por || ""), ts: Number(f.ts) || 0, desde: String(f.desde || ""), hasta: String(f.hasta || "") }; });
  return { ok: true, decisiones: Object.keys(ult).map((k) => ult[k]).filter((d) => d.opcion !== "quitar") };
}

function auditoriaDecidir(clave, problema, opcion, titulo, nota, desde, hasta, empleado) {
  const e = _soloAdminLocales(empleado); if (e) return e;
  clave = String(clave || "").trim(); if (!/^[a-z]{3,20}$/.test(clave)) return { ok: false, error: "Problema inválido." };
  opcion = String(opcion || "").trim().slice(0, 20); if (!opcion) return { ok: false, error: "Elegí una propuesta." };
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = _hojaDecisiones();
    const id = Math.max(0, sh.getLastRow() - 1) + 1;
    sh.appendRow([id, Date.now(), clave, String(problema || "").slice(0, 80), opcion, String(titulo || "").slice(0, 160), String(nota || "").slice(0, 500), empleado.nombre || "", String(desde || ""), String(hasta || "")]);
    _auditar("auditoria_decision", empleado.id, empleado.nombre, clave + " → " + opcion);
  } finally { lock.releaseLock(); }
  return { ok: true };
}

/* ============================================================
   MOVIMIENTOS (solo admin, Operaciones): historial cronológico único de todos los locales + acciones de supervisión,
   con lo raro marcado «revisar»/«grave». Solo LEE (Registros, Sabores, Locales, Empleados, Auditoria); lo único que
   escribe es la hoja «MovRevisados» (quién marcó cada aviso como revisado).
   ============================================================ */
const MOV_MAX_ITEMS = 5000;
const MOV_AUDITORIA_TEXTOS = {
  reabrir_conteo_inicial: "Reabrió un conteo", cerrar_conteo_abierto: "Cerró un conteo abierto", cerrar_reapertura: "Cerró una reapertura",
  desbloquear_inventario: "Habilitó un reconteo", desbloquear_conteo_camara: "Desbloqueó el conteo de cámara", corregir_inventario: "Corrigió un conteo",
  conteo_parcial: "Conteo parcial", cancelar_pedido_conteo: "Canceló una solicitud de conteo", cerrar_conteo_rubro: "Cerró un rubro del conteo",
  reset_pin: "Reseteó un PIN", alta_empleado: "Alta de empleado", baja_empleado: "Baja de empleado", eliminar_empleado: "Eliminó un empleado",
  cambiar_rol_empleado: "Cambió un rol", editar_nombre_empleado: "Editó un nombre", admin_sabor: "Editó un sabor", eliminar_sabor: "Eliminó un sabor",
  admin_local: "Editó un local", admin_local_opciones: "Cambió opciones de un local", admin_local_masivo: "Cambió opciones de varios locales", crear_local: "Creó un local",
  toggle_sabor_local: "Prendió o apagó un sabor", sabor_pais_masivo: "Cambió sabores por país", minimo_masivo: "Cambió mínimos", produccion_sabores: "Cambió lo que produce un local",
  equipo_aprobado: "Aprobó un dispositivo", equipo_rechazado: "Rechazó un dispositivo", equipo_quitado: "Quitó un dispositivo", equipo_codigo_generado: "Generó un código de dispositivo",
  equipo_vinculado_admin: "Vinculó un dispositivo", eliminar_registro: "Borró un movimiento", anular_antes_de_conteo: "Anuló un movimiento anterior al conteo",
  cambio_sabor: "Cambio de sabor", cambiar_vencimiento: "Cambió un vencimiento", merma: "Merma", traslado_enviado: "Traslado enviado", traslado_recibido: "Traslado recibido",
  traslado_cancelado: "Canceló un traslado", devolucion_por_companero: "Devolución por un compañero",
  ajuste_pedido: "Pidió un ajuste de stock", ajuste_habilitado: "Habilitó un ajuste de stock", ajuste_rechazado: "Rechazó un ajuste de stock", ajuste_stock: "Ajuste de stock"
};
const MOV_AUDITORIA_OMITIR = ["anular", "etiquetar", "pin_bloqueado", "pin_creado", "login_gestion_sin_pin", "login_admin_codigo", "gestion_bloqueada", "cambio_pin_propio", "auditoria_decision", "modo_libre_movimiento"];
function _movAudTexto(accion) {
  if (MOV_AUDITORIA_TEXTOS[accion]) return MOV_AUDITORIA_TEXTOS[accion];
  if (accion.indexOf("pedir_conteo_") === 0) return "Pidió un conteo (" + accion.slice(13) + ")";
  if (accion.indexOf("traslado_diferencia_") === 0) return "Resolvió una diferencia de traslado";
  return accion;
}
function _movNum(n) { return String(Math.round(n * 100) / 100).replace(".", ","); }

/** Mediana de lo habitual por sabor (ingresos y salidas de todos los locales): la comparten Auditoría y Movimientos. */
function _audMedianasUnidades(regs) {
  const hist = {}, med = {};
  regs.forEach((r) => {
    if (r.tipo !== "ingreso" && r.tipo !== "salida") return;
    Object.keys(r.items).forEach((id) => { const q = Number(r.items[id]) || 0; if (q > 0) (hist[id] = hist[id] || []).push(q); });
  });
  Object.keys(hist).forEach((id) => { med[id] = _audMediana(hist[id]); });
  return med;
}

function _hojaMovRevisados(crear) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName("MovRevisados");
  if (!sh && crear) {
    sh = ss.insertSheet("MovRevisados");
    sh.getRange(1, 1, 1, 3).setValues([["clave", "quien", "ts"]]).setFontWeight("bold").setBackground("#2A1E17").setFontColor("#FFFFFF");
    sh.setFrozenRows(1);
  }
  return sh;
}

function _movRevisadosMapa() {
  const sh = _hojaMovRevisados(false), m = {};
  if (!sh) return m;
  _filasComoObjetos(sh).forEach((f) => { if (f.clave) m[String(f.clave)] = { q: String(f.quien || ""), ts: Number(f.ts) || 0 }; });
  return m;
}

function movimientosOperacion(p, empleado) {
  const e = _soloAdminLocales(empleado); if (e) return e;
  p = p || {};
  const hoy = _jornadaClave(Date.now());
  const hasta = /^\d{4}-\d{2}-\d{2}$/.test(String(p.hasta || "")) ? String(p.hasta) : hoy;
  let desde = /^\d{4}-\d{2}-\d{2}$/.test(String(p.desde || "")) ? String(p.desde) : "";
  if (!desde) desde = _jornadaClave(_audTsDeJornada(hasta, false) - 6 * 86400000 + 3600000);
  const t0 = _audTsDeJornada(desde, false), t1 = _audTsDeJornada(hasta, true);
  if (!t0 || !t1 || t1 <= t0) return { ok: false, error: "Revisá las fechas." };
  if (t1 - t0 > 62 * 86400000) return { ok: false, error: "Elegí un período de hasta 60 días." };

  const sabores = {}, listaSab = [];
  _leerCrudo("Sabores").forEach((s) => { sabores[String(s.id)] = s; listaSab.push(s); });
  const nombreSab = (id) => { const s = sabores[String(id)]; return s ? String(s.nombre || id) : "Sabor " + id; };
  const rubroDe = (id) => { const s = sabores[String(id)]; return s ? _rubroDeSabor(s) : ""; };
  const esGramos = (id) => { const s = sabores[String(id)]; return !!s && String(s.tipo || "") === "g"; };
  const roles = {}; try { _leerCrudo("Empleados").forEach((x) => { roles[String(x.id)] = String(x.rol || ""); }); } catch (err) { /* sin hoja */ }
  const fmtHM = (ts) => Utilities.formatDate(new Date(ts), "America/Argentina/Buenos_Aires", "dd/MM HH:mm");

  const crudos = [];
  _leerCrudo("Registros").forEach((r) => {
    const ts = Number(r.ts) || 0; if (!ts) return;
    const tipo = String(r.tipo || ""); if (tipo === "etiquetado") return;
    crudos.push({ id: String(r.id), ts: ts, tipo: tipo, sub: String(r.subtipo || ""), local: String(r.local || "").trim(), items: _jsonObj(r.items, {}), kilos: _jsonObj(r.kilos, {}), pesos: _jsonObj(r.pesos, {}),
      emp: String(r.empleado || ""), empId: String(r.empleadoId || ""), remito: String(r.remito || ""), motivo: String(r.motivo || ""),
      anPor: String(r.anulado_por || "").trim(), anTs: Number(r.anulado_ts) || 0, cargadoPor: String(r.cargado_por || "") });
  });
  crudos.sort((a, b) => a.ts - b.ts);
  const med = _audMedianasUnidades(crudos.filter((r) => !r.anPor));
  const revisados = _movRevisadosMapa();

  const salida = [];
  const jor = (ts) => _jornadaClave(ts);
  // Stock corrido por local (solo movimientos vigentes) para saber qué había antes de cada conteo.
  const stock = {}, ultConteoItems = {}, rafagaCuenta = {};
  const chocoPers = {}, chocoLocales = {};
  const anulPorDia = {}; // persona|jornada → [items]
  crudos.forEach((r) => {
    const st = stock[r.local] = stock[r.local] || {};
    const enPeriodo = r.ts >= t0 && r.ts < t1 && !AUD_NO_LOCALES.some((n) => n === r.local);
    const vigente = !r.anPor;
    const ids = Object.keys(r.items);
    const flags = [];
    if (vigente && enPeriodo && r.tipo === "conteo") {
      // (2) conteo que deja en 0 un sabor con 5 o más
      const rubrosContados = {}; ids.forEach((id) => { rubrosContados[rubroDe(id)] = true; });
      const ceros = [];
      Object.keys(st).forEach((id) => {
        const antes = Number(st[id]) || 0; if (antes < 5 || esGramos(id)) return;
        const cuenta = Object.prototype.hasOwnProperty.call(r.items, id) || rubrosContados[rubroDe(id)];
        if (cuenta && !(Number(r.items[id]) > 0)) ceros.push(nombreSab(id) + " " + antes + " → 0");
      });
      if (ceros.length) flags.push({ nivel: "grave", motivo: "Un conteo dejó en 0 " + (ceros.length === 1 ? "un sabor que tenía stock" : ceros.length + " sabores con stock") + ": " + ceros.slice(0, 3).join(", ") + (ceros.length > 3 ? "…" : ""), clave: r.id + "|cero" });
      // (3) ráfaga
      const k = r.local + "|" + jor(r.ts); rafagaCuenta[k] = (rafagaCuenta[k] || 0) + 1;
      // (4) números imposibles
      const imp = _conteoImposible(r.items, r.kilos, r.pesos, listaSab);
      if (imp) flags.push({ nivel: "grave", motivo: imp.replace(/^Revisá estos números, parecen un error de tipeo: /, "Números imposibles: "), clave: r.id + "|imposible" });
    }
    if (vigente && enPeriodo && r.tipo === "ingreso") {
      const imp = _kgVasqImposible(r.sub, r.items, r.kilos, listaSab.filter((s) => r.items[String(s.id)] !== undefined));
      if (imp) flags.push({ nivel: "grave", motivo: String(imp).replace(/^Revisá los kilos[^:]*: /, "Números imposibles: "), clave: r.id + "|imposible" });
    }
    if (vigente && enPeriodo && (r.tipo === "ingreso" || r.tipo === "salida" || r.tipo === "conteo")) {
      // (5) unidades equivocadas
      ids.forEach((id) => {
        const s = sabores[String(id)]; if (!s) return;
        const t = String(s.tipo || "v"); if (t === "g" || t === "k") return;
        const q = Number(r.items[id]) || 0, m = med[id] || 0;
        if (q >= 300 && q > 5 * Math.max(m, 10)) flags.push({ nivel: "revisar", motivo: "Unidades equivocadas: " + nombreSab(id) + " " + q + " (lo normal es ~" + Math.round(m) + ")", clave: r.id + "|unidades|" + id });
      });
    }
    // Actualiza el stock corrido (solo lo vigente)
    if (vigente) {
      if (r.tipo === "conteo") {
        const rc = {}; ids.forEach((id) => { rc[rubroDe(id)] = true; });
        Object.keys(st).forEach((id) => { if (!Object.prototype.hasOwnProperty.call(r.items, id) && rc[rubroDe(id)]) st[id] = 0; });
        ids.forEach((id) => { st[id] = Number(r.items[id]) || 0; });
      } else if (r.tipo === "ingreso" || r.tipo === "cambio") ids.forEach((id) => { st[id] = (Number(st[id]) || 0) + (Number(r.items[id]) || 0); });
      else if (r.tipo === "salida") ids.forEach((id) => { st[id] = (Number(st[id]) || 0) - (Number(r.items[id]) || 0); });
    }
    if (!enPeriodo) return;
    // Armado del ítem
    let kind = r.tipo, etiqueta = r.tipo;
    if (r.anPor) { kind = "anulado"; etiqueta = "anulado"; }
    else if (r.tipo === "conteo") { kind = "conteo"; etiqueta = "conteo"; }
    else if (r.tipo === "cambio") { kind = r.sub === "conteo_parcial" ? "conteo" : "cambio"; etiqueta = r.sub === "ajuste_camara" ? "ajuste de cámara" : r.sub === "conteo_parcial" ? "conteo parcial" : "cambio de sabor"; }
    else if (r.tipo === "ingreso") {
      if (r.sub === "devolucion") { kind = "ingreso"; etiqueta = "devolución"; } else if (r.sub === "produccion") { kind = "ingreso"; etiqueta = "producción"; }
      else if (r.sub === "transferencia") { kind = "ingreso"; etiqueta = "transferencia recibida"; } else { kind = "ingreso"; etiqueta = "ingreso"; }
    } else if (r.tipo === "salida") {
      if (r.sub === "desperdicio") { kind = "salida"; etiqueta = "desperdicio"; }
      else if (r.sub === "venta" || r.sub === "giftcard" || r.sub === "sincargo" || r.sub === "baja") { kind = "evento"; etiqueta = ({ venta: "venta del día", giftcard: "gift card", sincargo: "sin cargo", baja: "baja" })[r.sub]; }
      else if (r.sub === "transferencia") { kind = "salida"; etiqueta = "transferencia enviada"; }
      else if (r.sub === "evento") { kind = "salida"; etiqueta = "evento / food truck"; } else { kind = "salida"; etiqueta = "salida"; }
    }
    const partes = ids.filter((id) => Number(r.items[id]) !== 0).slice(0, 3).map((id) => {
      const q = Number(r.items[id]) || 0;
      return nombreSab(id) + " " + (esGramos(id) ? _movNum(q / 1000) + " kg" : (r.tipo === "cambio" && q > 0 ? "+" : "") + q);
    });
    let resumen = partes.join(" · ") + (ids.length > 3 ? " · +" + (ids.length - 3) + " más" : "");
    if (!resumen) resumen = "Sin detalle";
    let kg = 0; Object.keys(r.kilos).forEach((id) => { kg += Number(r.kilos[id]) || 0; });
    if (kg > 0 && r.tipo !== "cambio") resumen += " · " + _movNum(kg) + " kg";
    if (r.remito && r.tipo === "ingreso" && r.sub !== "devolucion") resumen = "Remito " + r.remito + " · " + resumen;
    if (r.anPor) resumen += " · anulado por " + r.anPor + (r.motivo ? " (" + r.motivo + ")" : "");
    const item = { id: r.id, local: r.local, ts: r.ts, empleado: r.emp, rol: roles[r.empId] || "", kind: kind, etiqueta: etiqueta, resumen: resumen, ids: ids.slice(0, 40), flags: flags, sup: false };
    if (r.cargadoPor) item.cargadoPor = r.cargadoPor;
    if (!r.anPor && r.tipo === "salida" && (r.sub === "venta" || r.sub === "giftcard" || r.sub === "sincargo" || r.sub === "baja")) {
      item.choco = true;
      if (!AUD_NO_LOCALES.some((n) => n === r.local)) {
        const k = r.emp + "|" + r.local, c = chocoPers[k] || (chocoPers[k] = { empleado: r.emp, local: r.local, n: 0, ultimoTs: 0 });
        c.n++; if (r.ts > c.ultimoTs) c.ultimoTs = r.ts;
        chocoLocales[r.local] = true;
      }
    }
    if (r.anPor) { item.anuladoPor = r.anPor; item.anuladoTs = r.anTs; const d = r.anPor + "|" + jor(r.anTs || r.ts); (anulPorDia[d] = anulPorDia[d] || []).push(item); }
    item._rafaga = r.tipo === "conteo" && vigente ? r.local + "|" + jor(r.ts) : "";
    salida.push(item);
  });
  // (1) 3 o más anulaciones de la misma persona el mismo día
  Object.keys(anulPorDia).forEach((d) => {
    const L = anulPorDia[d]; if (L.length < 3) return;
    L.forEach((it) => it.flags.push({ nivel: "revisar", motivo: L.length + " anulaciones el mismo día de la misma persona", clave: it.id + "|anulaciones" }));
  });
  // (3) conteos en ráfaga
  salida.forEach((it) => {
    if (it._rafaga && rafagaCuenta[it._rafaga] >= 3) it.flags.push({ nivel: "revisar", motivo: rafagaCuenta[it._rafaga] + " conteos el mismo día en este local", clave: it.id + "|rafaga" });
    delete it._rafaga;
  });

  // Locales sin cargar: movimientos en los últimos 30 días hasta el final del período y ninguna salida en las últimas 3 jornadas.
  const locales = {}; try { _leerCrudo("Locales").forEach((l) => { locales[String(l.nombre || "").trim()] = l; }); } catch (err) { /* sin hoja */ }
  const corte3 = t1 - 3 * 86400000, hace30 = t1 - 30 * 86400000, activos = {}, conSalida = {};
  crudos.forEach((r) => {
    if (r.anPor || r.ts >= t1 || r.ts < hace30 || AUD_NO_LOCALES.some((n) => n === r.local)) return;
    activos[r.local] = true;
    if (r.ts >= corte3 && r.tipo === "salida" && r.sub !== "transferencia") conSalida[r.local] = true;
  });
  let sinCargar = 0;
  Object.keys(activos).forEach((loc) => {
    const l = locales[loc];
    if (l && (_esVerdadero(l.activo) === false || _esVerdadero(l.deposito) === true || _esVerdadero(l.operaciones) === true)) return;
    if (conSalida[loc]) return;
    sinCargar++;
    salida.push({ id: "sin-" + loc, local: loc, ts: t1 - 1, empleado: "", rol: "", kind: "sincargar", etiqueta: "sin cargar", resumen: "Sin salidas cargadas en las últimas 3 jornadas", ids: [], sup: false,
      flags: [{ nivel: "revisar", motivo: "Local sin cargar: 3 jornadas seguidas sin ninguna salida", clave: "sin-cargar|" + loc + "|" + hasta }] });
  });

  // Chocolatería: quién carga y qué locales con venta del día no cargaron nada en el período.
  const chocoCargas = Object.keys(chocoPers).map((k) => chocoPers[k]).sort((a, b) => b.n - a.n || b.ultimoTs - a.ultimoTs);
  const chocoSinCargar = Object.keys(locales).filter((nom) => {
    const l = locales[nom];
    if (!nom || AUD_NO_LOCALES.some((n) => n === nom)) return false;
    if (_esVerdadero(l.activo) === false || _esVerdadero(l.deposito) === true || _esVerdadero(l.operaciones) === true) return false;
    if (_esVerdadero(l.venta_dia) !== true || _esVerdadero(l.lleva_chocolateria) === false) return false;
    return !chocoLocales[nom];
  }).sort();

  // Acciones de supervisión (bitácora)
  try {
    const nombresLocal = Object.keys(locales).sort((a, b) => b.length - a.length);
    _leerCrudo("Auditoria").forEach((a, i) => {
      const ts = Number(a.ts) || 0; if (ts < t0 || ts >= t1) return;
      const accion = String(a.accion || ""); if (!accion || MOV_AUDITORIA_OMITIR.indexOf(accion) !== -1) return;
      const rol = roles[String(a.actorId || "")] || "";
      if (rol && rol !== "admin" && rol !== "supervisor") return;
      const detalle = String(a.detalle || "");
      const loc = nombresLocal.filter((n) => n && detalle.indexOf(n) !== -1)[0] || "";
      salida.push({ id: "aud-" + ts + "-" + i, local: loc, ts: ts, empleado: String(a.actor || ""), rol: rol, kind: "sup", etiqueta: _movAudTexto(accion), resumen: detalle.slice(0, 240), ids: [], flags: [], sup: true, accion: accion });
    });
  } catch (err) { /* sin bitácora */ }

  salida.sort((a, b) => b.ts - a.ts);
  let truncado = false;
  if (salida.length > MOV_MAX_ITEMS) { salida.length = MOV_MAX_ITEMS; truncado = true; }
  let paraRevisar = 0;
  salida.forEach((it) => {
    it.flags.forEach((f) => { const rv = revisados[f.clave]; if (rv) f.revisado = rv; });
    const pend = it.flags.filter((f) => !f.revisado).length;
    it.pendiente = pend > 0;
    if (it.pendiente) paraRevisar++;
  });
  return { ok: true, desde: desde, hasta: hasta, items: salida, paraRevisar: paraRevisar, sinCargar: sinCargar, choco: { cargas: chocoCargas, sinCargar: chocoSinCargar }, truncado: truncado, backend: BACKEND_VERSION };
}

function movimientoRevisado(clave, empleado) {
  const e = _soloAdminLocales(empleado); if (e) return e;
  clave = String(clave || "").trim();
  if (!clave || clave.length > 160) return { ok: false, error: "Falta el aviso." };
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    if (_movRevisadosMapa()[clave]) return { ok: true, revisado: _movRevisadosMapa()[clave] };
    const sh = _hojaMovRevisados(true), ts = Date.now();
    sh.appendRow([clave, empleado.nombre || "", ts]);
    _auditar("movimiento_revisado", empleado.id, empleado.nombre, clave);
    return { ok: true, revisado: { q: empleado.nombre || "", ts: ts } };
  } finally { lock.releaseLock(); }
}

/** El Resp. de local prende/apaga qué sabores del catálogo tiene SU
 *  local (ej. Baldes, en un local que no los vende) — a diferencia de
 *  adminSabor/adminLocal, esto NO es solo-admin: lo puede ajustar el
 *  responsable de ese local y un admin parado DENTRO de ese local (pedido
 *  de Gabi 20/10/2026). Supervisor no. Admin desde Operaciones no (ahí no
 *  hay local elegido). Guarda en Locales.sabores_excluidos
 *  (ids separados por coma); si esa columna todavía no existe en la
 *  hoja, avisa en vez de fallar silencioso. */
/** Guarda qué sabores fabrica un local (Locales.produccion_sabores). Misma regla de permisos que
 *  toggleSaborLocal: Responsable de ese local o admin. Solo en locales con Producción activada. */
function guardarProduccionSabores(local, ids, empleado) {
  if (!local) return { ok: false, error: "Falta el local." };
  const esResponsableDeEse = empleado.rol === "encargado" && _esDeLocal(empleado, local);
  if (!esResponsableDeEse && empleado.rol !== "admin") {
    return { ok: false, error: "Solo el responsable de ese local o un admin dentro de ese local puede ajustar esto." };
  }
  const lista = Array.isArray(ids) ? ids.map((x) => String(x).trim()).filter(Boolean) : [];
  const unicos = lista.filter((x, i) => lista.indexOf(x) === i);
  if (!unicos.length) return { ok: false, error: "Dejá al menos un sabor que producís." };
  const validos = {};
  _leerCrudo("Sabores").forEach((s) => { validos[String(s.id)] = true; });
  const raros = unicos.filter((x) => !validos[x]);
  if (raros.length) return { ok: false, error: "Hay sabores que no existen: " + raros.join(", ") + "." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const sheet = _sheet("Locales");
    const filas = sheet.getDataRange().getValues();
    const headers = filas[0];
    const colNombre = headers.indexOf("nombre");
    const colProd = headers.indexOf("produccion_sabores");
    if (colProd === -1) {
      return { ok: false, error: "Falta la columna 'produccion_sabores' en la hoja Locales — hay que agregarla (ver apps-script/README.md)." };
    }
    let idx = -1;
    for (let i = 1; i < filas.length; i++) if (String(filas[i][colNombre]).trim() === String(local).trim()) { idx = i; break; }
    if (idx === -1) return { ok: false, error: "No se encontró ese local." };
    const colProduccion = headers.indexOf("produccion");
    if (colProduccion === -1 || _esVerdadero(filas[idx][colProduccion]) !== true) {
      return { ok: false, error: "Este local no tiene Producción activada." };
    }
    _escribirCeldaSinAdivinar(sheet.getRange(idx + 1, colProd + 1), unicos.join(","));
    _invalidarCacheDatos(local);
    _auditar("produccion_sabores", empleado.id, empleado.nombre, "Sabores que produce " + local + ": " + unicos.join(","));
    return { ok: true, ids: unicos };
  } finally {
    lock.releaseLock();
  }
}

function toggleSaborLocal(saborId, local, empleado) {
  if (!saborId) return { ok: false, error: "Falta el sabor." };
  if (!local) return { ok: false, error: "Falta el local." };
  const esResponsableDeEse = empleado.rol === "encargado" && _esDeLocal(empleado, local);
  if (!esResponsableDeEse && empleado.rol !== "admin") {
    return { ok: false, error: "Solo el responsable de ese local o un admin dentro de ese local puede ajustar esto." };
  }
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const sheet = _sheet("Locales");
    const filas = sheet.getDataRange().getValues();
    const headers = filas[0];
    const colNombre = headers.indexOf("nombre");
    const colExcluidos = headers.indexOf("sabores_excluidos");
    if (colExcluidos === -1) {
      return { ok: false, error: "Falta la columna 'sabores_excluidos' en la hoja Locales — hay que agregarla (ver apps-script/README.md)." };
    }
    let idx = -1;
    for (let i = 1; i < filas.length; i++) if (String(filas[i][colNombre]) === String(local)) { idx = i; break; }
    if (idx === -1) return { ok: false, error: "No se encontró ese local." };
    const colOperaciones = headers.indexOf("operaciones");
    if (colOperaciones !== -1 && _esVerdadero(filas[idx][colOperaciones]) === true) {
      return { ok: false, error: "Operaciones no tiene sabores por local." };
    }
    const filaObj = {}; headers.forEach((h, i) => { filaObj[h] = filas[idx][i]; });
    const saborFila = _leerCrudo("Sabores").filter((x) => String(x.id) === String(saborId))[0];
    if (saborFila && _rubrosApagados(filaObj).indexOf(_rubroDeSabor(saborFila)) !== -1) {
      return { ok: false, error: "Ese rubro está apagado para este local (lo maneja el supervisor en la planilla, columna lleva_...)." };
    }
    const actuales = String(filas[idx][colExcluidos] || "").split(",").map((x) => x.trim()).filter(Boolean);
    const pos = actuales.indexOf(String(saborId));
    let excluido;
    if (pos === -1) { actuales.push(String(saborId)); excluido = true; }
    else { actuales.splice(pos, 1); excluido = false; }
    _escribirCeldaSinAdivinar(sheet.getRange(idx + 1, colExcluidos + 1), actuales.join(","));
    _invalidarCacheDatos(local);
    _auditar("toggle_sabor_local", empleado.id, empleado.nombre, (excluido ? "Desactivó" : "Reactivó") + " el sabor " + saborId + " en " + local);
    return { ok: true, excluido: excluido };
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================
   AUDITORÍA
============================================================ */

function _auditar(accion, actorId, actorNombre, detalle) {
  // Toda acción administrativa deja constancia DESPUÉS de escribir: es el momento seguro para descartar las copias
  // de pocos segundos de Empleados/Sabores/Locales (cierra el hueco de un sondeo que las rearmó con datos viejos).
  Object.keys(HOJAS_CACHE).forEach(_invalidarHojaCache);
  try {
    _escribirCrudo("Auditoria", { ts: Date.now(), fecha_hora: Utilities.formatDate(new Date(), "America/Argentina/Buenos_Aires", "dd/MM/yyyy HH:mm:ss"), accion: accion, actorId: actorId, actor: actorNombre, detalle: detalle || "" });
  } catch (err) {
    // La auditoría nunca debe tumbar la operación principal.
  }
}

/* ============================================================
   HELPERS genéricos de hoja (mismo patrón que luccianos-academy)
============================================================ */

function _sheet(nombre) {
  // Quien pide la hoja "en crudo" puede escribirla: se descarta lo que se había memorizado de ella.
  delete _MEMO_HOJAS[nombre];
  if (HOJAS_CACHE[nombre]) _invalidarHojaCache(nombre);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombre);
  if (!sheet) throw new Error("No existe la hoja '" + nombre + "'.");
  return sheet;
}

/** Locales y Sabores se leían de 3 a 5 veces por pedido (login, datos, control de equipos...), cada una una ida
 *  a Sheets. Se memorizan SOLO durante este pedido (cada ejecución arranca vacía) y se descartan apenas
 *  alguien pide la hoja con _sheet() (ahí puede escribirla), así no se puede leer un dato viejo. */
const _MEMO_HOJAS = {};
const _HOJAS_MEMO = ["Locales", "Sabores"];

/** Cache ENTRE pedidos de las hojas que casi no cambian (segundos de vida). Antes cada pedido —incluido el sondeo de
 *  30 s de cada tablet— releía la hoja Empleados entera solo para validar la sesión, y cada cambio de local releía
 *  Sabores y Locales. Lo usan SOLO la validación de sesión y datos(); todo lo que escribe sigue leyendo la hoja real.
 *  Se descarta apenas alguien pide la hoja con _sheet() (ahí puede escribirla) y después de escribirla. Lo que se
 *  edite a mano en la planilla se ve en hasta ese tiempo. */
const HOJAS_CACHE = { Empleados: 15, Sabores: 30, Locales: 30 };
function _invalidarHojaCache(nombre) {
  try {
    const cache = CacheService.getScriptCache(), key = "hoja_" + nombre;
    const n = Number(cache.get(key + "#n") || 0);
    const claves = [key + "#n"];
    for (let i = 0; i < n; i++) claves.push(key + "#" + i);
    cache.removeAll(claves);
  } catch (err) { /* no crítico */ }
}
function _leerCrudoCache(hoja) {
  const seg = HOJAS_CACHE[hoja];
  if (!seg) return _leerCrudo(hoja);
  const cache = CacheService.getScriptCache(), key = "hoja_" + hoja;
  try {
    const t = _cacheLeerGrande(cache, key);
    if (t) return JSON.parse(t);
  } catch (err) { /* sin cache: se lee la hoja */ }
  const filas = _leerCrudo(hoja);
  try { _cachePonerGrande(cache, key, JSON.stringify(filas), seg); } catch (err) { /* no crítico */ }
  return filas;
}

/** Rubros que un local puede apagar entero: una columna Locales.lleva_<rubro> por rubro.
 *  Vacío = lo lleva (como siempre); NO = no lo lleva y desaparece de ese local. Baldes son tipo "b" (familia vasquetas). */
const RUBROS_LOCAL = ["vasquetas", "baldes", "icepops", "glutenfree", "chocolateria", "pasteleria", "bolleria", "geladot"];
function _rubroDeSabor(s) { const t = String(s.tipo || "v"); return t === "b" ? "baldes" : t === "g" ? "geladot" : String(s.familia || "vasquetas"); }
function _rubrosApagados(fila) { return fila ? RUBROS_LOCAL.filter((r) => _esVerdadero(fila["lleva_" + r]) === false) : []; }
/** Ids que el local no ve: los de sabores_excluidos (a mano o desde la app) + todos los de los rubros apagados. */
function _excluidosDelLocal(fila, sabores) {
  const manual = fila ? String(fila.sabores_excluidos || "").split(",").map((x) => x.trim()).filter(Boolean) : [];
  const ap = _rubrosApagados(fila);
  // (1.150.0) Insumos secos: a diferencia del resto, vacío = NO lo lleva (lleva_insumos=SI para prenderlo).
  const sinInsumos = _esVerdadero(fila && fila.lleva_insumos) !== true;
  const insumosIds = sinInsumos ? (sabores || []).filter((x) => String(x.familia || "") === "insumos").map((x) => String(x.id)) : [];
  if (!ap.length) return manual.concat(insumosIds.filter((id) => manual.indexOf(id) === -1));
  const porRubro = (sabores || []).filter((x) => ap.indexOf(_rubroDeSabor(x)) !== -1).map((x) => String(x.id));
  return manual.concat(porRubro.concat(insumosIds).filter((id) => manual.indexOf(id) === -1));
}

function _esVerdadero(v) {
  if (v === true) return true;
  if (v === false) return false;
  const s = String(v == null ? "" : v).trim().toUpperCase();
  if (s === "") return null;
  return s === "SI" || s === "TRUE" || s === "1";
}

function _celdaComoTexto(v) {
  if (v instanceof Date) return v.getTime();
  return v;
}

function _filasComoObjetos(sheet) {
  const datos = sheet.getDataRange().getValues();
  if (datos.length < 2) return [];
  const headers = datos[0];
  return datos.slice(1)
    .filter((fila) => fila.some((c) => c !== ""))
    .map((fila) => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = _celdaComoTexto(fila[i]); });
      return obj;
    });
}

function _leerCrudo(hoja) {
  if (_HOJAS_MEMO.indexOf(hoja) === -1) {
    // Leer no invalida el cache entre pedidos (eso solo lo hace quien pide la hoja con _sheet() para escribir).
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(hoja);
    if (!sh) throw new Error("No existe la hoja '" + hoja + "'.");
    return _filasComoObjetos(sh);
  }
  if (!_MEMO_HOJAS[hoja]) {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(hoja);
    if (!sheet) throw new Error("No existe la hoja '" + hoja + "'.");
    _MEMO_HOJAS[hoja] = _filasComoObjetos(sheet);
  }
  // Copias sueltas: quien llama puede modificar los objetos sin ensuciar lo memorizado.
  return _MEMO_HOJAS[hoja].map((f) => Object.assign({}, f));
}

/** Como _leerCrudo, pero solo lee las últimas `maxFilas` filas en vez de
 *  la hoja entera — para chequeos que solo necesitan historial reciente
 *  (ej. no duplicar un movimiento de la cola offline, que siempre se
 *  reintenta a los pocos segundos/minutos, nunca meses después). En
 *  Registros, que acumula el historial de los 35 locales juntos, leer
 *  la hoja entera en cada salida/ingreso/conteo es lo que más lentitud
 *  genera a medida que crece. */
function _leerUltimasFilas(hoja, maxFilas) {
  const sheet = _sheet(hoja);
  const ultimaFila = sheet.getLastRow();
  if (ultimaFila < 2) return [];
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const desde = Math.max(2, ultimaFila - maxFilas + 1);
  const datos = sheet.getRange(desde, 1, ultimaFila - desde + 1, sheet.getLastColumn()).getValues();
  return datos
    .filter((fila) => fila.some((c) => c !== ""))
    .map((fila) => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = _celdaComoTexto(fila[i]); });
      return obj;
    });
}

function _sanitizarCelda(v) {
  if (v === true) return "SI";
  if (v === false) return "NO";
  if (v === null || v === undefined) return "";
  return v;
}

/** Fuerza formato de texto plano antes de escribir — evita que Sheets
 *  "adivine" el tipo de celda (fechas, números con coma decimal, etc.)
 *  en columnas que son JSON, ids o listas separadas por coma. */
function _escribirCeldaSinAdivinar(celda, valor) {
  if (typeof valor === "string") celda.setNumberFormat("@");
  celda.setValue(valor);
}

/** IDs correlativos que nunca se reciclan (se guarda el máximo
 *  histórico en Script Properties), así un id borrado no se le
 *  hereda por accidente a un registro nuevo. */
function _proximoId(sheet) {
  const props = PropertiesService.getScriptProperties();
  const clave = "proximoId_" + sheet.getName();
  const maxGuardado = Number(props.getProperty(clave)) || 0;
  let maxActual = maxGuardado;
  // Registros y Auditoria acumulan miles de filas: ahí se confía en el contador guardado. En Sabores y
  // Empleados (chicas) se vuelve a mirar el mayor id real, porque a veces se cargan filas a mano en la planilla.
  if (!maxGuardado || ["Sabores", "Empleados"].indexOf(sheet.getName()) !== -1) {
    // Primera vez que esta hoja pide un id: todavía no hay nada guardado en
    // Script Properties, así que la escaneamos una única vez para arrancar
    // el correlativo. De ahí en más ya queda guardado acá y no hace falta
    // releer la hoja entera (que puede tener miles de filas en Registros)
    // en cada alta — eso era lo que hacía cada vez más lento registrar
    // una salida/ingreso a medida que se acumulaba historial.
    const datos = sheet.getDataRange().getValues();
    const headers = datos[0];
    const colId = headers.indexOf("id");
    for (let i = 1; i < datos.length; i++) {
      const v = Number(datos[i][colId]);
      if (v > maxActual) maxActual = v;
    }
  }
  const nuevoId = maxActual + 1;
  props.setProperty(clave, String(nuevoId));
  return nuevoId;
}

/** Arma la fila (valores + formatos) para escribirla de una sola vez
 *  en vez de una llamada a Sheets por columna — con ~14 columnas en
 *  Registros, eso eran hasta 28 idas y vueltas por cada salida/ingreso/
 *  conteo, y era lo que más demoraba "Guardando…" cuando la planilla
 *  tenía varios locales escribiendo a la vez. */
function _filaParaEscribir(headers, filaCompleta) {
  const valores = [];
  const formatos = [];
  headers.forEach((h) => {
    const valor = filaCompleta[h] !== undefined ? _sanitizarCelda(filaCompleta[h]) : "";
    valores.push(valor);
    formatos.push(typeof valor === "string" ? "@" : "General");
  });
  return { valores: valores, formatos: formatos };
}

function _escribirFilaCompleta(sheet, headers, filaCompleta) {
  const destino = sheet.getLastRow() + 1;
  const { valores, formatos } = _filaParaEscribir(headers, filaCompleta);
  const rango = sheet.getRange(destino, 1, 1, headers.length);
  rango.setNumberFormats([formatos]);
  rango.setValues([valores]);
}

function _escribirCrudo(hoja, fila) {
  const sheet = _sheet(hoja);
  const headers = sheet.getDataRange().getValues()[0];
  const nuevoId = _proximoId(sheet);
  const filaCompleta = Object.assign({}, fila, { id: nuevoId });
  _escribirFilaCompleta(sheet, headers, filaCompleta);
  if (HOJAS_CACHE[hoja]) _invalidarHojaCache(hoja);
  return { ok: true, id: nuevoId };
}

/** Como _escribirCrudo pero con id explícito (Sabores usa el id fijo
 *  del catálogo de toda la vida, 1..47, no un correlativo nuevo). */
function _escribirCrudoConId(hoja, fila) {
  const sheet = _sheet(hoja);
  const headers = sheet.getDataRange().getValues()[0];
  _escribirFilaCompleta(sheet, headers, fila);
  if (HOJAS_CACHE[hoja]) _invalidarHojaCache(hoja);
  return { ok: true, id: fila.id };
}

function _actualizarCrudo(hoja, id, cambios) {
  const sheet = _sheet(hoja);
  const datos = sheet.getDataRange().getValues();
  const headers = datos[0];
  const colId = headers.indexOf("id");
  for (let i = 1; i < datos.length; i++) {
    if (String(datos[i][colId]) === String(id)) {
      const noEncontradas = [];
      Object.keys(cambios).forEach((key) => {
        const col = headers.indexOf(key);
        if (col === -1) { noEncontradas.push(key); return; }
        _escribirCeldaSinAdivinar(sheet.getRange(i + 1, col + 1), _sanitizarCelda(cambios[key]));
      });
      if (HOJAS_CACHE[hoja]) _invalidarHojaCache(hoja);
      if (noEncontradas.length > 0) return { ok: false, error: "Faltan columnas en \"" + hoja + "\": " + noEncontradas.join(", ") };
      return { ok: true };
    }
  }
  return { ok: false, error: "No se encontró id " + id + " en " + hoja };
}

function _eliminarCrudo(hoja, id) {
  const sheet = _sheet(hoja);
  const datos = sheet.getDataRange().getValues();
  const headers = datos[0];
  const colId = headers.indexOf("id");
  for (let i = 1; i < datos.length; i++) {
    if (String(datos[i][colId]) === String(id)) { sheet.deleteRow(i + 1); if (HOJAS_CACHE[hoja]) _invalidarHojaCache(hoja); return { ok: true }; }
  }
  return { ok: false, error: "No se encontró id " + id + " en " + hoja };
}

/* ============================================================
   AJUSTE DE STOCK A PEDIDO (1.150.0)
   Los locales de Chile cargan todo desde Ingreso y no hacen conteo inicial. Si un número no coincide, el responsable pide un
   ajuste con un motivo, supervisión lo habilita con su PIN por 24 h y el responsable corrige solo los sabores que hagan falta.
   Se guarda como un movimiento «cambio»/«conteo_parcial» con la diferencia: no cuenta como consumo y anularlo lo revierte.
   Hoja Ajustes (se crea sola). estado: pendiente → habilitado → hecho, o rechazado.
============================================================ */
const COLUMNAS_AJUSTES = ["id", "clienteId", "local", "motivo", "estado", "pedido_por", "pedido_por_id", "pedido_ts", "resuelto_por", "resuelto_ts", "resuelto_motivo", "hasta", "hecho_por", "hecho_ts", "registro_id"];
const AJUSTE_HORAS = 24;
const AJUSTE_ROLES = ["admin", "supervisor", "encargado", "turno"];

function _hojaAjustes() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName("Ajustes");
  if (!sh) {
    sh = ss.insertSheet("Ajustes");
    sh.getRange(1, 1, 1, COLUMNAS_AJUSTES.length).setValues([COLUMNAS_AJUSTES]).setFontWeight("bold").setBackground("#2A1E17").setFontColor("#FFFFFF");
    sh.setFrozenRows(1);
    delete _MEMO_HOJAS["Ajustes"];
  }
  return sh;
}

function _leerAjustes() {
  if (!SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Ajustes")) return [];
  return _leerCrudo("Ajustes");
}

function _ajustePublico(a) {
  return { id: a.id, local: String(a.local || ""), motivo: String(a.motivo || ""), estado: String(a.estado || ""), pedidoPor: String(a.pedido_por || ""), pedidoTs: Number(a.pedido_ts) || 0,
    resueltoPor: String(a.resuelto_por || ""), resueltoTs: Number(a.resuelto_ts) || 0, respuesta: String(a.resuelto_motivo || ""), hasta: Number(a.hasta) || 0 };
}

function _ajusteAbierto(a) { return a.estado === "pendiente" || (a.estado === "habilitado" && Number(a.hasta) > Date.now()); }

/** (1.151.0) Sin conteo inicial: siempre en Chile y en los locales con Locales.ajuste_stock=SI (salvo con kilos reales, donde el stock se corrige con un conteo).
 *  (1.158.0) Esto YA NO decide si el local puede pedir un ajuste de cámara (eso es de todos): solo si trabaja sin conteo inicial. */
function _filaSinConteo(f) {
  if (!f) return false;
  return _paisDeLocal(f) === "Chile" || (_esVerdadero(f.ajuste_stock) === true && _esVerdadero(f.kilos_reales) !== true);
}
function _localSinConteo(local) {
  const f = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local || "").trim())[0];
  return _filaSinConteo(f);
}
/** (1.158.0) «Solicitar ajuste de cámara»: lo puede pedir cualquier local real (con o sin conteo inicial, con o sin kilos reales). Operaciones no. */
function _localUsaAjustes(local) {
  const f = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local || "").trim())[0];
  return !!f && _esVerdadero(f.operaciones) !== true;
}
/** (1.158.0) Un ajuste de cámara: movimiento «cambio» con subtipo ajuste_camara (o, los guardados antes de 1.158.0, conteo_parcial con motivo «Ajuste de stock…»). */
function _esAjusteReg(r) {
  return String(r.tipo) === "cambio" && (String(r.subtipo) === "ajuste_camara" || (String(r.subtipo) === "conteo_parcial" && /^Ajuste de (stock|cámara)/.test(String(r.motivo || ""))));
}

/** Lo que el local necesita ver: el pedido abierto o, durante 48 h, la respuesta si se lo rechazaron. */
function _ajusteDatos(local) {
  try {
    if (!_localUsaAjustes(local)) return null;
    const mios = _leerAjustes().filter((a) => String(a.local).trim() === String(local).trim()).sort((a, b) => Number(b.pedido_ts) - Number(a.pedido_ts));
    const u = mios.filter(_ajusteAbierto)[0] || mios[0];
    if (!u) return null;
    if (u.estado === "habilitado" && _ajusteAbierto(u)) { const pub = _ajustePublico(u); pub.prom = _promAjuste(local); return pub; }
    if (_ajusteAbierto(u) || (u.estado === "rechazado" && Date.now() - Number(u.resuelto_ts) < 48 * 3600000)) return _ajustePublico(u);
    return null;
  } catch (err) { return null; }
}

/** (1.158.0) Peso promedio por sabor (vasquetas y baldes) con el que se valoran los kilos de un ajuste: el del local (conteo inicial + remitos) o, si no hay, el del catálogo. */
function _promAjuste(local) {
  const out = {};
  try {
    const filaLoc = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0];
    if (!filaLoc) return out;
    const pais = _paisDeLocal(filaLoc), ids = {}, cat = {};
    _leerCrudo("Sabores").forEach((sb) => { if (_saborEnPais(sb, pais) && _esVqOBalde(sb)) { ids[String(sb.id)] = 1; cat[String(sb.id)] = sb; } });
    let prom = {};
    try { prom = _kgPromRetiro(local, ids, Date.now()); } catch (e) { prom = {}; }
    Object.keys(ids).forEach((id) => { const v = prom[id] > 0 ? prom[id] : _pesoDeSabor(cat[id], pais); if (v > 0) out[id] = Math.round(v * 1000) / 1000; });
  } catch (err) { /* sin promedio: la pantalla muestra solo unidades */ }
  return out;
}

function _ajustesAbiertos() {
  try { return _leerAjustes().filter(_ajusteAbierto).sort((a, b) => Number(a.pedido_ts) - Number(b.pedido_ts)).map(_ajustePublico); } catch (err) { return []; }
}

function pedirAjuste(clienteId, local, motivo, empleado) {
  local = String(local || "").trim(); motivo = String(motivo || "").trim().slice(0, 200);
  if (AJUSTE_ROLES.indexOf(empleado.rol) === -1) return { ok: false, error: "El ajuste lo pide un responsable." };
  if (!local || !_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  if (!_localUsaAjustes(local)) return { ok: false, error: "Este local no usa ajustes a pedido." };
  if (motivo.length < 3) return { ok: false, error: "Escribí el motivo." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const abierto = _leerAjustes().filter((a) => String(a.local).trim() === local && _ajusteAbierto(a))[0];
    if (abierto) {
      if (clienteId && String(abierto.clienteId) === String(clienteId)) return { ok: true, repetido: true, ajuste: _ajustePublico(abierto) };
      return { ok: false, error: "Ya hay un ajuste pedido para este local.", ajuste: _ajustePublico(abierto) };
    }
    _hojaAjustes();
    const fila = { clienteId: clienteId || "", local: local, motivo: motivo, estado: "pendiente", pedido_por: empleado.nombre, pedido_por_id: empleado.id, pedido_ts: Date.now() };
    const w = _escribirCrudo("Ajustes", fila);
    _auditar("ajuste_pedido", empleado.id, empleado.nombre, local + ": " + motivo);
    return { ok: true, ajuste: _ajustePublico(Object.assign({ id: w.id }, fila)) };
  } finally { lock.releaseLock(); }
}

function decidirAjuste(ajusteId, decision, motivo, pin, empleado) {
  if (!_soloSupervision(empleado)) return { ok: false, error: "Esto lo decide supervisión." };
  if (decision !== "habilitar" && decision !== "rechazar") return { ok: false, error: "Falta la decisión." };
  motivo = String(motivo || "").trim().slice(0, 200);
  if (decision === "rechazar" && motivo.length < 3) return { ok: false, error: "Escribí por qué lo rechazás: lo ve el local." };
  const previo = _leerAjustes().filter((x) => String(x.id) === String(ajusteId))[0];
  if (!previo) return { ok: false, error: "No se encontró el pedido." };
  if (decision === "habilitar") { const ep = _exigirPinAdmin(empleado, pin, previo.local); if (ep) return ep; }
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const a = _leerAjustes().filter((x) => String(x.id) === String(ajusteId))[0];
    if (!a || a.estado !== "pendiente") return { ok: false, error: "Ese pedido ya fue respondido." };
    const ahora = Date.now();
    const cambios = { estado: decision === "habilitar" ? "habilitado" : "rechazado", resuelto_por: empleado.nombre, resuelto_ts: ahora, resuelto_motivo: motivo, hasta: decision === "habilitar" ? ahora + AJUSTE_HORAS * 3600000 : "" };
    _actualizarCrudo("Ajustes", a.id, cambios);
    _auditar(decision === "habilitar" ? "ajuste_habilitado" : "ajuste_rechazado", empleado.id, empleado.nombre, a.local + ": pedido de " + a.pedido_por + " (" + a.motivo + ")" + (motivo ? " · " + motivo : ""));
    return { ok: true, ajuste: _ajustePublico(Object.assign({}, a, cambios)) };
  } finally { lock.releaseLock(); }
}

/** items = {idSabor: lo que hay de verdad}. Solo se tocan esos sabores. Al guardar, el permiso se cierra. */
function guardarAjuste(clienteId, ajusteId, local, items, empleado, kilosCliente) {
  local = String(local || "").trim();
  if (AJUSTE_ROLES.indexOf(empleado.rol) === -1) return { ok: false, error: "El ajuste lo carga un responsable." };
  if (!local || !_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  const filaLocal = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === local)[0];
  if (!filaLocal) return { ok: false, error: "No se encontró ese local." };
  const pais = _paisDeLocal(filaLocal), porId = {}, nuevos = {};
  _leerCrudo("Sabores").forEach((sab) => { if (_saborEnPais(sab, pais)) porId[String(sab.id)] = sab; });
  const ids = Object.keys(items || {});
  for (let i = 0; i < ids.length; i++) {
    const id = String(ids[i]), crudo = items[ids[i]], n = Number(crudo);
    if (!porId[id]) return { ok: false, error: "Hay un sabor que este local no lleva." };
    if (crudo === "" || crudo === null || !isFinite(n) || n < 0 || Math.floor(n) !== n) return { ok: false, error: "Las cantidades tienen que ser números enteros, 0 o más." };
    nuevos[id] = n;
  }
  if (!Object.keys(nuevos).length) return { ok: false, error: "No hay sabores cargados." };
  const imposible = _conteoImposible(nuevos, {}, {}, porId);
  if (imposible) return { ok: false, error: imposible };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    if (clienteId) {
      const ya = _leerUltimasFilas("Registros", 500).filter((r) => r.clienteId && String(r.clienteId) === String(clienteId))[0];
      if (ya) return { ok: true, id: ya.id, repetido: true };
    }
    const a = _leerAjustes().filter((x) => String(x.id) === String(ajusteId) && String(x.local).trim() === local)[0];
    if (!a || a.estado !== "habilitado") return { ok: false, error: "Este ajuste no está habilitado." };
    if (!(Number(a.hasta) > Date.now())) return { ok: false, error: "Pasaron las 24 horas del permiso. Pedí un ajuste nuevo." };
    const stock = _stockActualLocal(local), deltas = {};
    Object.keys(nuevos).forEach((id) => { const d = nuevos[id] - (Number(stock[id]) || 0); if (d !== 0) deltas[id] = d; });
    if (!Object.keys(deltas).length) return { ok: false, error: "Lo que cargaste es igual a lo que ya dice la app: no hay nada para ajustar." };
    const ts = Date.now();
    // (1.158.0) Kilos con el PESO PROMEDIO del sabor (vasquetas y baldes por unidad: no se cargan kilos). Con kilos reales se acepta lo que mandó la pantalla
    // (kilos de cámara ÷ unidades) mientras sea razonable (mismo signo, hasta 15 kg por unidad); si no, el promedio.
    const kilosReales = _esVerdadero(filaLocal.kilos_reales) === true, prom = _promAjuste(local), kil = {}, kc = kilosCliente || {};
    Object.keys(deltas).forEach((id) => {
      if (!_esVqOBalde(porId[id])) return;
      const d = deltas[id], kcl = Number(kc[id]);
      if (kilosReales && isFinite(kcl) && kcl !== 0 && (kcl > 0) === (d > 0) && Math.abs(kcl) <= 15 * Math.abs(d)) { kil[id] = Math.round(kcl * 100) / 100; return; }
      if (prom[id] > 0) kil[id] = Math.round(d * prom[id] * 100) / 100;
    });
    const r = _escribirCrudo("Registros", {
      clienteId: clienteId || "", tipo: "cambio", local: local, empleadoId: empleado.id, empleado: empleado.nombre,
      items: JSON.stringify(deltas), total: Object.keys(deltas).reduce((x, id) => x + Math.abs(deltas[id]), 0), remito: "", ts: ts, anulado_por: "", anulado_ts: "",
      motivo: "Ajuste de cámara habilitado por " + a.resuelto_por + ": " + a.motivo, foto_remito: "", subtipo: "ajuste_camara", kilos: Object.keys(kil).length ? JSON.stringify(kil) : "", vencimientos: "", pesos: "", rotulos: "",
    });
    _actualizarCrudo("Ajustes", a.id, { estado: "hecho", hecho_por: empleado.nombre, hecho_ts: ts, registro_id: r.id });
    _auditar("ajuste_stock", empleado.id, empleado.nombre, local + ": ajuste de cámara " + Object.keys(deltas).map((id) => porId[id].nombre + " " + (nuevos[id] - deltas[id]) + "→" + nuevos[id]).join(", ") + " · " + a.motivo);
    _invalidarCacheDatos(local);
    return { ok: true, id: r.id, ts: ts, cambios: Object.keys(deltas).length };
  } finally { lock.releaseLock(); }
}

/* ============================================================
   TRASLADOS: depósito (planta de acopio) → local, con recepción y diferencia
   - Un local con Locales.deposito=SI no tiene consumo: lo que entra es un Ingreso y lo único que sale es un traslado.
   - Enviar descuenta la planta al toque (salida «transferencia», no es consumo) y deja el traslado «pendiente».
   - El local recibe lo que llegó (ingreso «transferencia»): lo que falte queda como «diferencia» a resolver
     (devolver a la planta o dar de baja, con motivo). Todo guarda quién y cuándo.
   - Hoja Traslados (se crea sola).
============================================================ */
const COLUMNAS_TRASLADOS = ["id", "clienteId", "origen", "destino", "items", "estado", "enviado_por", "enviado_por_id", "enviado_ts", "reg_salida",
  "recibidos", "recibido_por", "recibido_ts", "reg_ingreso", "dif", "dif_estado", "dif_resuelto_por", "dif_resuelto_ts", "dif_motivo", "cancelado_por", "cancelado_ts"];
var _TRASLADO_INTERNO = false; // solo lo prende trasladoEnviar para que registrar() acepte la salida de un depósito

/** (1.142.0) Locales a los que este local puede enviar con recepción pendiente (Locales.traslado_con, nombres separados por coma). Vacío = ninguno. */
/** (1.144.0) «Evento / Food truck»: por ahora solo locales propios (no franquicias ni Marruecos). */
/** (1.145.0) Locales cuyo stock este local puede ver en SOLO lectura (Locales.ver_stock_de, nombres separados por coma). */
function _verStockDe(local) {
  const f = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local || "").trim())[0];
  if (!f) return [];
  return String(f.ver_stock_de || "").split(",").map((x) => x.trim()).filter(Boolean);
}
function _eventoHabilitado(local) {
  const f = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local || "").trim())[0];
  if (!f) return false;
  if (_esVerdadero(f.operaciones) === true || _esVerdadero(f.deposito) === true) return false;
  if (/franquicia/i.test(String(f.grupo || "")) || /marruecos/i.test(String(f.nombre || "")) || /marruecos/i.test(String(f.pais || ""))) return false;
  return true;
}
function _trasladoCon(local) {
  try {
    const f = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local || "").trim())[0];
    return f ? String(f.traslado_con || "").split(",").map((x) => x.trim()).filter(Boolean) : [];
  } catch (err) { return []; }
}

function _esDeposito(local) {
  try {
    const f = _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local || "").trim())[0];
    return !!f && _esVerdadero(f.deposito) === true;
  } catch (err) { return false; }
}

function _hojaTraslados() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName("Traslados");
  if (!sh) {
    sh = ss.insertSheet("Traslados");
    sh.getRange(1, 1, 1, COLUMNAS_TRASLADOS.length).setValues([COLUMNAS_TRASLADOS]).setFontWeight("bold").setBackground("#2A1E17").setFontColor("#FFFFFF");
    sh.setFrozenRows(1);
  } else {
    const lastCol = Math.max(1, sh.getLastColumn());
    const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map((h) => String(h));
    const faltan = COLUMNAS_TRASLADOS.filter((c) => headers.indexOf(c) === -1);
    if (faltan.length) sh.getRange(1, lastCol + 1, 1, faltan.length).setValues([faltan]).setFontWeight("bold").setBackground("#2A1E17").setFontColor("#FFFFFF");
  }
  delete _MEMO_HOJAS["Traslados"];
  if (HOJAS_CACHE["Traslados"]) _invalidarHojaCache("Traslados");
  return sh;
}

function _leerTraslados() {
  if (!SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Traslados")) return [];
  return _leerCrudo("Traslados");
}

function _trJson(x) { try { const o = JSON.parse(String(x || "{}")); return o && typeof o === "object" ? o : {}; } catch (err) { return {}; } }
function _trSuma(o) { return Object.keys(o || {}).reduce((a, k) => a + (Number(o[k]) || 0), 0); }

function _trasladoPublico(t) {
  return {
    id: t.id, origen: t.origen, destino: t.destino, estado: t.estado || "pendiente", items: _trJson(t.items),
    enviadoPor: t.enviado_por || "", enviadoTs: Number(t.enviado_ts) || 0,
    recibidos: _trJson(t.recibidos), recibidoPor: t.recibido_por || "", recibidoTs: Number(t.recibido_ts) || 0,
    dif: _trJson(t.dif), difEstado: t.dif_estado || "", difResueltoPor: t.dif_resuelto_por || "", difMotivo: t.dif_motivo || ""
  };
}

/** Lo que le interesa a un local en cada sondeo: lo que espera recibir, lo que mandó y sigue en camino, las diferencias abiertas y lo último recibido. */
function _trasladosDatos(local) {
  try {
    const l = String(local || "").trim(), hace7 = Date.now() - 7 * 86400000;
    return _leerTraslados().filter((t) => (String(t.origen) === l || String(t.destino) === l) &&
      (t.estado === "pendiente" || t.dif_estado === "abierta" || (t.estado === "recibido" && Number(t.recibido_ts) >= hace7)))
      .map(_trasladoPublico);
  } catch (err) { return []; }
}

/** (1.153.0) ¿El id es un insumo seco (Sabores.familia=insumos)? */
function _idEsInsumo(id) {
  try { const s = _leerCrudo("Sabores").filter((x) => String(x.id) === String(id))[0]; return !!s && String(s.familia || "") === "insumos"; } catch (err) { return false; }
}

function _trEnteros(obj) {
  const out = {};
  Object.keys(obj || {}).forEach((id) => { const q = Number(obj[id]); if (isFinite(q) && q > 0 && Math.floor(q) === q) out[String(id)] = q; });
  return out;
}

function trasladoEnviar(clienteId, origen, destino, items, empleado) {
  origen = String(origen || "").trim(); destino = String(destino || "").trim();
  if (["admin", "supervisor", "encargado", "turno"].indexOf(empleado.rol) === -1) return { ok: false, error: "Esta carga la hace un responsable." };
  if (!origen || !destino || origen === destino) return { ok: false, error: "Elegí el local de destino." };
  if (!_puedeVerLocal(empleado, origen)) return { ok: false, error: "No tenés acceso a ese lugar." };
  const origenEsPlanta = _esDeposito(origen);
  if (!origenEsPlanta && _trasladoCon(origen).indexOf(destino) === -1) return { ok: false, error: "Este local no puede enviar a ese destino con recepción. Si hace falta, pedile a supervisión que lo habilite." };
  const locales = _leerCrudo("Locales");
  const fo = locales.filter((l) => String(l.nombre || "").trim() === origen)[0];
  const fd = locales.filter((l) => String(l.nombre || "").trim() === destino)[0];
  if (!fd || _esVerdadero(fd.activo) === false || _esVerdadero(fd.operaciones) === true) return { ok: false, error: "El destino no existe." };
  if (_esDeposito(destino)) return { ok: false, error: "El destino tiene que ser un local, no otra planta." };
  if (_paisDeLocal(fo) !== _paisDeLocal(fd)) return { ok: false, error: "Solo se envía a locales del mismo país." };
  if (_esVerdadero(fo.kilos_reales) === true || _esVerdadero(fd.kilos_reales) === true) return { ok: false, error: "Los traslados con kilos reales todavía no están disponibles." };
  const items2 = _trEnteros(items);
  if (!Object.keys(items2).length) return { ok: false, error: "No hay sabores cargados." };
  // (1.153.0) Insumos secos: el destino tiene que llevar ese rubro; si no, no podría recibirlos (y el envío ya habría descontado la planta).
  const hayIns = Object.keys(items2).filter((id) => _idEsInsumo(id));
  if (hayIns.length && _esVerdadero(fd.lleva_insumos) !== true) return { ok: false, error: "El destino no lleva insumos secos: sacá los insumos del envío o pedí que los active." };
  if (clienteId) {
    const ya = _leerTraslados().filter((t) => String(t.clienteId) === String(clienteId))[0];
    if (ya) return { ok: true, id: ya.id, repetido: true };
  }
  _TRASLADO_INTERNO = true;
  let r;
  try { r = registrar(clienteId ? clienteId + "-s" : "", "salida", origen, items2, "", empleado, "", "transferencia", "Traslado a " + destino, null, null, null, "", null, null, null); }
  finally { _TRASLADO_INTERNO = false; }
  if (!r || !r.ok) return r || { ok: false, error: "No se pudo registrar el envío." };
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    _hojaTraslados();
    const w = _escribirCrudo("Traslados", { clienteId: clienteId || "", origen: origen, destino: destino, items: JSON.stringify(items2), estado: "pendiente",
      enviado_por: empleado.nombre, enviado_por_id: empleado.id, enviado_ts: Date.now(), reg_salida: r.id || "" });
    _auditar("traslado_enviado", empleado.id, empleado.nombre, origen + " → " + destino + ": " + _trSuma(items2) + " u. (traslado " + w.id + ")");
    return { ok: true, id: w.id };
  } finally { lock.releaseLock(); }
}

function trasladoRecibir(trasladoId, recibidos, empleado) {
  if (["admin", "supervisor", "encargado", "turno"].indexOf(empleado.rol) === -1) return { ok: false, error: "La recepción la hace un responsable." };
  const t = _leerTraslados().filter((x) => String(x.id) === String(trasladoId))[0];
  if (!t) return { ok: false, error: "No se encontró el traslado." };
  if (!_puedeVerLocal(empleado, t.destino)) return { ok: false, error: "No tenés acceso a ese local." };
  if (t.estado === "recibido") return { ok: true, repetido: true, id: t.id };
  if (t.estado === "cancelado") return { ok: false, error: "Ese envío fue cancelado." };
  const enviados = _trJson(t.items);
  const reg = _leerUltimasFilas("Registros", 3000).filter((r) => String(r.id) === String(t.reg_salida))[0];
  if (reg && reg.anulado_ts) return { ok: false, error: "El envío fue anulado: no se puede recibir." };
  const rec = {}, dif = {};
  const ids = Object.keys(enviados);
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i], q = Number((recibidos || {})[id] != null ? recibidos[id] : 0);
    if (!isFinite(q) || q < 0 || Math.floor(q) !== q) return { ok: false, error: "Las cantidades recibidas tienen que ser números enteros." };
    if (q > Number(enviados[id])) return { ok: false, error: "No se puede recibir más de lo que se envió." };
    if (q > 0) rec[id] = q;
    if (Number(enviados[id]) - q > 0) dif[id] = Number(enviados[id]) - q;
  }
  let regIngreso = "";
  if (Object.keys(rec).length) {
    const r = registrar("traslado-" + t.id + "-r", "ingreso", t.destino, rec, "", empleado, "", "transferencia", "Traslado de " + t.origen, null, null, null, "", null, null, null);
    if (!r || !r.ok) return r || { ok: false, error: "No se pudo registrar la recepción." };
    regIngreso = r.id || "";
  }
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    _hojaTraslados();
    const hayDif = Object.keys(dif).length > 0;
    _actualizarCrudo("Traslados", t.id, { estado: "recibido", recibidos: JSON.stringify(rec), recibido_por: empleado.nombre, recibido_ts: Date.now(),
      reg_ingreso: regIngreso, dif: JSON.stringify(dif), dif_estado: hayDif ? "abierta" : "" });
    _auditar("traslado_recibido", empleado.id, empleado.nombre, t.origen + " → " + t.destino + ": enviado " + _trSuma(enviados) + ", recibido " + _trSuma(rec) + (hayDif ? ", diferencia " + _trSuma(dif) : "") + " (traslado " + t.id + ")");
    return { ok: true, id: t.id, diferencia: hayDif ? _trSuma(dif) : 0 };
  } finally { lock.releaseLock(); }
}

function trasladoCancelar(trasladoId, empleado) {
  const t = _leerTraslados().filter((x) => String(x.id) === String(trasladoId))[0];
  if (!t) return { ok: false, error: "No se encontró el traslado." };
  if (!_puedeVerLocal(empleado, t.origen)) return { ok: false, error: "No tenés acceso a esa planta." };
  if (t.estado !== "pendiente") return { ok: false, error: t.estado === "recibido" ? "Ya fue recibido: se corrige con un ajuste." : "Ya estaba cancelado." };
  if (t.reg_salida) {
    const a = anular(t.reg_salida, "Traslado cancelado", empleado);
    if (!a || !a.ok) return a || { ok: false, error: "No se pudo cancelar el envío." };
  }
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    _hojaTraslados();
    _actualizarCrudo("Traslados", t.id, { estado: "cancelado", cancelado_por: empleado.nombre, cancelado_ts: Date.now() });
    _auditar("traslado_cancelado", empleado.id, empleado.nombre, t.origen + " → " + t.destino + " (traslado " + t.id + ")");
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/** Resuelve una diferencia: «devolver» vuelve a la planta (ingreso), «baja» la descuenta con motivo (el stock no cambia: ya estaba fuera). */
function trasladoDiferencia(trasladoId, resolucion, motivo, empleado) {
  if (["admin", "supervisor", "encargado"].indexOf(empleado.rol) === -1) return { ok: false, error: "Esto lo resuelve el franquiciado o el responsable de local." };
  const t = _leerTraslados().filter((x) => String(x.id) === String(trasladoId))[0];
  if (!t) return { ok: false, error: "No se encontró el traslado." };
  if (!_puedeVerLocal(empleado, t.origen) && !_puedeVerLocal(empleado, t.destino)) return { ok: false, error: "No tenés acceso a ese traslado." };
  if (t.dif_estado !== "abierta") return { ok: false, error: "Esa diferencia ya está resuelta." };
  if (resolucion !== "devolver" && resolucion !== "baja") return { ok: false, error: "Elegí qué hacer con el faltante." };
  const motivo2 = String(motivo || "").trim();
  if (motivo2.length < 3) return { ok: false, error: "Escribí el motivo." };
  const dif = _trJson(t.dif);
  if (resolucion === "devolver") {
    if (!_puedeVerLocal(empleado, t.origen)) return { ok: false, error: "Lo devuelve " + t.origen + ". Desde acá podés darlo de baja con motivo." };
    const r = registrar("traslado-" + t.id + "-d", "ingreso", t.origen, dif, "", empleado, "", "transferencia", "Diferencia devuelta de " + t.destino + ": " + motivo2, null, null, null, "", null, null, null);
    if (!r || !r.ok) return r || { ok: false, error: "No se pudo devolver a la planta." };
  }
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    _hojaTraslados();
    _actualizarCrudo("Traslados", t.id, { dif_estado: resolucion === "devolver" ? "devuelta" : "baja", dif_resuelto_por: empleado.nombre, dif_resuelto_ts: Date.now(), dif_motivo: motivo2 });
    _auditar("traslado_diferencia_" + resolucion, empleado.id, empleado.nombre, t.origen + " → " + t.destino + ": " + _trSuma(dif) + " u. · " + motivo2 + " (traslado " + t.id + ")");
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/** Lista de traslados del local (últimos 60 días, más lo pendiente o con diferencia abierta) y, si la persona maneja
 *  varios lugares, un resumen de cada uno (unidades en stock y unidades en camino). */
/** (1.143.0) Solo lectura: stock del local con el que el propio local tiene «traslado_con» (ej. Oroño ↔ Alto Rosario). No sirve para operar en él. */
function stockVecino(local, otro, empleado) {
  if (!local || !otro) return { ok: false, error: "Falta el local." };
  if (!empleado || ["admin", "supervisor", "encargado"].indexOf(empleado.rol) === -1) return { ok: false, error: "Solo el responsable de local puede ver ese stock." };
  if (!_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  const o = String(otro).trim();
  if (_verStockDe(local).indexOf(o) === -1) return { ok: false, error: "Ese lugar no está habilitado para consultar." };
  const stock = _stockActualLocal(o), out = {};
  Object.keys(stock).forEach((id) => { const n = Math.max(0, Number(stock[id]) || 0); if (n > 0) out[id] = n; });
  return { ok: true, local: o, stock: out, ts: Date.now() };
}
function trasladosLista(local, empleado) {
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  const l = String(local).trim(), desde = Date.now() - 60 * 86400000;
  const todos = _leerTraslados();
  const lista = todos.filter((t) => (String(t.origen) === l || String(t.destino) === l) &&
    (t.estado === "pendiente" || t.dif_estado === "abierta" || Number(t.enviado_ts) >= desde)).map(_trasladoPublico).reverse();
  const out = { ok: true, traslados: lista };
  const lugares = _localesDe(empleado);
  if (lugares.length > 1) {
    const tipoDe = {}, rubroDe = {};
    _leerCrudo("Sabores").forEach((s) => { tipoDe[String(s.id)] = String(s.tipo || ""); rubroDe[String(s.id)] = _rubroDeSabor(s); });
    out.resumen = lugares.map((lg) => {
      const stock = _stockActualLocal(lg);
      // (1.141.0) Stock por rubro (Geladot's en gramos) y envíos que salieron de este lugar y todavía nadie recibió.
      const rubros = {};
      Object.keys(stock).forEach((id) => { const n = Math.max(0, Number(stock[id]) || 0); if (n > 0) { const r = rubroDe[id] || "vasquetas"; rubros[r] = (rubros[r] || 0) + n; } });
      const pendientes = todos.filter((t) => t.estado === "pendiente" && String(t.origen) === lg)
        .map((t) => ({ destino: String(t.destino), unidades: _trSuma(_trJson(t.items)), ts: Number(t.enviado_ts) || 0 }));
      const unidades = Object.keys(stock).reduce((a, id) => a + (tipoDe[id] === "g" || rubroDe[id] === "insumos" ? 0 : Math.max(0, Number(stock[id]) || 0)), 0); // (1.153.0) los insumos (cajas) no suman a las unidades de helado
      const enCamino = todos.filter((t) => t.estado === "pendiente" && String(t.origen) === lg).reduce((a, t) => a + _trSuma(_trJson(t.items)), 0);
      return { local: lg, deposito: _esDeposito(lg), unidades: unidades, enCamino: enCamino, rubros: rubros, pendientes: pendientes };
    });
  }
  return out;
}

/* ============================================================
   INSUMOS SECOS (1.150.0) — Chile: servilletas, cucuruchos, bolsas…
   NO hay salidas diarias: el consumo sale de comparar dos conteos más los ingresos entre medio.
   Cada insumo es un sabor con Sabores.familia=insumos (tipo c, cantidad_maestra = unidades por caja). Se maneja en CAJAS:
   cajas cerradas + nivel de la caja abierta (0, ¼, ½, ¾, 1). El interruptor es Locales.lleva_insumos (vacío = NO lo lleva).
   Los conteos van a la hoja ConteosInsumos (se crea sola) y NO tocan el Stock ni los conteos inicial/parcial/cierre de helado.
   Los ingresos son un Registro (tipo ingreso, subtipo "insumos", items en cajas); la Planta los envía con el traslado de siempre.
============================================================ */
const COLUMNAS_CONTEOS_INSUMOS = ["id", "clienteId", "local", "ts", "empleadoId", "empleado", "items", "cajas", "cmp", "dias", "tipo", "corregido_por", "corregido_ts", "items_original"];
const NIVELES_INSUMO = [0, 0.25, 0.5, 0.75, 1];
const ROLES_INSUMOS = ["admin", "supervisor", "encargado", "turno"];

function _hojaConteosInsumos() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName("ConteosInsumos");
  if (!sh) {
    sh = ss.insertSheet("ConteosInsumos");
    sh.getRange(1, 1, 1, COLUMNAS_CONTEOS_INSUMOS.length).setValues([COLUMNAS_CONTEOS_INSUMOS]).setFontWeight("bold").setBackground("#2A1E17").setFontColor("#FFFFFF");
    sh.setFrozenRows(1);
  }
  else { // (1.154.0) hojas viejas: agregar la columna «tipo» (vacío = conteo común; «base» = carga inicial de un primer ingreso)
    // (1.155.0) también corregido_por / corregido_ts / items_original (corrección de la carga inicial)
    let hd = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map((h) => String(h));
    ["tipo", "corregido_por", "corregido_ts", "items_original"].forEach((col) => {
      if (hd.indexOf(col) === -1) { sh.getRange(1, hd.length + 1).setValue(col).setFontWeight("bold").setBackground("#2A1E17").setFontColor("#FFFFFF"); hd.push(col); }
    });
  }
  delete _MEMO_HOJAS["ConteosInsumos"];
  return sh;
}
function _leerConteosInsumos(local) {
  let filas;
  try { filas = _leerCrudo("ConteosInsumos"); } catch (err) { return []; } // la hoja se crea sola con el primer conteo
  return filas.filter((r) => String(r.local || "").trim() === String(local).trim()).sort((a, b) => Number(b.ts) - Number(a.ts));
}
function _r2(n) { return Math.round(Number(n) * 100) / 100; }

/** Estado de los insumos de un local, o null si no lleva insumos. `todosReg` = filas crudas de Registros del local. */
function _insumosDeLocal(local, filaLocal, saboresFilas, todosReg) {
  if (!filaLocal || _esVerdadero(filaLocal.lleva_insumos) !== true) return null;
  const pais = _paisDeLocal(filaLocal);
  const catalogo = (saboresFilas || []).filter((s) => String(s.familia || "") === "insumos" && _saborEnPais(s, pais));
  const lista = catalogo.map((s) => ({ id: String(s.id), nombre: _textoPorPais(s.nombre_paises, pais, s.nombre), categoria: _textoPorPais(s.categoria_paises, pais, s.categoria || "Papelería"), caja: Number(s.cantidad_maestra) || 0, tipoCuenta: (Number(s.cantidad_maestra) || 0) > 0 ? "caja" : "unidad", orden: Number(s.orden) || 0 }))
    .sort((a, b) => a.orden - b.orden);
  const ids = {};
  lista.forEach((i) => { ids[i.id] = true; });
  const conteos = _leerConteosInsumos(local).map((r) => ({ id: String(r.id), ts: Number(r.ts), empleado: String(r.empleado || ""), items: _jsonObj(r.items, {}), cajas: _jsonObj(r.cajas, {}), cmp: _jsonObj(r.cmp, {}), dias: Number(r.dias) || 0, tipo: String(r.tipo || ""), corregidoPor: String(r.corregido_por || ""), corregidoTs: Number(r.corregido_ts) || 0 }));
  // (1.154.0) Una «base» (carga inicial con la caja abierta, en el primer ingreso) vale como punto de partida del stock pero NO es un conteo:
  // no figura en Movimientos, ni cuenta como «último conteo», ni aporta consumo.
  const reales = conteos.filter((c) => c.tipo !== "base");
  const ult = {};
  conteos.forEach((c) => { Object.keys(c.cajas).forEach((id) => { if (ids[id] && !ult[id]) ult[id] = { ts: c.ts, cajas: Number(c.cajas[id]) || 0, base: c.tipo === "base" }; }); });
  const ing = {}, sal = {}, ing1 = {}, ingTodos = {};
  (todosReg || []).forEach((r) => {
    if (r.anulado_ts || r.anulado_por) return;
    const t = String(r.tipo || "");
    if (t !== "ingreso" && t !== "salida") return;
    const its = _jsonObj(r.items, {}), ts = Number(r.ts) || 0;
    Object.keys(its).forEach((id) => {
      if (!ids[id]) return;
      const q = Number(its[id]) || 0;
      if (t === "ingreso" && q > 0) ingTodos[id] = (ingTodos[id] || 0) + q;
      if (ult[id] && ts <= ult[id].ts) return;
      if (t === "ingreso") { ing[id] = (ing[id] || 0) + q; if (q > 0 && (!ing1[id] || ts < ing1[id])) ing1[id] = ts; } else sal[id] = (sal[id] || 0) + q;
    });
  });
  const stock = {};
  lista.forEach((i) => { stock[i.id] = _r2((ult[i.id] ? ult[i.id].cajas : 0) + (ing[i.id] || 0) - (sal[i.id] || 0)); });
  // (1.155.0) La carga inicial se VE en Movimientos y se puede corregir mientras el local no tenga ningún conteo de insumos.
  const cargas = conteos.filter((c) => c.tipo === "base").map((c) => ({ id: c.id, ts: c.ts, empleado: c.empleado, items: c.items, cajas: c.cajas, corregidoPor: c.corregidoPor, corregidoTs: c.corregidoTs }));
  return { lista: lista, stock: stock, ing: ing, sal: sal, ult: ult, ing1: ing1, ingTodos: ingTodos, cargas: cargas, puedeCorregir: !_esDeposito(local) && reales.length === 0 && cargas.length > 0, conteos: reales.slice(0, 12), deposito: _esDeposito(local), ultimoTs: reales.length ? reales[0].ts : 0 };
}
function _insumosParaRol(ins, empleado) {
  if (!ins || empleado.rol === "colaborador") return null;
  return ins;
}

function _filaLocalDe(local) { return _leerCrudo("Locales").filter((l) => String(l.nombre || "").trim() === String(local).trim())[0]; }

/** Conteo de insumos: por insumo, cajas cerradas (entero) + nivel de la caja abierta (0, .25, .5, .75, 1).
 *  items = { id: { c, n } }. En la Planta solo cajas completas (n = 0). Guarda también la comparación contra el conteo anterior. */
function conteoInsumos(clienteId, local, items, empleado) {
  if (ROLES_INSUMOS.indexOf(empleado.rol) === -1) return { ok: false, error: "El conteo de insumos lo hace un responsable." };
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  if (!items || typeof items !== "object" || !Object.keys(items).length) return { ok: false, error: "No hay insumos contados." };
  const filaLocal = _filaLocalDe(local);
  if (!filaLocal || _esVerdadero(filaLocal.lleva_insumos) !== true) return { ok: false, error: "Este local no lleva insumos secos." };
  const pais = _paisDeLocal(filaLocal);
  const saboresFilas = _leerCrudo("Sabores").filter((s) => _esVerdadero(s.activo) !== false);
  const porId = {};
  saboresFilas.forEach((s) => { if (String(s.familia || "") === "insumos" && _saborEnPais(s, pais)) porId[String(s.id)] = s; });
  const planta = _esDeposito(local);
  const limpio = {}, cajas = {};
  const ids = Object.keys(items);
  for (let i = 0; i < ids.length; i++) {
    const id = String(ids[i]), it = items[id] || {};
    if (!porId[id]) return { ok: false, error: "Hay un insumo que no se usa en este local." };
    const porUnidad = !(Number(porId[id].cantidad_maestra) > 0); // (1.151.0) «Por unidad»: sin caja ni nivel de abierta, se cuenta la cantidad de unidades
    const c = Number(it.c), n = (planta || porUnidad) ? 0 : Number(it.n);
    if (!isFinite(c) || c < 0 || Math.floor(c) !== c || c > (porUnidad ? 9999999 : 99999)) return { ok: false, error: porUnidad ? "Las unidades tienen que ser un número entero, 0 o más." : "Las cajas cerradas tienen que ser un número entero, 0 o más." };
    if (!isFinite(n) || NIVELES_INSUMO.indexOf(n) === -1) return { ok: false, error: "El nivel de la caja abierta tiene que ser vacía, ¼, ½, ¾ o llena." };
    limpio[id] = { c: c, n: n };
    cajas[id] = _r2(c + n);
  }
  _hojaConteosInsumos();
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    if (clienteId) {
      const ya = _leerConteosInsumos(local).filter((r) => String(r.clienteId) === String(clienteId))[0];
      if (ya) return { ok: true, id: ya.id, repetido: true };
    }
    const todosReg = _leerCrudo("Registros").filter((r) => String(r.local || "").trim() === String(local).trim());
    const info = _insumosDeLocal(local, filaLocal, saboresFilas, todosReg);
    const ahora = Date.now();
    const cmp = {};
    Object.keys(limpio).forEach((id) => {
      const u = info.ult[id], ing = info.ing[id] || 0, sal = info.sal[id] || 0;
      // (1.154.0) Sin conteo ni base pero con ingresos: el local arranca de cero con esos ingresos → «Había» = 0 y SÍ hay consumo.
      const arranque = !u && ing > 0;
      const hab = u ? u.cajas : (arranque ? 0 : null);
      const deb = hab === null ? null : _r2(hab + ing - sal), con = cajas[id];
      const cons = deb === null ? null : _r2(deb - con);
      const desde = u ? u.ts : (arranque ? info.ing1[id] : 0);
      cmp[id] = { hab: hab, ing: ing, sal: sal, deb: deb, con: con, cons: cons, dias: desde ? Math.max(1, Math.round((ahora - desde) / 864e5)) : 0, neg: cons !== null && cons < 0 };
      if (arranque) cmp[id].ini = true;
      cmp[id].desde = desde || 0;
      if (u && u.base) cmp[id].base = true;
    });
    const dias = info.ultimoTs ? Math.max(1, Math.round((ahora - info.ultimoTs) / 864e5)) : 0;
    const r = _escribirCrudo("ConteosInsumos", { clienteId: clienteId || "", local: local, ts: ahora, empleadoId: empleado.id, empleado: empleado.nombre, items: JSON.stringify(limpio), cajas: JSON.stringify(cajas), cmp: JSON.stringify(cmp), dias: dias });
    _auditar("conteo_insumos", empleado.id, empleado.nombre, local + ": conteo de " + Object.keys(limpio).length + " insumos");
    _invalidarCacheDatos(local);
    return { ok: true, id: r.id, ts: ahora, cmp: cmp, dias: dias };
  } finally { lock.releaseLock(); }
}

/** (1.155.0) Corrige la CARGA INICIAL de insumos (la fila tipo=base de ConteosInsumos que deja el primer ingreso con la caja abierta).
 *  Solo mientras el local NO tenga ningún conteo de insumos (el primer conteo la deja fija). items = { id: { c, n } } solo de los insumos de esa carga.
 *  Consistencia con el ingreso asociado: la carga y su ingreso comparten el ts; la base guarda cerradas (c) + nivel (n) y el ingreso guarda las cajas «c».
 *  Al corregir se actualiza la base Y las cajas de ese mismo ingreso (si quedó en 0 se saca el renglón; si el ingreso no existía y c>0 se crea con el mismo ts).
 *  Así el stock (base) y los ingresos nunca se suman dos veces. Se conserva el original y quién corrigió y cuándo. */
function corregirCargaInicial(local, cargaId, items, empleado) {
  if (ROLES_INSUMOS.indexOf(empleado.rol) === -1) return { ok: false, error: "La carga inicial la corrige un responsable." };
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  if (_esDeposito(local)) return { ok: false, error: "La Planta no tiene carga inicial con caja abierta." };
  if (!items || typeof items !== "object" || !Object.keys(items).length) return { ok: false, error: "No hay cantidades para corregir." };
  const filaLocal = _filaLocalDe(local);
  if (!filaLocal || _esVerdadero(filaLocal.lleva_insumos) !== true) return { ok: false, error: "Este local no lleva insumos secos." };
  _hojaConteosInsumos();
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const filas = _leerConteosInsumos(local);
    if (filas.some((r) => String(r.tipo || "") !== "base")) return { ok: false, error: "Ya hay un conteo de insumos: la carga inicial quedó fija." };
    const carga = filas.filter((r) => String(r.id) === String(cargaId) && String(r.tipo || "") === "base")[0];
    if (!carga) return { ok: false, error: "No se encontró esa carga inicial." };
    const pais = _paisDeLocal(filaLocal);
    const porId = {};
    _leerCrudo("Sabores").forEach((s) => { if (String(s.familia || "") === "insumos" && _saborEnPais(s, pais)) porId[String(s.id)] = s; });
    const itOrig = _jsonObj(carga.items, {});
    const nuevo = Object.assign({}, itOrig), cajas = _jsonObj(carga.cajas, {});
    const ids = Object.keys(items);
    for (let i = 0; i < ids.length; i++) {
      const id = String(ids[i]), it = items[id] || {};
      if (!itOrig[id]) return { ok: false, error: "Ese insumo no figura en la carga inicial." };
      if (!porId[id] || !(Number(porId[id].cantidad_maestra) > 0)) return { ok: false, error: "La carga inicial solo corrige insumos «por caja»." };
      const c = Number(it.c), n = Number(it.n);
      if (!isFinite(c) || c < 0 || Math.floor(c) !== c || c > 99999) return { ok: false, error: "Las cajas cerradas tienen que ser un número entero, 0 o más." };
      if (!isFinite(n) || NIVELES_INSUMO.indexOf(n) === -1) return { ok: false, error: "El nivel de la caja abierta tiene que ser vacía, ¼, ½, ¾ o llena." };
      nuevo[id] = { c: c, n: n };
      cajas[id] = _r2(c + n);
    }
    const ts = Number(carga.ts);
    // Ingreso asociado (mismo ts, subtipo insumos, no anulado): se ajustan sus cajas a las «cerradas» corregidas.
    const reg = _leerCrudo("Registros").filter((r) => String(r.local || "").trim() === String(local).trim() && String(r.subtipo || "") === "insumos" && String(r.tipo || "") === "ingreso" && Number(r.ts) === ts && !r.anulado_ts && !r.anulado_por)[0];
    const itReg = reg ? _jsonObj(reg.items, {}) : {};
    ids.forEach((id) => { const c = nuevo[id].c; if (c > 0) itReg[id] = c; else delete itReg[id]; });
    const totalReg = Object.keys(itReg).reduce((a, k) => a + (Number(itReg[k]) || 0), 0);
    if (reg) {
      const rr = _actualizarCrudo("Registros", reg.id, { items: JSON.stringify(itReg), total: totalReg });
      if (!rr.ok) return rr;
    } else if (totalReg > 0) {
      _escribirCrudo("Registros", { clienteId: "", tipo: "ingreso", local: local, empleadoId: carga.empleadoId, empleado: carga.empleado, items: JSON.stringify(itReg), total: totalReg, remito: "", ts: ts, anulado_por: "", anulado_ts: "", motivo: "Insumos secos", foto_remito: "", subtipo: "insumos", kilos: "", vencimientos: "", pesos: "" });
    }
    const ahora = Date.now();
    const original = String(carga.items_original || "") || JSON.stringify(itOrig);
    const rc = _actualizarCrudo("ConteosInsumos", carga.id, { items: JSON.stringify(nuevo), cajas: JSON.stringify(cajas), corregido_por: empleado.nombre, corregido_ts: ahora, items_original: original });
    if (!rc.ok) return rc;
    _auditar("corregir_carga_inicial", empleado.id, empleado.nombre, local + ": corrigió la carga inicial de insumos (" + ids.length + " insumos)");
    _invalidarCacheDatos(local);
    return { ok: true, id: carga.id, corregidoTs: ahora };
  } finally { lock.releaseLock(); }
}

/** Ingreso de insumos: cajas (insumos «por caja») o unidades (insumos «por unidad»). El remito o motivo es opcional. Sin lector de remito, vencimiento ni kilos. */
function ingresoInsumos(clienteId, local, items, remito, empleado, abiertas) {
  if (empleado.rol === "colaborador") return { ok: false, error: "Esta carga la hace un responsable." };
  if (!local) return { ok: false, error: "Falta el local." };
  if (!_puedeVerLocal(empleado, local)) return { ok: false, error: "No tenés acceso a ese local." };
  const filaLocal = _filaLocalDe(local);
  if (!filaLocal || _esVerdadero(filaLocal.lleva_insumos) !== true) return { ok: false, error: "Este local no lleva insumos secos." };
  const pais = _paisDeLocal(filaLocal);
  const porId = {};
  _leerCrudo("Sabores").forEach((s) => { if (String(s.familia || "") === "insumos" && _saborEnPais(s, pais)) porId[String(s.id)] = s; });
  const limpio = {};
  let total = 0;
  const ids = Object.keys(items || {});
  for (let i = 0; i < ids.length; i++) {
    const id = String(ids[i]), q = Number(items[id]);
    if (!porId[id]) return { ok: false, error: "Hay un insumo que no se usa en este local." };
    if (!isFinite(q) || q < 0 || Math.floor(q) !== q || q > 9999999) return { ok: false, error: "Las cantidades tienen que ser números enteros." };
    if (q > 0) { limpio[id] = q; total += q; }
  }
  // (1.154.0) Carga inicial: en el PRIMER ingreso de un insumo «por caja» (sin conteo ni ingresos antes) se puede cargar también el nivel de la caja abierta.
  const bases = {};
  const idsAb = Object.keys(abiertas || {}).filter((id) => abiertas[id] !== null && abiertas[id] !== undefined && abiertas[id] !== "");
  for (let i = 0; i < idsAb.length; i++) {
    const id = String(idsAb[i]), n = Number(abiertas[id]);
    if (!porId[id]) return { ok: false, error: "Hay un insumo que no se usa en este local." };
    if (_esDeposito(local) || !(Number(porId[id].cantidad_maestra) > 0)) return { ok: false, error: "La caja abierta solo se carga en insumos «por caja» de un local." };
    if (!isFinite(n) || NIVELES_INSUMO.indexOf(n) === -1) return { ok: false, error: "El nivel de la caja abierta tiene que ser vacía, ¼, ½, ¾ o llena." };
    // (1.157.0) Nivel 0 (sin caja abierta) es una carga inicial válida: el cliente lo manda para los insumos que no tienen nivel marcado.
    bases[id] = n;
  }
  const hayBases = Object.keys(bases).length > 0;
  if (!total && !hayBases) return { ok: false, error: "No hay cantidades cargadas." };
  _hojaConteosInsumos();
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    if (hayBases) {
      const filasSab = _leerCrudo("Sabores").filter((s) => _esVerdadero(s.activo) !== false);
      const regsLocal = _leerCrudo("Registros").filter((r) => String(r.local || "").trim() === String(local).trim());
      const info0 = _insumosDeLocal(local, filaLocal, filasSab, regsLocal);
      const ya = Object.keys(bases).filter((id) => info0.ult[id] || (info0.ingTodos[id] || 0) > 0);
      if (ya.length) return { ok: false, error: "La carga inicial solo vale la primera vez: " + ya.map((id) => String(porId[id].nombre)).join(", ") + " ya tiene conteo o ingresos." };
    }
    if (clienteId) {
      const existente = _leerUltimasFilas("Registros", 500).filter((r) => r.clienteId && String(r.clienteId) === String(clienteId))[0];
      if (existente) return { ok: true, id: existente.id, repetido: true };
    }
    const ts = Date.now();
    let r = { id: "" };
    if (total) r = _escribirCrudo("Registros", { clienteId: clienteId || "", tipo: "ingreso", local: local, empleadoId: empleado.id, empleado: empleado.nombre, items: JSON.stringify(limpio), total: total, remito: String(remito || "").trim(), ts: ts, anulado_por: "", anulado_ts: "", motivo: "Insumos secos", foto_remito: "", subtipo: "insumos", kilos: "", vencimientos: "", pesos: "" });
    if (hayBases) {
      // El punto de partida: cajas que llegan + nivel de la abierta. Mismo ts que el ingreso: el ingreso queda «dentro» de la base y no se suma dos veces.
      const itB = {}, cjB = {};
      Object.keys(bases).forEach((id) => { const c = limpio[id] || 0; itB[id] = { c: c, n: bases[id] }; cjB[id] = _r2(c + bases[id]); });
      _escribirCrudo("ConteosInsumos", { clienteId: (clienteId || "") + (clienteId ? "-base" : ""), local: local, ts: ts, empleadoId: empleado.id, empleado: empleado.nombre, items: JSON.stringify(itB), cajas: JSON.stringify(cjB), cmp: "{}", dias: 0, tipo: "base" });
    }
    _auditar("ingreso_insumos", empleado.id, empleado.nombre, local + ": ingreso de insumos (" + total + " en total)" + (String(remito || "").trim() ? " · " + String(remito).trim() : ""));
    _invalidarCacheDatos(local);
    return { ok: true, id: r.id, ts: ts };
  } finally { lock.releaseLock(); }
}
