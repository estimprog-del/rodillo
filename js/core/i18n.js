/**
 * i18n.js - Motor de internacionalización para RodilloInt (Multiidioma)
 *   - Idiomas soportados: "es" (default), "en", "fr" y "pt".
 *   - Persistencia de la preferencia en localStorage (clave: "rodilloint_language").
 *   - Flujo de inicialización: almacenado -> detectado (navigator.language) -> default.
 *   - Fallback: clave actual -> diccionario default ("es") -> la propia clave.
 *   - Interpolación simple de variables: {{nombre}} -> valor.
 *
 * Fases: 0 (núcleo + diccionarios) -> 1 (selector de idioma y wiring) -> 2+ (migración de strings).
 */

import es from "./locales/es.js";
import en from "./locales/en.js";
import fr from "./locales/fr.js";
import pt from "./locales/pt.js";

export const SUPPORTED_LANGUAGES = ["es", "en", "fr", "pt"];
export const DEFAULT_LANGUAGE = "es";
const STORAGE_KEY = "rodilloint_language";

const RESOURCES = { es, en, fr, pt };

let currentLanguage = DEFAULT_LANGUAGE;
const listeners = new Set();

function normalizeLanguage(lang) {
  if (typeof lang !== "string") return null;
  const base = lang.trim().toLowerCase().split(/[-_]/)[0];
  return SUPPORTED_LANGUAGES.includes(base) ? base : null;
}

export function getSupportedLanguages() {
  return [...SUPPORTED_LANGUAGES];
}

export function isSupportedLanguage(lang) {
  return normalizeLanguage(lang) !== null;
}

export function getStoredLanguage() {
  try {
    const raw = globalThis.localStorage?.getItem?.(STORAGE_KEY);
    return normalizeLanguage(raw);
  } catch {
    return null;
  }
}

export function detectLanguage() {
  const nav =
    typeof navigator !== "undefined" ? String(globalThis.navigator?.language || "") : "";
  const detected = normalizeLanguage(nav);
  if (detected) return detected;
  return DEFAULT_LANGUAGE;
}

export function getLanguage() {
  return currentLanguage;
}

export function setLanguage(lang, options = {}) {
  const next =
    normalizeLanguage(lang) || getStoredLanguage() || detectLanguage() || DEFAULT_LANGUAGE;
  currentLanguage = next;
  if (options.persist !== false) {
    try {
      globalThis.localStorage?.setItem?.(STORAGE_KEY, next);
    } catch {
      /* noop: storage no disponible */
    }
  }
  listeners.forEach((cb) => {
    try {
      cb(currentLanguage);
    } catch (err) {
      console.error("[i18n] listener error:", err);
    }
  });
  return currentLanguage;
}

export function initI18n() {
  const stored = getStoredLanguage();
  currentLanguage = stored || detectLanguage() || DEFAULT_LANGUAGE;
  listeners.forEach((cb) => {
    try {
      cb(currentLanguage);
    } catch (err) {
      console.error("[i18n] listener error:", err);
    }
  });
  return currentLanguage;
}

export function subscribeLanguageChange(callback) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function resolveValue(dict, key) {
  if (!key) return undefined;
  let node = dict;
  for (const part of String(key).split(".")) {
    if (node === null || node === undefined || typeof node !== "object") return undefined;
    node = node[part];
  }
  return node;
}

export function t(key, params = {}) {
  const dict = RESOURCES[currentLanguage] || RESOURCES[DEFAULT_LANGUAGE];
  let value = resolveValue(dict, key);
  if (value === undefined) value = resolveValue(RESOURCES[DEFAULT_LANGUAGE], key);
  if (value === undefined) return key;
  let result = String(value);
  for (const [param, val] of Object.entries(params || {})) {
    result = result.split(`{{${param}}}`).join(String(val ?? ""));
  }
  return result;
}
