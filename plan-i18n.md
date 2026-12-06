# Plan de Implementación: Soporte Multiidioma (i18n)

## 1. Objetivos del Módulo

- Ofrecer la aplicación en varios idiomas (español como idioma por defecto y, como primer idioma adicional, inglés).
- Permitir al usuario cambiar el idioma desde la interfaz (Ajustes) y persistir su preferencia.
- Mantener la experiencia completa en el idioma seleccionado (UI, toasts, modales, ayuda, resúmenes).

## 2. Estado Actual (Contexto para el Plan)

### 2.1 Lo que NO existe hoy
- No hay ningún sistema de internacionalización (i18n) ni librería instalada (`package.json` solo tiene deps de runtime: ably, apexcharts, dompurify, fit-file, hls.js, leaflet, maplibre-gl, qrcode).
- Toda la UI de usuario está **hardcoded en español**:
  - `index.html` (217 KB): `<html lang="es">`, textos de pantallas, placeholders, aria-labels estáticos.
  - `js/app.js` (136 KB) y el resto de módulos JS: `showToast("Error: El archivo no es válido...")`, `innerHTML`, `textContent`, etc.
- No existe diccionario de strings ni capa de traducción.

### 2.2 Señales previas en el código (¡muy relevantes!)
- `js/modules/settingsAudio.js`:
  - Línea 10: `const LANG_PREF_KEY = "rodilloint_language"; // lenguaje futuro de la app`
  - Línea 5: comentario `Soporte para futuro multilenguaje: cada option tiene dataset.lang.`
  - Línea 55: `filterVoiceDropdownByLang(lang)` ya existe para filtrar voces TTS por idioma.
- El equipo ya tenía la intención de un prefijo `rodilloint_*` en `localStorage`.

### 2.3 Contexto adicional
- El proyecto es **vanilla JS + Vite + módulos ES** (sin framework de UI). Esto hace que un i18n ligero propio encaje muy bien.
- PWA con Service Worker (`public/sw.js`) → hay que tener en cuenta cacheo de los archivos de locale.
- `npm test` usa `node --test` (solo hay un test actual: `tests/virtualGears.test.mjs`).

## 3. Alcance Recomendado (v1)

- Idiomas soportados: **es** (por defecto / fallback) y **en**.
- Selector de idioma en Ajustes (sección General o donde corresponda).
- Detección automática: `navigator.language` → mapear `es-*`/`es` → `es`; `en-*` → `en`; si el navegador no da soporte válido, fallback a `es`.
- Persistencia de la preferencia en `localStorage` bajo la clave `rodilloint_language` (coincide con lo ya previsto).
- Actualización del atributo `<html lang="...">` para accesibilidad y SEO.
- Migración progresiva (no "todo o nada"):
  1. Strings críticos (toasts, navegación, HUD, modales básicos).
  2. Pantallas completas (dashboard, historial, stats, ayuda).
  3. Flujos avanzados (editor, workout HUD, reportes).

## 4. Opciones de Arquitectura (Evaluadas)

### Opción A — i18n propio ligero con JSON locales (RECOMENDADA para v1)
- Módulo nuevo `js/modules/i18n.js` (o `js/i18n/`).
- Diccionarios: `public/locales/es.json` y `public/locales/en.json` (o `js/i18n/locales/*.json` con imports de Vite).
- API mínima: `t("workout.loadedToast", { name: "x" })`, `setLanguage("en")`, fallback automático a `es`.
- Pros: sin dependencias nuevas, encaja con el estilo actual, fácil de auditar, cumple con `npm test` (lógica pura testable).
- Contras: hay que escribir migraciones de strings a mano.

### Opción B — i18next (+ backend para cargar JSON)
- Pros: features avanzadas (plurales, namespaces, carga por demanda, react-i18next si algún día hay React).
- Contras: nueva dependencia, sobre-dimensionado para una app vanilla sin framework actual; cambia patrones de código masivamente.

### Opción C — data-i18n attributes + traductor automático
- Pros: plantilla declarativa.
- Contras: requiere reescritura masiva de plantillas HTML/JS ya dinámicas; alto riesgo de regresiones en una app tan grande (136 KB de JS + HTML dinámico).

**Recomendación inicial:** Opción A. Se puede migrar a i18next después si el catálogo crece mucho.

## 5. Diseño Propuesto (v1)

### 5.1 Archivos nuevos
```
js/modules/i18n.js            → núcleo: estado, storage, detección, fallback, t(), setLanguage()
public/locales/es.json        → diccionario español (fuente de verdad)
public/locales/en.json        → diccionario inglés (primer idioma extra)
```

### 5.2 Formato de claves
- Prefijo por dominio + clave legible: `toast.workoutLoaded`, `nav.dashboard`, `hud.calories`, `modal.powerZones.title`.
- Interpolación simple `{{param}}` (ej. `toast.workoutLoaded`: `Entrenamiento cargado: {{name}}`).

### 5.3 API propuesta
```js
t(key, params)                  // → string traducido, con fallback a es y luego a la clave
setLanguage(lang)                // persiste en localStorage "rodilloint_language", dispara evento "languagechange"
getLanguage()
getSupportedLanguages()         // ['es', 'en']
```

### 5.4 Flujo
1. Al arrancar: leer `localStorage.rodilloint_language` → si existe y es soportado, usarlo; si no, detectar de `navigator.language`.
2. Aplicar idioma: `t()` resuelve strings, `<html lang>` se actualiza, notificación al usuario.
3. Cambiar idioma en Ajustes → `setLanguage()` → re-render de pantallas activas.

### 5.5 Integración TTS (Pinganillo / voz)
- Ya existe `filterVoiceDropdownByLang()` y `LANG_PREF_KEY`.
- Con el idioma de la app, el selector de voz podría filtrarse por `es-ES` / `en-US`, y `raceDirector.setVoice()` debe recibir voz acorde al idioma.

## 6. Plan de Fases

### Fase 0 — Fundaciones (1-2 días) — ✅ COMPLETADA
- [x] Crear módulo `js/core/i18n.js` con estado + storage + fallback.
- [x] Crear diccionarios `js/core/locales/es.js` y `js/core/locales/en.js` (claves iniciales).
- [x] Tests unitarios con `node --test` (8 tests nuevos, todos en verde; 15/15 pass).

### Fase 1 — Selector de idioma + infraestructura (2-3 días) — ✅ COMPLETADA
- [x] UI del selector (`#setting-language`) en el modal de Ajustes (`index.html`).
- [x] Módulo `js/modules/settingsLanguage.js` + wiring en `app.js` (`initI18n` + `initLanguageSettings`).
- [x] `<html lang>` se sincroniza vía listener del motor.

### Fase 2 — Migración de strings críticos (1-2 semanas, por fases) — ✅ CIERRE DEL ALCANCE CRÍTICO
- [x] Puente i18n en capa de toasts (`showToast`/`showConfirm`/`showNotice` → `t`).
- [x] Migrar toasts críticos de `app.js` a claves (`toast.*`, `workout.*`, `backup.*`) + toasts de mapa 3D/exportación.
- [x] Migrar toasts fullscreen en `workoutHud.js` y mapa 3D en `mapEngine.js`.
- [x] Migrar toasts restantes de flujos core (workoutLibrary, zwiftClickConfig, history).
- [x] Migrar anuncios TTS del motor (workoutEngine, zwiftClick, raceDirector).
- [ ] Toasts (`showToast`) + `showConfirm` restantes (googleSync parcial, userView, workoutEditor, zwiftClick, events, etc.).
- [ ] Navegación, títulos de pantalla, botones principales.
- [ ] HUD de entrenamiento y pantalla de resumen (parcial: modo manual ✅, anuncios ✅).

### Fase 3 — Migración de pantallas y modales restantes (2-4 semanas) — 🟡 EN PROGRESO
- [x] Strings HUD de modo manual (`hud.powerTarget`, `hud.changeToPending`, `hud.pending`, `hud.changeToErg`).
- [ ] Historial, stats, calendario, rutas, workouts, ayuda, backup/privacy.

### Fase 4 — TTS y ajustes de voz por idioma (1 semana) — ✅ CERRADA (flujos tocados)
- [x] Voz del Pinganillo según idioma de la app (`setVoiceForLanguage`, `getVoice` i18n-aware).
- [x] Cambio de idioma → sincroniza voz del Pinganillo + filtra dropdown de voces.
- [x] Anuncios TTS migrados (`voice.pinganilloConnected`, `voice.blockNew`, `voice.blockRecovery`, `voice.rampAhead`, `voice.crested`, `voice.clickNoPulse`).

### Fase 5 — QA y release — 🟡 EN PROGRESO
- [x] Probar flujo mínimo con `npm run dev` (servicio OK, `<html lang="es">` correcto) — flujo completo manual (selector → toasts → voz TTS) pendiente de prueba en dispositivo real.
- [x] Verificar Service Worker / cache de assets (versión `rodilloint-v8` bumpida por cambios de assets).
- [x] Build final y verificación de `dist/`.
- [x] Documentar en README cómo añadir un nuevo idioma.

### Fase 6 — Añadir más idiomas — 🟡 EN PROGRESO (francés añadido ✅ · portugués ✅)
- [x] Preparar plantilla de diccionario para el siguiente idioma (francés `fr`).
- [x] Extender motor, tests, selector y voz TTS para francés (`fr-FR`).
- [x] Añadir portugués `pt` como segundo idioma adicional (diccionario, labels, tests, voz `pt-PT`).

## 7. Riesgos y Consideraciones

- **Interpolación y plurales:** v1 con interpolación simple `{{param}}`; pluralización nativa (EN/ES) queda para Fases posteriores.
- **Strings en `innerHTML` dinámico:** historial, editor de workouts, etc. Hay que centralizar y escapar antes de migrar.
- **Service Worker:** los JSON de locale se sirven estáticos; comprobar estrategia de cache.
- **Falta de traductores nativos:** EN debe revisarse con cuidado (especialmente terminología de deportes: FTP, cadencia, ERG).
- **No invasividad:** ideal mantener `t()` retrocompatibitable (devolver la clave o el string original si falta traducción).

## 8. Estimación General

| Fase | Esfuerzo aprox. |
|---|---|
| 0 — Fundaciones | 1-2 días |
| 1 — Selector + detección | 2-3 días |
| 2 — Crítico (toasts/HUD) | 1-2 semanas |
| 3 — Pantallas completas | 2-4 semanas |
| 4 — TTS por idioma | 1 semana |
| 5 — QA/release | 3-5 días |

**Total estimado para v1 (es + en, migración completa): ~2-3 meses de trabajo parcial, con entregables incrementales.**

---

**Siguiente paso sugerido:** arrancar por la **Fase 0** para dejar el núcleo i18n listo y testeable, y decidir juntos los idiomas iniciales (¿solo `es` + `en` o con más?).
