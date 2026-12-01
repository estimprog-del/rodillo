// js/modules/zwiftClick.js - Integración de mandos Zwift Click v2 (BLE)
// Protocolo reverse-engineered (ver docs de OpenBikeControl/BikeControl).
// Cada puck es un dispositivo BLE independiente (izquierdo y derecho).

import { state } from "./state.js";
import { showToast } from "./toast.js";

// UUIDs
const SERVICE_LEGACY = "00000001-19ca-4651-86e5-fa29dcdd09d1";
const SERVICE_RIDE = "0000fc82-0000-1000-8000-00805f9b34fb";
const CHAR_ASYNC_LEGACY = "00000002-19ca-4651-86e5-fa29dcdd09d1";
const CHAR_SYNC_RX_LEGACY = "00000003-19ca-4651-86e5-fa29dcdd09d1";
const CHAR_SYNC_TX_LEGACY = "00000004-19ca-4651-86e5-fa29dcdd09d1";
const CHAR_ASYNC_RIDE = "00000002-0000-1000-8000-00805f9b34fb";
const CHAR_SYNC_RX_RIDE = "00000003-0000-1000-8000-00805f9b34fb";
const CHAR_SYNC_TX_RIDE = "00000004-0000-1000-8000-00805f9b34fb";

const RIDEON = new Uint8Array([0x52, 0x69, 0x64, 0x65, 0x4f, 0x6e]); // "RideOn"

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

// Estado por lado
const connections = {
  LEFT: { device: null, server: null, asyncChar: null, syncRx: null, status: "DESCONECTADO", battery: null, lastMask: null, lastEventTime: 0 },
  RIGHT: { device: null, server: null, asyncChar: null, syncRx: null, status: "DESCONECTADO", battery: null, lastMask: null, lastEventTime: 0 },
};

// Deduplicación entre pucks (ventana 75ms)
const recentEvents = new Map(); // button -> timestamp

function isDuplicate(button, now) {
  const last = recentEvents.get(button);
  if (last && now - last < 75) return true;
  recentEvents.set(button, now);
  return false;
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

function defaultAction(button) {
  switch (button) {
    case "PLUS":
      if (typeof window.changeVirtualGear === "function") window.changeVirtualGear(1);
      showToast("Marcha +", "info", 1200);
      return;
    case "MINUS":
      if (typeof window.changeVirtualGear === "function") window.changeVirtualGear(-1);
      showToast("Marcha −", "info", 1200);
      return;
    case "UP":
      if (typeof window.changeFpvZoom === "function") window.changeFpvZoom(1);
      else showToast("Zoom +", "info", 800);
      return;
    case "DOWN":
      if (typeof window.changeFpvZoom === "function") window.changeFpvZoom(-1);
      else showToast("Zoom −", "info", 800);
      return;
    case "A":
      if (typeof window.togglePause === "function") window.togglePause();
      return;
    case "B":
      if (typeof window.stopSessionFlow === "function") {
        // Evitar multiples ventanas de confirmacion: si ya hay una abierta, ignorar
        if (document.querySelector(".toast-confirm-overlay")) return;
        window.stopSessionFlow();
      } else {
        showToast("Botón B", "info", 1200);
      }
      return;
    default:
      showToast(`Zwift Click: ${button}`, "info", 1200);
      return;
  }
}

function handleButtonPress(side, button) {
  const conn = connections[side];
  if (!conn) return;
  const now = Date.now();
  if (isDuplicate(button, now)) return;
  // Mapeo configurable (futuro): state.zwiftClickMapping[button] -> action
  const mapping = (state.zwiftClickMapping && state.zwiftClickMapping[button]) || "default";
  if (mapping === "default" || mapping === "gear_up") {
    if (button === "PLUS") { defaultAction("PLUS"); return; }
  }
  if (mapping === "gear_down" || (mapping === "default" && button === "MINUS")) {
    if (button === "MINUS") { defaultAction("MINUS"); return; }
  }
  defaultAction(button);
}

async function connect(side) {
  if (!navigator.bluetooth) {
    showToast("Web Bluetooth no está disponible en este navegador.", "error");
    return false;
  }
  const conn = connections[side];
  updateStatus(side, "CONECTANDO...");
  try {
    let device = null;
    // Un solo requestDevice (user gesture) con varios filtros
    // Filtro por manufacturer data para distinguir izquierdo (0x0B) / derecho (0x0A)
    const manufFilter = side === "LEFT"
      ? { manufacturerData: [{ companyIdentifier: 0x094a, dataPrefix: new Uint8Array([0x0b]) }] }
      : { manufacturerData: [{ companyIdentifier: 0x094a, dataPrefix: new Uint8Array([0x0a]) }] };
    let filters = [manufFilter, { namePrefix: "Zwift" }];
    try {
      device = await navigator.bluetooth.requestDevice({
        filters,
        optionalServices: [SERVICE_RIDE, SERVICE_LEGACY],
      });
    } catch (e) {
      // Fallback: filtro por servicio
      device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [SERVICE_RIDE] }, { services: [SERVICE_LEGACY] }, { namePrefix: "Zwift" }],
        optionalServices: [SERVICE_RIDE, SERVICE_LEGACY],
      });
    }
    conn.device = device;
    device.addEventListener("gattserverdisconnected", () => {
      conn.status = "DESCONECTADO";
      conn.device = null;
      conn.server = null;
      conn.asyncChar = null;
      conn.syncRx = null;
      updateStatus(side, "DESCONECTADO");
      showToast(`Zwift Click ${side} desconectado.`, "warning");
    });

    const server = await device.gatt.connect();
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
    console.log("[ZwiftClick] Servicio:", serviceUuid, "chars:", chars.map(c => c.uuid + " props=" + c.properties.value));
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
    asyncChar.addEventListener("characteristicvaluechanged", (ev) => {
      const dv = ev.target.value;
      const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
      console.log("[ZwiftClick]", side, "notify:", Array.from(bytes).map(b=>b.toString(16).padStart(2,'0')).join(' '));
      const msg = decodeNotification(dv);
      if (!msg) return;
      if (msg.type === "buttons" && msg.mask !== null) {
        conn.lastMask = msg.mask;
        const pressed = maskToPressed(msg.mask);
        if (pressed.length > 0) console.log("[ZwiftClick]", side, "pressed:", pressed.join(','));
        for (const btn of pressed) {
          handleButtonPress(side, btn);
        }
      } else if (msg.type === "battery") {
        conn.battery = msg.percent;
        updateBattery(side, msg.percent);
        console.log("[ZwiftClick]", side, "battery:", msg.percent + "%");
      }
    });

    // Suscribirse a SYNC_TX (indicate) si existe
    if (syncTx) {
      try {
        await syncTx.startNotifications();
        syncTx.addEventListener("characteristicvaluechanged", () => {});
      } catch (e) {}
    }

    // Handshake: escribir "RideOn"
    console.log("[ZwiftClick]", side, "sending RideOn handshake...");
    await syncRx.writeValueWithoutResponse(RIDEON);
    console.log("[ZwiftClick]", side, "handshake sent.");

    conn.status = "CONECTADO";
    updateStatus(side, "CONECTADO");
    showToast(`Zwift Click ${side} conectado: ${device.name || "dispositivo"}`, "success");
    return true;
  } catch (error) {
    console.error(`[ZwiftClick] Error conectando ${side}:`, error);
    if (conn) { conn.status = "DESCONECTADO"; }
    updateStatus(side, "DESCONECTADO");
    if (error && error.name === "NotFoundError" && String(error.message||"").includes("cancelled")) {
      showToast(`Conexión cancelada para Zwift Click ${side}.`, "info");
    } else {
      showToast(`No se pudo conectar Zwift Click ${side}: ${error?.message || error}`, "error");
    }
    return false;
  }
}

function disconnect(side) {
  const conn = connections[side];
  if (!conn) return;
  if (conn.device && conn.device.gatt && conn.device.gatt.connected) {
    try { conn.device.gatt.disconnect(); } catch (e) {}
  }
  conn.device = null;
  conn.server = null;
  conn.asyncChar = null;
  conn.syncRx = null;
  conn.status = "DESCONECTADO";
  conn.battery = null;
  conn.lastMask = null;
  updateStatus(side, "DESCONECTADO");
  updateBattery(side, null);
  showToast(`Zwift Click ${side} desconectado.`, "info");
}

function updateStatus(side, status) {
  const label = document.getElementById(`status-label-ZWIFT-${side}`);
  if (label) label.textContent = status;
  const btn = document.getElementById(`btn-connect-ZWIFT-${side}`);
  if (btn) btn.textContent = status === "CONECTADO" ? "Desconectar" : "Conectar";
  const conn = connections[side];
  if (conn) conn.status = status;
}

function updateBattery(side, percent) {
  const el = document.getElementById(`battery-ZWIFT-${side}`);
  if (!el) return;
  if (percent === null || percent === undefined) {
    el.textContent = "";
  } else {
    el.textContent = `Batería: ${percent}%`;
  }
}

export function isZwiftClickConnected(side) {
  return connections[side].status === "CONECTADO";
}

export function disconnectAll() {
  disconnect("LEFT");
  disconnect("RIGHT");
}

// Auto-wire buttons
export function initZwiftClick() {
  for (const side of ["LEFT", "RIGHT"]) {
    const btn = document.getElementById(`btn-connect-ZWIFT-${side}`);
    if (btn) {
      btn.addEventListener("click", () => {
        if (connections[side].status === "CONECTADO") {
          disconnect(side);
        } else {
          void connect(side);
        }
      });
    }
  }
  // Exponer globalmente
  window.connectZwiftClick = connect;
  window.disconnectZwiftClick = disconnect;
  window.zwiftClickConnections = connections;
}

// Inicializar mapeo por defecto en state
if (!state.zwiftClickMapping) {
  state.zwiftClickMapping = {
    PLUS: "gear_up",
    MINUS: "gear_down",
    A: "pause",
    B: "stop",
    Y: "toggle_elevation",
    Z: "toggle_layout",
    UP: "bias_up",
    DOWN: "bias_down",
    LEFT: "nav_left",
    RIGHT: "nav_right",
  };
}
