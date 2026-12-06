import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_LANGUAGE,
  SUPPORTED_LANGUAGES,
  detectLanguage,
  getLanguage,
  initI18n,
  isSupportedLanguage,
  setLanguage,
  subscribeLanguageChange,
  t,
} from "../js/core/i18n.js";

test("los idiomas soportados iniciales son español, inglés, francés y portugués, con español como default", () => {
  assert.deepEqual([...SUPPORTED_LANGUAGES].sort(), ["en", "es", "fr", "pt"]);
  assert.equal(DEFAULT_LANGUAGE, "es");
});

test("detectLanguage cae al español cuando no hay idioma detectado", () => {
  assert.equal(detectLanguage(), "es");
});

test("t devuelve la traducción del idioma actual con interpolación", () => {
  setLanguage("en");
  assert.equal(t("toast.workoutLoaded", { name: "Templo del Ciclismo" }), "Workout loaded: Templo del Ciclismo");
  assert.equal(t("toast.ftpUpdated", { ftp: "100" }), "FTP updated to 100 W");
});

test("t devuelve la traducción en español para el idioma español", () => {
  setLanguage("es");
  assert.equal(t("toast.workoutLoaded", { name: "Templo del Ciclismo" }), "Entrenamiento cargado: Templo del Ciclismo");
  assert.equal(t("toast.ftpUpdated", { ftp: "100" }), "FTP actualizado a 100 W");
});

test("t devuelve la clave solicitada cuando no existe en ningún diccionario", () => {
  setLanguage("en");
  assert.equal(t("idioma.inexistente"), "idioma.inexistente");
});

test("initI18n restaura el idioma actual y devuelve el default en entornos sin storage", () => {
  assert.equal(initI18n(), "es");
  assert.equal(getLanguage(), "es");
});

test("setLanguage persiste la preferencia y notifica a los suscriptores", () => {
  const seen = [];
  const unsubscribe = subscribeLanguageChange((lang) => seen.push(lang));
  setLanguage("en");
  setLanguage("es");
  unsubscribe();

  assert.equal(getLanguage(), "es");
  assert.deepEqual(seen, ["en", "es"]);
});

test("isSupportedLanguage valida idiomas base soportados", () => {
  assert.equal(isSupportedLanguage("es-ES"), true);
  assert.equal(isSupportedLanguage("en"), true);
  assert.equal(isSupportedLanguage("fr"), true);
  assert.equal(isSupportedLanguage("pt"), true);
  assert.equal(isSupportedLanguage("de"), false);
});

test("t devuelve las claves de pantalla (HUD) en el idioma actual", () => {
  setLanguage("en");
  assert.equal(t("hud.powerTarget"), "Power Target");
  assert.equal(t("hud.changeToPending"), "Switch to Pending Mode (%)");
  assert.equal(t("hud.pending"), "Pending");
  assert.equal(t("hud.changeToErg"), "Switch to ERG Mode (W)");
});

test("t devuelve las claves en francés para el nuevo idioma soportado", () => {
  setLanguage("fr");
  assert.equal(t("hud.powerTarget"), "Puissance cible");
  assert.equal(t("hud.pending"), "Repos");
  assert.equal(t("toast.workoutLoaded", { name: "Templo del Ciclismo" }), "Entraînement chargé : Templo del Ciclismo");
});

test("t devuelve las claves en portugués para el nuevo idioma soportado", () => {
  setLanguage("pt");
  assert.equal(t("hud.powerTarget"), "Potência Alvo");
  assert.equal(t("hud.pending"), "Pendente");
  assert.equal(t("toast.workoutLoaded", { name: "Templo del Ciclismo" }), "Treino carregado: Templo del Ciclismo");
});

test("las claves de los títulos de modo existen en los 4 idiomas", () => {
  setLanguage("es");
  assert.equal(t("modeTitleRoute"), "NUEVA SESIÓN");
  setLanguage("en");
  assert.equal(t("modeTitleRoute"), "NEW SESSION");
  setLanguage("fr");
  assert.equal(t("modeTitleRoute"), "NOUVELLE SÉANCE");
  setLanguage("pt");
  assert.equal(t("modeTitleRoute"), "NOVA SESSÃO");
  setLanguage("es");
});
