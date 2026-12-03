/**
 * helpView.js - Estado del navegador y navegación de la guía de uso.
 *
 * La tarjeta superior de Información comprueba en local si el navegador tiene
 * contexto seguro y Web Bluetooth, sin enviar nada. Los botones permiten
 * repetir la comprobación, abrir el diagnóstico BLE y desplegar la guía.
 */
import { state } from "./state.js";

function describeBrowser() {
  const ua = navigator.userAgent || "";
  if (/Bluefy/i.test(ua)) return "Bluefy (iOS/iPadOS)";
  if (/WebBLE/i.test(ua)) return "WebBLE (iOS/iPadOS)";
  if (/Edg\//.test(ua)) return "Microsoft Edge";
  if (/OPR\//.test(ua)) return "Opera";
  if (/FxiOS\//.test(ua)) return "Firefox en iOS";
  if (/CriOS\//.test(ua)) return "Chrome en iOS";
  if (/Firefox\//.test(ua)) return "Firefox";
  if (/Chrome\//.test(ua)) {
    return /Android/i.test(ua) ? "Chrome en Android" : "Google Chrome";
  }
  if (/Safari\//.test(ua)) {
    return isIosDevice() ? "Safari en iOS" : "Safari";
  }
  return "Desconocido";
}

function isIosDevice() {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent || "") ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function setStatus(id, text, tone) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  el.classList.remove("is-ok", "is-warn", "is-bad");
  if (tone) el.classList.add(tone);
}

export function refreshHelpStatus() {
  const browserEl = document.getElementById("help-status-browser");
  if (!browserEl) return;

  const browser = describeBrowser();
  const ios = isIosDevice();
  const iosBleBrowser = /Bluefy|WebBLE/i.test(navigator.userAgent || "");
  const secure = !!window.isSecureContext;
  const hasBluetooth = !!navigator.bluetooth;

  setStatus("help-status-browser", browser);

  setStatus(
    "help-status-secure",
    secure ? "Sí (HTTPS o localhost)" : "No: usa HTTPS",
    secure ? "is-ok" : "is-bad",
  );

  if (hasBluetooth) {
    setStatus("help-status-api", "Disponible", "is-ok");
  } else if (ios && !iosBleBrowser) {
    setStatus("help-status-api", "No disponible en este navegador", "is-warn");
  } else {
    setStatus("help-status-api", "No disponible", "is-bad");
  }

  const note = document.getElementById("help-status-note");
  if (!note) return;

  if (ios && !iosBleBrowser && !hasBluetooth) {
    note.hidden = false;
    note.innerHTML =
      '<strong>Estás en iPhone/iPad.</strong> Safari, Chrome y Firefox en iOS no incluyen Web Bluetooth. Abre esta página en <a href="https://apps.apple.com/app/bluefy-web-ble-browser/id1492822055" target="_blank" rel="noopener noreferrer">Bluefy</a> con HTTPS para conectar sensores.';
  } else if (!secure) {
    note.hidden = false;
    note.innerHTML =
      "<strong>Web Bluetooth necesita HTTPS.</strong> Abre la app con <code>https://</code> (o <code>localhost</code>) para conectar sensores. El Rodillo Virtual funciona igualmente.";
  } else if (!hasBluetooth) {
    note.hidden = false;
    note.innerHTML =
      "<strong>Este navegador no ofrece Web Bluetooth.</strong> Puedes usar el Rodillo Virtual o cambiar a Chrome/Edge en Android u ordenador, o a Bluefy en iPhone/iPad.";
  } else {
    note.hidden = true;
    note.textContent = "";
  }
}

function openBleDiagnostics() {
  const navigate = window._navigateTo;
  if (typeof navigate !== "function") return;
  state.connectionsReturnScreen = "help";
  navigate("connections");
  setTimeout(() => {
    const details = document.getElementById("ble-diagnostics");
    if (!details) return;
    details.open = true;
    details.scrollIntoView({ behavior: "smooth", block: "center" });
  }, 120);
}

export function initHelpView() {
  const screen = document.getElementById("screen-help");
  if (!screen || screen.dataset.helpReady === "1") {
    refreshHelpStatus();
    return;
  }
  screen.dataset.helpReady = "1";

  document
    .getElementById("btn-help-check")
    ?.addEventListener("click", refreshHelpStatus);

  document
    .getElementById("btn-help-open-diagnostics")
    ?.addEventListener("click", openBleDiagnostics);

  document
    .getElementById("btn-help-expand-all")
    ?.addEventListener("click", () => {
      screen.querySelectorAll(".help-section").forEach((section) => {
        section.open = true;
      });
    });

  document
    .getElementById("btn-help-collapse-all")
    ?.addEventListener("click", () => {
      screen.querySelectorAll(".help-section").forEach((section) => {
        section.open = false;
      });
    });

  screen.querySelectorAll('.help-toc a[href^="#help-"]').forEach((link) => {
    link.addEventListener("click", (event) => {
      const id = link.getAttribute("href").slice(1);
      const section = document.getElementById(id);
      if (!section) return;
      event.preventDefault();
      section.open = true;
      section.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  refreshHelpStatus();
}
