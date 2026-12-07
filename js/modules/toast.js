/**
 * toast.js - Sistema de notificaciones toast para RodilloInt
 * Reemplaza alert() y confirm() nativos del navegador.
 * Los mensajes se resuelven con el motor i18n (t): si la clave existe se traduce,
 * si no existe se devuelve el string original (fallback).
 */

import { t } from "../core/i18n.js";

let _toastContainer = null;

function getToastContainer() {
  if (!_toastContainer) {
    _toastContainer = document.createElement("div");
    _toastContainer.id = "toast-container";
    _toastContainer.setAttribute("aria-live", "polite");
    _toastContainer.setAttribute("aria-atomic", "false");
    document.body.appendChild(_toastContainer);
  }
  return _toastContainer;
}

/**
 * Muestra un toast no bloqueante.
 * @param {string} message   Texto del mensaje
 * @param {"info"|"success"|"warning"|"error"} type  Tipo de toast
 * @param {number} duration  Duración en ms (0 = permanente hasta cerrar)
 */
export function showToast(message, type = "info", duration = 4000, params) {
  const text = typeof message === "string" ? t(message, params) : message;
  const container = getToastContainer();

  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.setAttribute("role", "alert");

  const icons = { info: "ℹ️", success: "✅", warning: "⚠️", error: "❌" };

  toast.innerHTML =
    `<span class="toast-icon">${icons[type] ?? "ℹ️"}</span>` +
    `<span class="toast-message">${escapeToastHtml(text)}</span>` +
    `<button class="toast-close" aria-label="Cerrar">×</button>`;

  toast.querySelector(".toast-close").addEventListener("click", () => dismissToast(toast));

  container.appendChild(toast);

  // Forzar reflow para animar entrada
  requestAnimationFrame(() => {
    requestAnimationFrame(() => toast.classList.add("toast-visible"));
  });

  if (duration > 0) {
    setTimeout(() => dismissToast(toast), duration);
  }

  return toast;
}

function dismissToast(toast) {
  toast.classList.remove("toast-visible");
  toast.classList.add("toast-hiding");
  toast.addEventListener("transitionend", () => toast.remove(), { once: true });
  // Fallback por si transitionend no dispara
  setTimeout(() => toast.remove(), 400);
}

/**
 * Reemplaza confirm() nativo con un diálogo modal no bloqueante.
 * @param {string} message    Texto de la pregunta
 * @param {string} confirmText  Texto del botón afirmativo
 * @param {"danger"|"primary"} confirmStyle  Estilo del botón
 * @returns {Promise<boolean>}
 */
export function showConfirm(message, confirmText = t("acceptBtn"), confirmStyle = "danger") {
  const text = typeof message === "string" ? t(message) : message;
  const resolvedConfirmText = typeof confirmText === "string" ? t(confirmText) : confirmText;
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "toast-confirm-overlay";

    overlay.innerHTML =
      `<div class="toast-confirm-box" role="dialog" aria-modal="true">` +
        `<p class="toast-confirm-message">${escapeToastHtml(text)}</p>` +
        `<div class="toast-confirm-actions">` +
          `<button class="toast-btn toast-btn-cancel">${t("cancelBtn")}</button>` +
          `<button class="toast-btn toast-btn-confirm toast-btn-${confirmStyle}">${escapeToastHtml(resolvedConfirmText)}</button>` +
        `</div>` +
      `</div>`;

    function close(result) {
      overlay.classList.add("toast-confirm-hiding");
      overlay.addEventListener("transitionend", () => overlay.remove(), { once: true });
      setTimeout(() => overlay.remove(), 350);
      resolve(result);
    }

    overlay.querySelector(".toast-btn-cancel").addEventListener("click", () => close(false));
    overlay.querySelector(".toast-btn-confirm").addEventListener("click", () => close(true));
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(false); });

    document.body.appendChild(overlay);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => overlay.classList.add("toast-confirm-visible"));
    });

    // Focus en botón cancelar por seguridad
    setTimeout(() => overlay.querySelector(".toast-btn-cancel")?.focus(), 50);
  });
}

let noticeQueue = Promise.resolve();

/**
 * Muestra un aviso modal con un único botón (por defecto "Aceptar").
 * Los avisos se encolan para no apilarse si llegan varios a la vez.
 * @param {string} message    Texto del aviso
 * @param {string} buttonText Texto del botón
 * @param {"primary"|"warning"|"danger"} style  Estilo del botón
 * @returns {Promise<boolean>}
 */
export function showNotice(message, buttonText = t("acceptBtn"), style = "primary") {
  const text = typeof message === "string" ? t(message) : message;
  const resolvedButtonText = typeof buttonText === "string" ? t(buttonText) : buttonText;
  const display = () =>
    new Promise((resolve) => {
      const overlay = document.createElement("div");
      overlay.className = "toast-confirm-overlay";

      overlay.innerHTML =
        `<div class="toast-confirm-box" role="alertdialog" aria-modal="true">` +
          `<p class="toast-confirm-message">${escapeToastHtml(text)}</p>` +
          `<div class="toast-confirm-actions">` +
            `<button class="toast-btn toast-btn-confirm toast-btn-${style}">${escapeToastHtml(resolvedButtonText)}</button>` +
          `</div>` +
        `</div>`;

      function close() {
        overlay.classList.add("toast-confirm-hiding");
        overlay.addEventListener("transitionend", () => overlay.remove(), { once: true });
        setTimeout(() => overlay.remove(), 350);
        resolve(true);
      }

      overlay.querySelector(".toast-btn-confirm").addEventListener("click", close);
      overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });

      document.body.appendChild(overlay);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => overlay.classList.add("toast-confirm-visible"));
      });

      setTimeout(() => overlay.querySelector(".toast-btn-confirm")?.focus(), 50);
    });

  noticeQueue = noticeQueue.then(display, display);
  return noticeQueue;
}

function escapeToastHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Exponer globalmente para uso desde app.js (módulos separados)
window.showToast = showToast;
window.showConfirm = showConfirm;
window.showNotice = showNotice;
