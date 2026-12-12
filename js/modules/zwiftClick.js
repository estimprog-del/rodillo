// js/modules/zwiftClick.js - Integración de mandos Zwift Click v2 (BLE)
// Protocolo reverse-engineered (ver docs de OpenBikeControl/BikeControl).
// Cada puck es un dispositivo BLE independiente (izquierdo y derecho).

import { state, saveStateToLocalStorage } from "./state.js";
import { showToast, showNotice } from "./toast.js";
import { speak } from "./raceDirector.js";
import { t } from "../core/i18n.js";

// Identificación automática de mandos (izquierdo/derecho).
// Se detecta la primera vez que el usuario pulsa un botón después de conectar.
// Si pulsa flecha -> es izq, si pulsa PLUS/A/B/Y/Z -> es der.
// El mapeo se guarda en localStorage para recordar en futuras conexiones.
const deviceSideMap = JSON.parse(localStorage.getItem("rodilloint_clickDeviceSideMap") || "{}"); // { [deviceId]: "LEFT" | "RIGHT" }

// Rastrea si ya hemos solicitado identificación para un lado concreto para no preguntar dos veces.
const sideIdentificationRequested = { LEFT: false, RIGHT: false };
const SERVICE_LEGACY = "00000001-19ca-4651-86e5-fa29dcdd09d1";
const SERVICE_RIDE = "0000fc82-0000-1000-8000-00805f9b34fb";
const CHAR_ASYNC_LEGACY = "00000002-19ca-4651-86e5-fa29dcdd09d1";
const CHAR_SYNC_RX_LEGACY = "00000003-19ca-4651-86e5-fa29dcdd09d1";
const CHAR_SYNC_TX_LEGACY = "00000004-19ca-4651-86e5-fa29dcdd09d1";
const CHAR_ASYNC_RIDE = "00000002-0000-1000-8000-00805f9b34fb";
const CHAR_SYNC_RX_RIDE = "00000003-0000-1000-8000-00805f9b34fb";
const CHAR_SYNC_TX_RIDE = "00000004-0000-1000-8000-00805f9b34fb";

const RIDEON = new Uint8Array([0x52, 0x69, 0x64, 0x65, 0x4f, 0x6e]); // "RideOn"
// Opcode RESET (Zwift protocol, zp.pbenum Opcode.RESET = 24). Enviar este
// comando reinicia el puck; lo usamos como keep-alive para evitar el bloqueo
// de ~60s del Click v2 izquierdo cuando no se desbloquea via Zwift/Rouvy.
// BikeControl usa la misma estrategia ("restart every minute").
const RESET_CMD = new Uint8Array([0x18]);
const KEEP_ALIVE_RESET_MS = 45000; // antes del bloqueo de ~60s
const RECONNECT_DELAY_MS = 1500;
const MAX_AUTO_RECONNECTS = 8;

// Las notificaciones BLE llegan decenas de veces por segundo. Para no llenar
// la consola en producción, los logs detallados solo se activan con
// ?debug=zwift en la URL.
const ZWIFT_DEBUG = (() => {
  try {
    return new URLSearchParams(window.location.search).get("debug") === "zwift";
  } catch {
    return false;
  }
})();

function debugLog(...args) {
  if (ZWIFT_DEBUG) console.log(...args);
}

// Mapeo de bits (active-low) a nombres de botón
const BIT_TO_BUTTON = {
  0: "LEFT",
  1: "UP",
  2: "RIGHT",
  3: "DOWN",
  4: "A",
  5: "B",
  6: "Y",
  7: "Z",
  8: "MINUS",
  12: "PLUS",
};

// El Click v2 son dos pods de 5 botones:
// - Izquierdo: 4 flechas + MINUS (bajar marcha)
// - Derecho: PLUS (subir marcha) + A, B, Y, Z
export const ZWIFT_CLICK_BUTTONS_BY_SIDE = Object.freeze({
  LEFT: Object.freeze(["UP", "DOWN", "LEFT", "RIGHT", "MINUS"]),
  RIGHT: Object.freeze(["PLUS", "A", "B", "Y", "Z"]),
});

// Unión de todos los botones decodificables (para normalizar datos guardados).
export const ZWIFT_CLICK_BUTTONS = Object.freeze(
  ZWIFT_CLICK_BUTTONS_BY_SIDE.LEFT.concat(ZWIFT_CLICK_BUTTONS_BY_SIDE.RIGHT),
);

// Cada botón existe físicamente en un único mando. Así, aunque un evento llegue
// por la conexión del otro pod (p. ej. si van puenteados), se aplica el mapeo y
// el resaltado del mando correcto.
const BUTTON_SIDE = Object.freeze(
  Object.fromEntries(
    Object.entries(ZWIFT_CLICK_BUTTONS_BY_SIDE).flatMap(([side, buttons]) =>
      buttons.map((button) => [button, side]),
    ),
  ),
);

export const ZWIFT_CLICK_BUTTON_LABELS = Object.freeze({
  PLUS: "PLUS (+)",
  MINUS: "MINUS (−)",
  A: "A",
  B: "B",
  Y: "Y",
  Z: "Z",
  UP: "UP ▲",
  DOWN: "DOWN ▼",
  LEFT: "LEFT ◀",
  RIGHT: "RIGHT ▶",
});

// Catálogo de acciones disponibles para cualquier botón.
export const ZWIFT_CLICK_ACTIONS = Object.freeze([
  { id: "none", label: "Sin acción", group: "General" },

  { id: "gear_up", label: "Subir marcha", group: "Marchas" },
  { id: "gear_down", label: "Bajar marcha", group: "Marchas" },
  { id: "gear_up_continuous", label: "Subir marcha continuo", group: "Marchas" },
  { id: "gear_down_continuous", label: "Bajar marcha continuo", group: "Marchas" },

  { id: "pause", label: "Pausa / Reanudar", group: "Sesión" },
  { id: "stop", label: "Finalizar sesión", group: "Sesión" },
  { id: "fullscreen", label: "Pantalla completa", group: "Sesión" },

  { id: "bias_up", label: "Bias ERG +5 W", group: "ERG" },
  { id: "bias_down", label: "Bias ERG −5 W", group: "ERG" },
  { id: "bias_reset", label: "Reset bias ERG", group: "ERG" },

  { id: "toggle_elevation", label: "Panel elevación", group: "Paneles" },
  { id: "toggle_upcoming", label: "Panel próximo perfil", group: "Paneles" },
  { id: "toggle_progress", label: "Panel progreso ruta", group: "Paneles" },
  { id: "cycle_layout", label: "Ciclar diseño", group: "Paneles" },
  { id: "compact_panels", label: "Paneles compactos", group: "Paneles" },

  { id: "fpv_zoom_in", label: "Zoom FPV +", group: "Mapa" },
  { id: "fpv_zoom_out", label: "Zoom FPV −", group: "Mapa" },
  { id: "cycle_map_engine", label: "Cambiar mapa (2D / 3D / FPV)", group: "Mapa" },
  { id: "toggle_orientation", label: "Orientación Norte / Ruta", group: "Mapa" },
  { id: "nav_left", label: "Girar vista a la izquierda", group: "Mapa" },
  { id: "nav_right", label: "Girar vista a la derecha", group: "Mapa" },

  { id: "radio_play_pause", label: "Radio: play / pausa", group: "Radio" },
  { id: "radio_mute", label: "Radio: mute", group: "Radio" },
  { id: "radio_next", label: "Radio: siguiente", group: "Radio" },
  { id: "radio_prev", label: "Radio: anterior", group: "Radio" },
  { id: "radio_volume_up", label: "Radio: volumen +", group: "Radio" },
  { id: "radio_volume_down", label: "Radio: volumen −", group: "Radio" },
]);

const ACTION_IDS = new Set(ZWIFT_CLICK_ACTIONS.map((action) => action.id));

// Alias de compatibilidad con el mapeo antiguo.
const LEGACY_ACTION_ALIASES = Object.freeze({
  toggle_layout: "cycle_layout",
});

function createDefaultSide(side) {
  if (side === "LEFT") {
    return {
      UP: { short: "fpv_zoom_in", long: "none" },
      DOWN: { short: "fpv_zoom_out", long: "none" },
      LEFT: { short: "nav_left", long: "none" },
      RIGHT: { short: "nav_right", long: "none" },
      MINUS: { short: "gear_down", long: "gear_down_continuous" },
    };
  }
  return {
    PLUS: { short: "gear_up", long: "gear_up_continuous" },
    A: { short: "pause", long: "none" },
    B: { short: "stop", long: "none" },
    Y: { short: "toggle_elevation", long: "none" },
    Z: { short: "cycle_layout", long: "none" },
  };
}

export const ZWIFT_CLICK_DEFAULT_MAPPING = Object.freeze({
  version: 3,
  LEFT: Object.freeze(createDefaultSide("LEFT")),
  RIGHT: Object.freeze(createDefaultSide("RIGHT")),
});

function cloneDefaultMapping() {
  return {
    version: 2,
    LEFT: { ...ZWIFT_CLICK_DEFAULT_MAPPING.LEFT },
    RIGHT: { ...ZWIFT_CLICK_DEFAULT_MAPPING.RIGHT },
  };
}

function normalizeSideMap(rawSide, side) {
  const fallbackSide = ZWIFT_CLICK_DEFAULT_MAPPING[side];
  const result = {};
  for (const button of ZWIFT_CLICK_BUTTONS_BY_SIDE[side]) {
    const rawEntry = rawSide && rawSide[button];
    let shortAction, longAction;

    if (typeof rawEntry === "string") {
      // Formato antiguo (v2): el botón guarda directamente el ID de acción.
      const action = LEGACY_ACTION_ALIASES[rawEntry] || rawEntry;
      shortAction = ACTION_IDS.has(action) ? action : fallbackSide[button].short;
      longAction = "none";
    } else if (rawEntry && typeof rawEntry === "object") {
      // Formato actual (v3): { short, long }.
      shortAction =
        normalizeAction(rawEntry.short) ?? fallbackSide[button].short;
      longAction = normalizeAction(rawEntry.long) ?? "none";
    } else {
      shortAction = fallbackSide[button].short;
      longAction = fallbackSide[button].long;
    }

    result[button] = { short: shortAction, long: longAction };
  }
  return result;
}

function normalizeAction(rawAction) {
  if (!rawAction) return null;
  const action = LEGACY_ACTION_ALIASES[rawAction] || rawAction;
  return ACTION_IDS.has(action) ? action : null;
}

/**
 * Acepta el formato nuevo ({ LEFT, RIGHT }) y el antiguo plano ({ PLUS, ... }).
 * En el formato antiguo solo se conservan PLUS/MINUS (cada uno en su mando
 * físico); el resto vuelve a los valores por defecto.
 */
export function normalizeZwiftClickMapping(raw) {
  if (!raw || typeof raw !== "object") return cloneDefaultMapping();

  if (raw.LEFT || raw.RIGHT) {
    return {
      version: 2,
      LEFT: normalizeSideMap(raw.LEFT, "LEFT"),
      RIGHT: normalizeSideMap(raw.RIGHT, "RIGHT"),
    };
  }

  const mapping = cloneDefaultMapping();
  const minus = normalizeAction(raw.MINUS);
  const plus = normalizeAction(raw.PLUS);
  if (minus) mapping.LEFT.MINUS = { short: minus, long: "none" };
  if (plus) mapping.RIGHT.PLUS = { short: plus, long: "none" };
  return mapping;
}

/** Devuelve una copia normalizada del mapeo del usuario actual. */
export function getZwiftClickMapping() {
  const userKey = state.currentUser?.uuid || state.currentUser?.id;
  const byUser = state.zwiftClickMappingByUser || {};
  if (userKey && byUser[userKey]) {
    return normalizeZwiftClickMapping(byUser[userKey]);
  }
  return normalizeZwiftClickMapping(state.zwiftClickMapping);
}

/** Guarda el mapeo en el perfil actual (y en el estado global de respaldo). */
export function saveZwiftClickMapping(mapping) {
  const normalized = normalizeZwiftClickMapping(mapping);
  const userKey = state.currentUser?.uuid || state.currentUser?.id || "__guest";
  state.zwiftClickMapping = normalized;
  state.zwiftClickMappingByUser = {
    ...(state.zwiftClickMappingByUser || {}),
    [userKey]: normalized,
  };
  saveStateToLocalStorage();
  return normalized;
}

/** Restaura un mando concreto (LEFT/RIGHT) o ambos si no se indica lado. */
export function restoreZwiftClickMapping(side = null) {
  const mapping = getZwiftClickMapping();
  if (side === "LEFT" || side === "RIGHT") {
    mapping[side] = { ...ZWIFT_CLICK_DEFAULT_MAPPING[side] };
  } else {
    mapping.LEFT = { ...ZWIFT_CLICK_DEFAULT_MAPPING.LEFT };
    mapping.RIGHT = { ...ZWIFT_CLICK_DEFAULT_MAPPING.RIGHT };
  }
  return saveZwiftClickMapping(mapping);
}

// Intervalo para el heartbeat preventivo (ms).
const HEARTBEAT_INTERVAL_MS = 20000;

function createConnectionState() {
  return {
    device: null,
    server: null,
    asyncChar: null,
    syncRx: null,
    status: "DESCONECTADO",
    battery: null,
    batteryWarned10: false,
    batteryWarned5: false,
    lastMask: null,
    pressed: new Set(),
    pressedSince: new Map(),
    lastEventTime: 0,
    buttonPressCount: 0,
    unlockHintShown: false,
    unlockHintTimer: null,
    heartbeatTimer: null,
    keepAliveResetTimer: null,
    autoReconnectTimer: null,
    autoReconnectAttempts: 0,
    userDisconnected: false,
    isResetting: false,
  };
}

// Estado por lado
const connections = {
  LEFT: createConnectionState(),
  RIGHT: createConnectionState(),
};

// Bloqueo de conexiones concurrentes por lado (evita doble requestDevice/gatt.connect)
const isConnecting = { LEFT: false, RIGHT: false };

// Timeout de conexión GATT (ms). Si el mando no responde, se aborta en lugar de quedarse pillado.
const CONNECT_TIMEOUT_MS = 10000;

// Permite conectar los dos pucks (LEFT y RIGHT) a la vez.

// Avisos de batería baja: uno al 10% y otro más urgente al 5%, una sola vez
// por conexión y mando.
const LOW_BATTERY_WARN_PERCENT = 10;
const LOW_BATTERY_CRITICAL_PERCENT = 5;

// El Click v2 exige un desbloqueo periódico con Zwift (~24 h). Si el mando
// está conectado pero no envía ninguna pulsación en este tiempo, es probable
// que necesite ese desbloqueo: se avisa una vez por conexión.
const UNLOCK_HINT_DELAY_MS = 180000;

function clearUnlockHintTimer(side) {
  const conn = connections[side];
  if (!conn || !conn.unlockHintTimer) return;
  clearTimeout(conn.unlockHintTimer);
  conn.unlockHintTimer = null;
}

function clearKeepAliveResetTimer(side) {
  const conn = connections[side];
  if (!conn || !conn.keepAliveResetTimer) return;
  clearTimeout(conn.keepAliveResetTimer);
  conn.keepAliveResetTimer = null;
}

function clearAutoReconnectTimer(side) {
  const conn = connections[side];
  if (!conn || !conn.autoReconnectTimer) return;
  clearTimeout(conn.autoReconnectTimer);
  conn.autoReconnectTimer = null;
}

function scheduleUnlockHint(side) {
  const conn = connections[side];
  if (!conn) return;
  clearUnlockHintTimer(side);
  conn.buttonPressCount = 0;
  conn.unlockHintShown = false;
  conn.unlockHintTimer = setTimeout(() => {
    conn.unlockHintTimer = null;
    if (conn.status !== "CONECTADO") return;
    if (conn.buttonPressCount > 0 || conn.unlockHintShown) return;
    conn.unlockHintShown = true;
    const sideName = side === "LEFT" ? "izquierdo" : "derecho";
    showToast(
      `Click ${sideName}: conectado pero sin pulsaciones. Se intentara un reinicio automatico para evitar el bloqueo del Click v2. Si sigue sin responder, abre Zwift/Rouvy una vez para desbloquearlo 24 h.`,
      "warning",
      12000,
    );
    // Tambien por el pinganillo (prioridad: es un aviso puntual y hay que oirlo
    // aunque el director de carrera acabe de hablar).
    speak(
      t("voice.clickNoPulse", { side: sideName }),
      { priority: true },
    );
  }, UNLOCK_HINT_DELAY_MS);
}

function scheduleKeepAliveReset(side) {
  const conn = connections[side];
  if (!conn) return;
  clearKeepAliveResetTimer(side);
  conn.keepAliveResetTimer = setTimeout(async () => {
    conn.keepAliveResetTimer = null;
    if (conn.status !== "CONECTADO" || !conn.syncRx || conn.userDisconnected) return;
    // Evitar resetear mientras el usuario esta manteniendo un boton.
    if (conn.pressed && conn.pressed.size > 0) {
      scheduleKeepAliveReset(side);
      return;
    }

    // Si ya hemos recibido pulsaciones, el mando esta desbloqueado/funcionando.
    // No lo reiniciamos para no introducir cortes de 1-2s innecesarios.
    // (El bloqueo del Click v2 izquierdo se manifiesta como "conectado pero sin
    // pulsaciones" tras ~60s; si hay pulsaciones, no hay bloqueo.)
    if ((conn.buttonPressCount || 0) > 0) {
      debugLog(`[ZwiftClick] ${side} keep-alive: hay pulsaciones, no se resetea`);
      return;
    }

    const sideName = side === "LEFT" ? "izquierdo" : "derecho";
    debugLog(`[ZwiftClick] ${side} keep-alive reset preventivo (anti-bloqueo ~60s)`);
    conn.isResetting = true;
    try {
      await conn.syncRx.writeValueWithoutResponse(RESET_CMD);
      debugLog(`[ZwiftClick] ${side} RESET enviado`);
    } catch (error) {
      console.warn(`[ZwiftClick] ${side} no se pudo enviar RESET, forzando reconexion:`, error);
      conn.isResetting = false;
      try {
        if (conn.device?.gatt?.connected) conn.device.gatt.disconnect();
      } catch {}
      return;
    }

    // Algunos firmwares desconectan tras RESET; otros no. Damos margen y
    // re-hacemos handshake. Si gattserverdisconnected ya disparo reconexion,
    // este bloque no hara dano porque comprobaremos el estado.
    setTimeout(async () => {
      const c = connections[side];
      if (!c || c.userDisconnected) return;
      if (c.status !== "CONECTADO" || !c.syncRx) return;
      try {
        await c.syncRx.writeValueWithoutResponse(RIDEON);
        c.isResetting = false;
        c.autoReconnectAttempts = 0;
        debugLog(`[ZwiftClick] ${side} re-handshake tras RESET OK`);
        // Reprogramar: si siguen sin llegar pulsaciones, volver a resetear.
        if ((c.buttonPressCount || 0) === 0) {
          scheduleKeepAliveReset(side);
        }
      } catch (error) {
        console.warn(`[ZwiftClick] ${side} re-handshake tras RESET fallo:`, error);
        c.isResetting = false;
        try {
          if (c.device?.gatt?.connected) c.device.gatt.disconnect();
        } catch {}
      }
    }, 800);
  }, KEEP_ALIVE_RESET_MS);
}
// Deduplicación entre pucks (ventana 60ms), independiente por lado y botón.
const recentEvents = new Map(); // "LEFT:PLUS" -> timestamp

function isDuplicate(side, button, now) {
  const key = `${side}:${button}`;
  const last = recentEvents.get(key);
  if (last && now - last < 60) return true;
  recentEvents.set(key, now);
  return false;
}

// Modo captura: la UI de configuración recibe las pulsaciones pero no ejecuta
// acciones, para no finalizar una sesión sin querer mientras se mapea.
let captureMode = false;
const pressListeners = new Set();

export function setZwiftClickCaptureMode(enabled) {
  captureMode = Boolean(enabled);
  // Al abrir la configuración se corta cualquier repetición en curso.
  if (captureMode) stopAllHolds();
}

export function onZwiftClickPress(callback) {
  if (typeof callback !== "function") return () => {};
  pressListeners.add(callback);
  return () => pressListeners.delete(callback);
}

function emitPress(side, button) {
  for (const listener of pressListeners) {
    try {
      listener({ side, button });
    } catch (error) {
      console.warn("[ZwiftClick] Error en listener de pulsación:", error);
    }
  }
}

// Parsear varint protobuf simple (un solo byte para valores <128)
function readVarint(bytes, offset) {
  let result = 0;
  let shift = 0;
  let i = offset;
  while (i < bytes.length) {
    const b = bytes[i++];
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7;
  }
  return { value: result, next: i };
}

function decodeNotification(dataView) {
  const bytes = new Uint8Array(dataView.buffer, dataView.byteOffset, dataView.byteLength);
  if (bytes.length === 0) return null;
  const type = bytes[0];
  if (type === 0x23 || type === 0x37 || type === 0x07) {
    // RideKeyPadStatus / ClickKeyPadStatus / PlayKeyPadStatus
    // payload: 0x08 <varint bitmask>
    let offset = 1;
    let mask = null;
    if (bytes[offset] === 0x08) {
      offset++;
      const r = readVarint(bytes, offset);
      mask = r.value;
    }
    return { type: "buttons", mask };
  }
  if (type === 0x19) {
    // battery: 0x19 0x10 <percent> (Click v2, field 2)
    if (bytes.length >= 3 && bytes[1] === 0x10) {
      return { type: "battery", percent: bytes[2] };
    }
    // Play: field 1
    if (bytes.length >= 3 && bytes[1] === 0x08) {
      return { type: "battery", percent: bytes[2] };
    }
    return { type: "battery", percent: bytes[bytes.length - 1] };
  }
  if (type === 0x15) {
    return { type: "keepalive" };
  }
  return { type: "unknown", raw: bytes };
}

function maskToPressed(mask) {
  // 0 significaría "todos los bits a 0" (todos pulsados, imposible en estos
  // mandos); se trata como estado inválido/idle para evitar disparos falsos.
  if (!Number.isFinite(mask) || mask === 0) return [];
  const pressed = [];
  // active-low: bit 0 means pressed
  for (const bitStr in BIT_TO_BUTTON) {
    const bit = Number(bitStr);
    if ((mask & (1 << bit)) === 0) {
      pressed.push(BIT_TO_BUTTON[bit]);
    }
  }
  return pressed;
}

function callWindow(name, ...args) {
  const fn = window[name];
  if (typeof fn !== "function") return false;
  fn(...args);
  return true;
}

const ACTION_HANDLERS = {
  none: () => {},

  // El indicador de marcha ya da feedback visual en sesión; fuera de sesión
  // mostramos toast porque el HUD no está visible (p. ej. probando en Sensores).
  gear_up: ({ silent } = {}) => {
    const before = state.virtualGear;
    callWindow("changeVirtualGear", 1);
    if (!silent && !state.isSessionActive && state.virtualGear !== before) {
      showToast(t("gearChanged", { gear: state.virtualGear }), "info", 800);
    }
  },
  gear_down: ({ silent } = {}) => {
    const before = state.virtualGear;
    callWindow("changeVirtualGear", -1);
    if (!silent && !state.isSessionActive && state.virtualGear !== before) {
      showToast(t("gearChanged", { gear: state.virtualGear }), "info", 800);
    }
  },
  gear_up_continuous: ({ silent } = {}) => {
    const before = state.virtualGear;
    callWindow("changeVirtualGear", 1);
    if (!silent && !state.isSessionActive && state.virtualGear !== before) {
      showToast(t("gearChanged", { gear: state.virtualGear }), "info", 800);
    }
  },
  gear_down_continuous: ({ silent } = {}) => {
    const before = state.virtualGear;
    callWindow("changeVirtualGear", -1);
    if (!silent && !state.isSessionActive && state.virtualGear !== before) {
      showToast(t("gearChanged", { gear: state.virtualGear }), "info", 800);
    }
  },

  pause: () => {
    callWindow("togglePause");
  },
  stop: () => {
    // Evitar múltiples ventanas de confirmación abiertas a la vez.
    if (document.querySelector(".toast-confirm-overlay")) return;
    callWindow("stopSessionFlow");
  },
  fullscreen: () => {
    callWindow("toggleFullscreen");
  },

  bias_up: ({ silent } = {}) => {
    if (callWindow("adjustWorkoutBias", 5) && !silent) showToast("Bias +5 W", "info", 900);
  },
  bias_down: ({ silent } = {}) => {
    if (callWindow("adjustWorkoutBias", -5) && !silent) showToast("Bias −5 W", "info", 900);
  },
  bias_reset: ({ silent } = {}) => {
    if (callWindow("resetWorkoutBias") && !silent) showToast("Bias restablecido", "info", 900);
  },

  toggle_elevation: () => callWindow("toggleWorkoutPanel", "elevation"),
  toggle_upcoming: () => callWindow("toggleWorkoutPanel", "upcoming"),
  toggle_progress: () => callWindow("toggleWorkoutPanel", "progress"),
  cycle_layout: () => callWindow("cycleWorkoutLayout"),
  compact_panels: () => callWindow("toggleCompactWorkoutPanels"),

  fpv_zoom_in: ({ silent } = {}) => {
    if (callWindow("changeFpvZoom", 1) && !silent) showToast("Zoom +", "info", 700);
  },
  fpv_zoom_out: ({ silent } = {}) => {
    if (callWindow("changeFpvZoom", -1) && !silent) showToast("Zoom −", "info", 700);
  },
  cycle_map_engine: () => callWindow("cycleMapEngineFromZwift"),
  toggle_orientation: () => callWindow("toggleMapOrientation"),
  nav_left: () => callWindow("rotateMapView", -15),
  nav_right: () => callWindow("rotateMapView", 15),

  radio_play_pause: () => {
    if (callWindow("radioTogglePlay")) showToast("Radio: play / pausa", "info", 800);
  },
  radio_mute: () => {
    if (callWindow("radioToggleMute")) showToast("Radio: mute", "info", 800);
  },
  radio_next: () => {
    if (callWindow("radioNext")) showToast("Radio: siguiente", "info", 800);
  },
  radio_prev: () => {
    if (callWindow("radioPrev")) showToast("Radio: anterior", "info", 800);
  },
  radio_volume_up: ({ silent } = {}) => {
    if (callWindow("radioVolumeUp") && !silent) showToast("Volumen +", "info", 800);
  },
  radio_volume_down: ({ silent } = {}) => {
    if (callWindow("radioVolumeDown") && !silent) showToast("Volumen −", "info", 800);
  },
};

function executeAction(actionId, context) {
  if (!actionId || actionId === "none") return;
  const handler = ACTION_HANDLERS[actionId];
  if (!handler) {
    console.warn(`[ZwiftClick] Acción desconocida: ${actionId}`, context);
    return;
  }
  try {
    handler(context);
  } catch (error) {
    console.error(`[ZwiftClick] Error ejecutando la acción ${actionId}:`, error);
  }
}

// --- Pulsación mantenida: repetición de acciones continuas ---
const HOLD_REPEAT_DELAY_MS = 500;
const HOLD_REPEAT_INTERVAL_MS = 450;
const HOLD_MAX_DURATION_MS = 20000;

// Solo se repiten acciones que ajustan un valor de forma continua.
const REPEATABLE_ACTIONS = new Set([
  "gear_up",
  "gear_down",
  "gear_up_continuous",
  "gear_down_continuous",
  "bias_up",
  "bias_down",
  "fpv_zoom_in",
  "fpv_zoom_out",
  "nav_left",
  "nav_right",
  "radio_volume_up",
  "radio_volume_down",
]);

const activeHolds = new Map(); // "LEFT:PLUS" -> { delayTimer, repeatTimer, startedAt }

// Pulsación larga: acción alternativa al mantener un botón (umbral 600 ms).
const LONG_PRESS_THRESHOLD_MS = 500;
const activeLongPressTimers = new Map(); // "LEFT:PLUS" -> timeout id

function clearLongPressTimer(side, button) {
  const key = `${side}:${button}`;
  const timer = activeLongPressTimers.get(key);
  if (timer) clearTimeout(timer);
  activeLongPressTimers.delete(key);
}

function stopAllLongPressTimers() {
  for (const key of [...activeLongPressTimers.keys()]) {
    const [side, button] = key.split(":");
    clearLongPressTimer(side, button);
  }
}

function startLongPressTimer(side, button, longAction, shortAction) {
  clearLongPressTimer(side, button);
  if (!longAction || longAction === "none" || longAction === shortAction) return;
  const key = `${side}:${button}`;
  const timer = setTimeout(() => {
    activeLongPressTimers.delete(key);
    executeAction(longAction, { side, button, silent: true });
    if (REPEATABLE_ACTIONS.has(longAction)) {
      startHoldRepeat(side, button, longAction);
    }
  }, LONG_PRESS_THRESHOLD_MS);
  activeLongPressTimers.set(key, timer);
}

function clearHold(key) {
  const hold = activeHolds.get(key);
  if (!hold) return;
  if (hold.delayTimer) clearTimeout(hold.delayTimer);
  if (hold.repeatTimer) clearInterval(hold.repeatTimer);
  activeHolds.delete(key);
}

function stopAllHolds() {
  for (const key of [...activeHolds.keys()]) clearHold(key);
  stopAllLongPressTimers();
}

function startHoldRepeat(side, button, actionId) {
  const key = `${side}:${button}`;
  clearHold(key);
  const hold = { delayTimer: null, repeatTimer: null, startedAt: 0 };

  const repeat = () => {
    if (captureMode || Date.now() - hold.startedAt > HOLD_MAX_DURATION_MS) {
      clearHold(key);
      return;
    }
    executeAction(actionId, { side, button, silent: true });
  };

  hold.delayTimer = setTimeout(() => {
    hold.delayTimer = null;
    if (captureMode) {
      clearHold(key);
      return;
    }
    // Primera repetición a los 500 ms; después cada 450 ms.
    hold.startedAt = Date.now();
    executeAction(actionId, { side, button, silent: true });
    hold.repeatTimer = setInterval(repeat, HOLD_REPEAT_INTERVAL_MS);
  }, HOLD_REPEAT_DELAY_MS);

  activeHolds.set(key, hold);
}

function handleButtonRelease(connectionSide, button) {
  const physicalSide = BUTTON_SIDE[button] || connectionSide;
  clearHold(`${physicalSide}:${button}`);
  clearLongPressTimer(physicalSide, button);
}

function handleButtonPress(side, button) {
  const conn = connections[side];
  if (!conn) return;
  // El mando físico al que pertenece el botón manda sobre la conexión BLE.
  const physicalSide = BUTTON_SIDE[button] || side;
  const now = Date.now();
  if (isDuplicate(physicalSide, button, now)) return;
  emitPress(physicalSide, button);
  if (captureMode) return;
  const mapping = getZwiftClickMapping();
  const buttonMap = mapping[physicalSide]?.[button];
  const shortAction = buttonMap?.short || "none";
  const longAction = buttonMap?.long || "none";
  executeAction(shortAction, { side: physicalSide, button });
  // Pulsación corta: una sola acción. Mantener: repetición de acciones continuas
  // (marcha automática, bias, zoom, navegación, volumen…).
  if (REPEATABLE_ACTIONS.has(shortAction)) {
    startHoldRepeat(physicalSide, button, shortAction);
  }
  // Detectar pulsación larga para ejecutar una acción alternativa configurada.
  startLongPressTimer(physicalSide, button, longAction, shortAction);
}

async function connect(side, knownDevice = null, opts = {}) {
  const { silent = false, isAutoReconnect = false } = opts;
  if (!navigator.bluetooth) {
    showToast("Web Bluetooth no está disponible en este navegador.", "error");
    return false;
  }
  const conn = connections[side];

  // Evitar doble conexión concurrente en el mismo lado.
  if (isConnecting[side]) {
    debugLog(`[ZwiftClick] ${side} ya está conectando, se ignora el segundo intento.`);
    return false;
  }

  // Si este lado ya está conectado, no reconectar.
  if (conn.status === "CONECTADO") {
    return true;
  }

  // Conexión manual: resetea flags de desconexión/reintentos.
  if (!isAutoReconnect) {
    conn.userDisconnected = false;
    conn.autoReconnectAttempts = 0;
  }
  clearAutoReconnectTimer(side);

  // Cada conexión vuelve a avisar de batería baja si corresponde.
  conn.batteryWarned10 = false;
  conn.batteryWarned5 = false;
  conn.isResetting = false;
  isConnecting[side] = true;
  conn.status = "CONECTANDO";
  updateStatus(side, isAutoReconnect ? "RECONECTANDO..." : "CONECTANDO...");
  window.syncZwiftClickHudStatus?.();
  try {
    // Un solo requestDevice: reintentar consume el user gesture y provoca
    // SecurityError en el fallback. Usamos filtros amplios en una sola llamada.
    let device = knownDevice;
    if (!device) {
      device = await navigator.bluetooth.requestDevice({
        filters: [
          { services: [SERVICE_RIDE] },
          { services: [SERVICE_LEGACY] },
          { namePrefix: "Zwift" },
        ],
        optionalServices: [SERVICE_RIDE, SERVICE_LEGACY],
      });
    }
    // Aviso si se elige el mismo puck que ya está conectado en el otro lado.
    const otherSide = side === "LEFT" ? "RIGHT" : "LEFT";
    const other = connections[otherSide];
    if (other?.device?.id && device.id && other.device.id === device.id && other.status === "CONECTADO") {
      const otherName = otherSide === "LEFT" ? "izquierdo" : "derecho";
      const thisName = side === "LEFT" ? "izquierdo" : "derecho";
      showToast(
        `Has seleccionado el mismo mando que ya está conectado como ${otherName}. Elige el otro puck para el lado ${thisName}.`,
        "warning",
        7000,
      );
      conn.status = "DESCONECTADO";
      updateStatus(side, "DESCONECTADO");
      window.syncZwiftClickHudStatus?.();
      return false;
    }

    conn.device = device;
    try {
      localStorage.setItem(`rodilloint_lastZwiftClick_${side}_name`, device.name || "Zwift Click");
      localStorage.setItem(`rodilloint_lastZwiftClick_${side}_id`, device.id || "");
    } catch {}
    debugLog(`[ZwiftClick] ${side} dispositivo: ${device.name || "sin nombre"} (${device.id})`);
    if (conn._onDisconnected) {
      try { device.removeEventListener("gattserverdisconnected", conn._onDisconnected); } catch (e) {}
    }
    const onDisconnected = () => {
      clearUnlockHintTimer(side);
      clearKeepAliveResetTimer(side);
      if (conn.heartbeatTimer) {
        clearInterval(conn.heartbeatTimer);
        conn.heartbeatTimer = null;
      }
      stopAllHolds();
      const wasResetting = conn.isResetting;
      const shouldAutoReconnect = !conn.userDisconnected && !!conn.device && conn.autoReconnectAttempts < MAX_AUTO_RECONNECTS;
      conn.status = "DESCONECTADO";
      conn.server = null;
      conn.asyncChar = null;
      conn.syncRx = null;
      conn.pressed = new Set();
      conn.pressedSince = new Map();
      conn.isResetting = false;
      updateStatus(side, "DESCONECTADO");
      updateBattery(side, null);
      window.syncZwiftClickHudStatus?.();

      if (shouldAutoReconnect) {
        conn.autoReconnectAttempts = (conn.autoReconnectAttempts || 0) + 1;
        const sideName = side === "LEFT" ? "izquierdo" : "derecho";
        const delay = wasResetting ? RECONNECT_DELAY_MS : 2500;
        debugLog(`[ZwiftClick] ${side} desconectado (reset=${wasResetting}), reintento ${conn.autoReconnectAttempts}/${MAX_AUTO_RECONNECTS} en ${delay}ms`);
        updateStatus(side, "RECONECTANDO...");
        window.syncZwiftClickHudStatus?.();
        clearAutoReconnectTimer(side);
        conn.autoReconnectTimer = setTimeout(async () => {
          conn.autoReconnectTimer = null;
          if (conn.userDisconnected || !conn.device) return;
          try {
            const ok = await connect(side, conn.device, { silent: wasResetting, isAutoReconnect: true });
            if (!ok && !conn.userDisconnected && conn.autoReconnectAttempts < MAX_AUTO_RECONNECTS) {
              // Reintentar una vez mas con backoff simple.
              clearAutoReconnectTimer(side);
              conn.autoReconnectTimer = setTimeout(() => {
                conn.autoReconnectTimer = null;
                if (!conn.userDisconnected && conn.device) {
                  connect(side, conn.device, { silent: true, isAutoReconnect: true }).catch(() => {});
                }
              }, 3000);
            }
          } catch (e) {
            console.warn(`[ZwiftClick] ${side} auto-reconexion fallo:`, e);
          }
        }, delay);
      } else {
        const sideName = side === "LEFT" ? "izquierdo" : "derecho";
        showToast(`Zwift Click ${sideName} desconectado.`, "warning");
        // Si el usuario no lo desconecto manualmente, dejamos el device para
        // permitir reconexion manual rapida, pero limpiamos estado.
        if (conn.userDisconnected) {
          conn.device = null;
        }
      }
    };
    conn._onDisconnected = onDisconnected;
    device.addEventListener("gattserverdisconnected", onDisconnected);

    const server = await Promise.race([
      device.gatt.connect(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`TIMEOUT después de ${CONNECT_TIMEOUT_MS / 1000}s`)), CONNECT_TIMEOUT_MS),
      ),
    ]);
    conn.server = server;

    // Obtener servicio (ride o legacy)
    let service = null;
    let serviceUuid = null;
    for (const su of [SERVICE_RIDE, SERVICE_LEGACY]) {
      try {
        service = await server.getPrimaryService(su);
        serviceUuid = su;
        break;
      } catch (e) {}
    }
    if (!service) throw new Error("No se encontró servicio Zwift (ride/legacy).");

    // Listar characteristics y seleccionar por propiedades (no por UUID fijo)
    const chars = await service.getCharacteristics();
    debugLog("[ZwiftClick] Servicio:", serviceUuid, "chars:", chars.map(c => c.uuid + " props=" + JSON.stringify(c.properties)));
    let asyncChar = null;
    let syncRx = null;
    let syncTx = null;
    for (const c of chars) {
      const props = c.properties;
      if (!asyncChar && (props.notify || props.indicate)) asyncChar = c;
      if (!syncRx && (props.write || props.writeWithoutResponse)) syncRx = c;
      if (!syncTx && props.indicate) syncTx = c;
    }
    // Si solo hay una char writable, usarla para syncRx
    if (!syncRx && chars.length > 0) syncRx = chars.find(c => c.properties.write || c.properties.writeWithoutResponse) || chars[0];
    if (!asyncChar && chars.length > 0) asyncChar = chars[0];

    if (!asyncChar) throw new Error("No se encontró characteristic de notificaciones (async).");
    if (!syncRx) throw new Error("No se encontró characteristic de escritura (sync rx).");

    conn.asyncChar = asyncChar;
    conn.syncRx = syncRx;

    // Suscribirse a notificaciones ASYNC
    await asyncChar.startNotifications();
    const onAsyncCharChange = (ev) => {
      const dv = ev.target.value;
      const msg = decodeNotification(dv);
      if (!msg) return;

      const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
      debugLog("[ZwiftClick]", side, `notify (${msg.type}):`, Array.from(bytes).map(b=>b.toString(16).padStart(2,'0')).join(' '));

      // Bandera para identificar el lado del mando tras la conexión (solo una vez por conexión).
      // Se usa un closure para conservar el estado entre llamadas al listener.
      if (!("__identificationDone" in conn)) {
        conn.__identificationDone = false;
      }

      if (msg.type === "buttons" && msg.mask !== null) {
        conn.lastMask = msg.mask;
        const pressed = maskToPressed(msg.mask);
        const nowMs = Date.now();

        // Auto-liberar botones "pegados" si se perdió el evento de soltado.
        const STUCK_BUTTON_MS = 8000;
        if (conn.pressedSince) {
          for (const [btn, since] of [...conn.pressedSince.entries()]) {
            if (nowMs - since > STUCK_BUTTON_MS && conn.pressed?.has(btn)) {
              conn.pressed.delete(btn);
              conn.pressedSince.delete(btn);
              handleButtonRelease(side, btn);
              debugLog("[ZwiftClick]", side, "stuck release:", btn);
            }
          }
        }

        const previous = conn.pressed || new Set();
        conn.pressed = new Set(pressed);
        // Mantener timestamps de pulsación (para detectar botones pegados).
        if (!conn.pressedSince) conn.pressedSince = new Map();
        for (const btn of pressed) {
          if (!conn.pressedSince.has(btn)) conn.pressedSince.set(btn, nowMs);
        }
        for (const btn of [...conn.pressedSince.keys()]) {
          if (!conn.pressed.has(btn)) conn.pressedSince.delete(btn);
        }

        const newlyPressed = pressed.filter((btn) => !previous.has(btn));
        const released = [...previous].filter((btn) => !conn.pressed.has(btn));
        if (newlyPressed.length > 0) {
          conn.buttonPressCount = (conn.buttonPressCount || 0) + newlyPressed.length;
          debugLog("[ZwiftClick]", side, "pressed:", newlyPressed.join(','));
        }
        // Al soltar se detiene cualquier repetición de pulsación mantenida.
        for (const btn of released) handleButtonRelease(side, btn);
        for (const btn of newlyPressed) {
          handleButtonPress(side, btn);
        }
      } else if (msg.type === "buttons" && msg.mask !== null) {
        conn.lastMask = msg.mask;
        const pressed = maskToPressed(msg.mask);
        const nowMs = Date.now();

        // Auto-liberar botones "pegados" si se perdió el evento de soltado.
        const STUCK_BUTTON_MS = 8000;
        if (conn.pressedSince) {
          for (const [btn, since] of [...conn.pressedSince.entries()]) {
            if (nowMs - since > STUCK_BUTTON_MS && conn.pressed?.has(btn)) {
              conn.pressed.delete(btn);
              conn.pressedSince.delete(btn);
              handleButtonRelease(side, btn);
              debugLog("[ZwiftClick]", side, "stuck release:", btn);
            }
          }
        }

        const previous = conn.pressed || new Set();
        conn.pressed = new Set(pressed);
        // Mantener timestamps de pulsación (para detectar botones pegados).
        if (!conn.pressedSince) conn.pressedSince = new Map();
        for (const btn of pressed) {
          if (!conn.pressedSince.has(btn)) conn.pressedSince.set(btn, nowMs);
        }
        for (const btn of [...conn.pressedSince.keys()]) {
          if (!conn.pressed.has(btn)) conn.pressedSince.delete(btn);
        }

        const newlyPressed = pressed.filter((btn) => !previous.has(btn));
        const released = [...previous].filter((btn) => !conn.pressed.has(btn));
        if (newlyPressed.length > 0) {
          conn.buttonPressCount = (conn.buttonPressCount || 0) + newlyPressed.length;
          debugLog("[ZwiftClick]", side, "pressed:", newlyPressed.join(','));
        }
        // Al soltar se detiene cualquier repetición de pulsación mantenida.
        for (const btn of released) handleButtonRelease(side, btn);
        for (const btn of newlyPressed) {
          handleButtonPress(side, btn);
        }
      } else if (msg.type === "battery") {
        conn.battery = msg.percent;
        updateBattery(side, msg.percent);
        notifyLowBattery(side, msg.percent);
        debugLog("[ZwiftClick]", side, "battery:", msg.percent + "%");
      } else if (msg.type === "keepalive") {
        // Responder al keepalive para evitar que el mando entre en reposo.
        // Algunos Click v2 (especialmente el izquierdo en ciertos firmwares)
        // dejan de enviar datos si no hay respuesta en menos de 1 minuto.
        if (conn.syncRx) {
          conn.syncRx.writeValueWithoutResponse(RIDEON).catch(() => {});
        }
      }
    };
    asyncChar.addEventListener("characteristicvaluechanged", onAsyncCharChange);
    conn._onAsyncCharChange = onAsyncCharChange;

    // Suscribirse a SYNC_TX (indicate) si existe
    if (syncTx) {
      try {
        await syncTx.startNotifications();
        const onSyncTxChange = () => {};
        syncTx.addEventListener("characteristicvaluechanged", onSyncTxChange);
        conn._onSyncTxChange = onSyncTxChange;
      } catch (e) {}
    }

    // Handshake: escribir "RideOn"
    debugLog("[ZwiftClick]", side, "sending RideOn handshake...");
    await syncRx.writeValueWithoutResponse(RIDEON);
    debugLog("[ZwiftClick]", side, "handshake sent.");

    conn.pressed = new Set();
    conn.pressedSince = new Map();
    conn.status = "CONECTADO";

    if (conn.heartbeatTimer) clearInterval(conn.heartbeatTimer);
    conn.heartbeatTimer = setInterval(() => {
      if (conn.status === "CONECTADO" && conn.syncRx) {
        conn.syncRx.writeValueWithoutResponse(RIDEON).catch(() => {});
      }
    }, HEARTBEAT_INTERVAL_MS);

    // Intentar identificar el lado del mando si no está identificado aún.
    if (!isAutoReconnect) {
      setTimeout(() => {
        // Si ya tenemos el ID de este dispositivo mapeado a un lado, no volvemos a preguntar.
        if (conn.device?.id && deviceSideMap[conn.device.id]) {
          debugLog("[ZwiftClick]", side, "lado ya identificado como", deviceSideMap[conn.device.id]);
          return;
        }
        // Si ya identificamos ambos lados, no hacemos nada.
        if (Object.values(deviceSideMap).filter(v => v).length >= 2) return;

        // Solicitamos al usuario que pulse un botón para identificar el mando.
        showToast(
          "Pulsa un botón en el mando Zwift Click para identificarlo automáticamente.\n" +
          "(Flechas = Izquierda, PLUS/A/B/Y/Z = Derecha)",
          "info",
          10000,
        );
      }, 3000);
    }

    updateStatus(side, "CONECTADO");
    scheduleUnlockHint(side);
    // Solo el puck izquierdo sufre el bloqueo de ~60s sin desbloqueo Zwift.
    // El derecho no se bloquea, asi que no lo reiniciamos para evitar cortes.
    if (side === "LEFT") {
      scheduleKeepAliveReset(side);
    }
    conn.autoReconnectAttempts = 0;
    const sideName = side === "LEFT" ? "izquierdo" : "derecho";
    if (!silent) {
      showToast(`Zwift Click ${sideName} conectado: ${device.name || "dispositivo"}`, "success");
    } else {
      debugLog(`[ZwiftClick] ${side} reconectado silenciosamente`);
    }
    window.syncZwiftClickHudStatus?.();
    return true;
  } catch (error) {
    console.error(`[ZwiftClick] Error conectando ${side}:`, error);
    if (conn) { conn.status = "DESCONECTADO"; conn.isResetting = false; }
    clearUnlockHintTimer(side);
    clearKeepAliveResetTimer(side);
    stopAllHolds();
    updateStatus(side, "DESCONECTADO");
    window.syncZwiftClickHudStatus?.();
    const sideName = side === "LEFT" ? "izquierdo" : "derecho";
    if (error && error.name === "NotFoundError" && String(error.message||"").includes("cancelled")) {
      if (!silent) showToast(`Conexión cancelada para Zwift Click ${sideName}.`, "info");
    } else {
      if (!silent) showToast(`No se pudo conectar Zwift Click ${sideName}: ${error?.message || error}`, "error");
    }
    return false;
  } finally {
    isConnecting[side] = false;
  }
}

function disconnect(side) {
  const conn = connections[side];
  if (!conn) return;
  conn.userDisconnected = true;
  clearUnlockHintTimer(side);
  clearKeepAliveResetTimer(side);
  clearAutoReconnectTimer(side);
  if (conn.heartbeatTimer) {
    clearInterval(conn.heartbeatTimer);
    conn.heartbeatTimer = null;
  }
  stopAllHolds();

  // Remover listeners de características para evitar callbacks huérfanos al reconectar.
  if (conn.asyncChar && conn._onAsyncCharChange) {
    try { conn.asyncChar.removeEventListener("characteristicvaluechanged", conn._onAsyncCharChange); } catch (e) {}
    conn._onAsyncCharChange = null;
  }
  if (conn.syncTx && conn._onSyncTxChange) {
    try { conn.syncTx.removeEventListener("characteristicvaluechanged", conn._onSyncTxChange); } catch (e) {}
    conn._onSyncTxChange = null;
  }

  if (conn.device && conn._onDisconnected) {
    try { conn.device.removeEventListener("gattserverdisconnected", conn._onDisconnected); } catch (e) {}
    conn._onDisconnected = null;
  }
  if (conn.device && conn.device.gatt && conn.device.gatt.connected) {
    try { conn.device.gatt.disconnect(); } catch (e) {}
  }
  conn.device = null;
  conn.server = null;
  conn.asyncChar = null;
  conn.syncRx = null;
  conn.status = "DESCONECTADO";
  conn.battery = null;
  conn.batteryWarned10 = false;
  conn.batteryWarned5 = false;
  conn.lastMask = null;
  conn.pressed = new Set();
  conn.pressedSince = new Map();
  updateStatus(side, "DESCONECTADO");
  updateBattery(side, null);
  const sideName = side === "LEFT" ? "izquierdo" : "derecho";
  showToast(`Zwift Click ${sideName} desconectado.`, "info");
  window.syncZwiftClickHudStatus?.();
}

function updateStatus(side, status) {
  // side puede ser "LEFT", "RIGHT" o "CLICK" (estado unificado en la UI).
  const label = document.getElementById(`status-label-ZWIFT-${side}`);
  if (label) {
    if (status === "DESCONECTADO") {
      let lastName = null;
      try { lastName = localStorage.getItem(`rodilloint_lastZwiftClick_${side}_name`); } catch {}
      label.textContent = lastName ? t("disconnectedLast", { name: lastName }) : t("disconnectedStatus");
    } else {
      label.textContent = status;
    }
  }
  const connected = status === "CONECTADO";
  const btn = document.getElementById(`btn-connect-ZWIFT-${side}`);
  if (btn) {
    btn.textContent = connected ? t("disconnectBtn") : t("connectBtn");
    btn.className = connected ? "btn btn-danger btn-sm" : "btn btn-dark btn-sm";
  }
  // Misma apariencia que el resto de tarjetas de sensores.
  const card = document.getElementById(`sensor-ZWIFT-${side}`);
  if (card) {
    card.className = connected
      ? "glass-card sensor-card connected"
      : "glass-card sensor-card disconnected";
  }
  const conn = connections[side];
  if (conn) conn.status = status;
}

function updateBattery(side, percent) {
  // side puede ser "LEFT", "RIGHT" o "CLICK" (estado unificado en la UI).
  const el = document.getElementById(`battery-ZWIFT-${side}`);
  if (!el) return;
  if (percent === null || percent === undefined) {
    el.textContent = "";
    el.style.color = "";
    return;
  }
  const value = Number(percent);
  if (!Number.isFinite(value)) {
    el.textContent = "";
    el.style.color = "";
    return;
  }
  el.textContent = `Batería: ${Math.round(value)}%`;
  el.style.color =
    value <= LOW_BATTERY_CRITICAL_PERCENT
      ? "#ef4444"
      : value <= LOW_BATTERY_WARN_PERCENT
        ? "#f59e0b"
        : "";
}

function notifyLowBattery(side, percent) {
  const conn = connections[side];
  if (!conn) return;
  const value = Number(percent);
  if (!Number.isFinite(value)) return;
  const sideName = side === "LEFT" ? "izquierdo" : "derecho";

  if (value <= LOW_BATTERY_CRITICAL_PERCENT) {
    if (conn.batteryWarned5) return;
    conn.batteryWarned5 = true;
    conn.batteryWarned10 = true;
    showNotice(
      `Batería crítica en el Click ${sideName}: ${Math.round(value)}%. Cámbiale la pila ya para no quedarte sin cambios.`,
      "Aceptar",
      "danger",
    );
    return;
  }

  if (value <= LOW_BATTERY_WARN_PERCENT && !conn.batteryWarned10) {
    conn.batteryWarned10 = true;
    showNotice(
      `Batería baja en el Click ${sideName}: ${Math.round(value)}%. Cámbiale la pila antes de la próxima sesión.`,
      "Aceptar",
      "warning",
    );
  }
}

export function isZwiftClickConnected(side) {
  return connections[side].status === "CONECTADO";
}

export function disconnectAll() {
  disconnect("LEFT");
  disconnect("RIGHT");
}

// Migra el mapeo plano antiguo al primer usuario que abra la app.
function migrateLegacyMappingIfNeeded() {
  const userKey = state.currentUser?.uuid || state.currentUser?.id;
  const byUser = state.zwiftClickMappingByUser || {};
  const legacy = state.zwiftClickMapping;
  if (
    !userKey ||
    byUser[userKey] ||
    Object.keys(byUser).length > 0 ||
    !legacy ||
    legacy.LEFT ||
    legacy.RIGHT
  ) {
    return;
  }
  const normalized = normalizeZwiftClickMapping(legacy);
  byUser[userKey] = normalized;
  state.zwiftClickMappingByUser = byUser;
  state.zwiftClickMapping = normalized;
  saveStateToLocalStorage();
}

async function tryAutoReconnectZwiftClick() {
  if (!navigator.bluetooth?.getDevices) return;
  let devices = [];
  try {
    devices = await navigator.bluetooth.getDevices();
  } catch {
    return;
  }
  if (!devices.length) return;

  for (const side of ["LEFT", "RIGHT"]) {
    if (connections[side]?.status !== "DESCONECTADO") continue;
    let lastId = null;
    try { lastId = localStorage.getItem(`rodilloint_lastZwiftClick_${side}_id`); } catch {}
    if (!lastId) continue;
    const device = devices.find((d) => d.id === lastId);
    if (!device) continue;
    debugLog(`[ZwiftClick] Auto-reconnect ${side} -> ${device.name || device.id}`);
    // No bloqueamos la carga si falla.
    void connect(side, device);
  }
}

// Auto-wire button
export function initZwiftClick() {
  migrateLegacyMappingIfNeeded();

  const wireSideButton = (side) => {
    const btn = document.getElementById(`btn-connect-ZWIFT-${side}`);
    if (!btn) return;
    btn.addEventListener("click", () => {
      if (connections[side]?.status === "CONECTADO" || connections[side]?.status === "CONECTANDO") {
        disconnect(side);
      } else {
        void connect(side);
      }
    });
  };

  wireSideButton("LEFT");
  wireSideButton("RIGHT");

  // Mostrar último dispositivo conocido en las tarjetas.
  for (const side of ["LEFT", "RIGHT"]) {
    if (connections[side].status === "DESCONECTADO") {
      updateStatus(side, "DESCONECTADO");
    }
  }

  // Compatibilidad con el botón único antiguo (si existiera en HTML cacheado).
  const legacyBtn = document.getElementById("btn-connect-ZWIFT-CLICK");
  if (legacyBtn) {
    legacyBtn.addEventListener("click", () => {
      const anyConnected = ["LEFT", "RIGHT"].some(
        (side) => connections[side]?.status === "CONECTADO" || connections[side]?.status === "CONECTANDO",
      );
      if (anyConnected) {
        disconnectAll();
      } else {
        void connect("LEFT");
      }
    });
  }

  // Exponer globalmente
  window.connectZwiftClick = connect;
  window.disconnectZwiftClick = disconnect;
  window.disconnectAllZwiftClick = disconnectAll;
  window.zwiftClickConnections = connections;
  window.tryAutoReconnectZwiftClick = tryAutoReconnectZwiftClick;

  // Reintento silencioso si el navegador permite getDevices().
  void tryAutoReconnectZwiftClick();
}

// Exportar para uso en sensorConnections.js (HUD de sesión)
export const zwiftClickConnections = connections;
