/**
 * theme-boot.js - Aplica el tema guardado antes del primer pintado.
 *
 * Script clásico (no módulo) incluido en <head>: se ejecuta de forma síncrona
 * para evitar el parpadeo (FOUC) al cargar la app con un tema distinto al
 * oscuro por defecto. La lógica completa vive en js/modules/theme.js.
 */
(function () {
  var STORAGE_KEY = "rodilloint_theme";
  var mode = "dark";

  try {
    var stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "auto") {
      mode = stored;
    }
  } catch (err) {
    /* storage no disponible: se mantiene el tema oscuro */
  }

  var prefersLight = false;
  try {
    prefersLight = !!(
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: light)").matches
    );
  } catch (err) {
    /* matchMedia no disponible */
  }

  var resolved = mode === "auto" ? (prefersLight ? "light" : "dark") : mode;
  var root = document.documentElement;
  root.setAttribute("data-theme", resolved);
  root.setAttribute("data-theme-mode", mode);

  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", resolved === "light" ? "#f4f6fb" : "#1a1f35");
  }
})();
