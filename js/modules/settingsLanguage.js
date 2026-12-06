/**
 * settingsLanguage.js - Ajustes de idioma (Fase 1 del plan de multiidioma)
 *   - Renderiza el selector de idiomas desde el motor i18n (getSupportedLanguages).
 *   - Al cambiar el selector, persiste y aplica el nuevo idioma.
 *   - Sincroniza el atributo <html lang> cuando cambia el idioma.
 */

import {
  getSupportedLanguages,
  getLanguage,
  initI18n,
  setLanguage,
  subscribeLanguageChange,
} from "../core/i18n.js";
import * as raceDirector from "./raceDirector.js";
import * as settingsAudio from "./settingsAudio.js";

const LANGUAGE_LABELS = { es: "Español", en: "English", fr: "Français", pt: "Português" };

const USER_LANGUAGE_SELECT_ID = "user-language-select";

export function initUserLanguageSelector() {
  const select = document.getElementById(USER_LANGUAGE_SELECT_ID);
  if (!select) return () => {};
  const sync = () => {
    const languages = getSupportedLanguages();
    select.innerHTML = "";
    for (const lang of languages) {
      const o = document.createElement("option");
      o.value = lang;
      o.textContent = LANGUAGE_LABELS[lang] ?? lang;
      select.appendChild(o);
    }
    select.value = getLanguage();
  };
  const unsubscribe = subscribeLanguageChange(sync);
  select.addEventListener("change", (e) => setLanguage(e.target.value));
  sync();
  return unsubscribe;
}

export function initLanguageSettings() {
  const select = document.getElementById("setting-language");
  if (!select) return;

  const syncSelect = () => {
    const languages = getSupportedLanguages();
    select.innerHTML = "";
    for (const lang of languages) {
      const option = document.createElement("option");
      option.value = lang;
      option.textContent = LANGUAGE_LABELS[lang] ?? lang;
      select.appendChild(option);
    }
    select.value = getLanguage();
  };

  const unsubscribe = subscribeLanguageChange(() => {
    const lang = getLanguage();
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.lang = lang;
    }
    syncSelect();
    // Sincronizar la voz del Pinganillo con el idioma de la app
    if (lang) {
      raceDirector.setVoiceForLanguage(lang);
      settingsAudio.filterVoiceDropdownByLang(lang);
    }
  });

  initI18n();
  syncSelect();
  if (getLanguage()) {
    raceDirector.setVoiceForLanguage(getLanguage());
    settingsAudio.filterVoiceDropdownByLang(getLanguage());
  }
  select.addEventListener("change", (e) => setLanguage(e.target.value));

  return unsubscribe;
}
