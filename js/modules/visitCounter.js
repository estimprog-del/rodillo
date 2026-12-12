/* visitCounter.js - Contador anónimo de visitas (Abacus, abacus.jasoncameron.dev).
 *
 * Reglas de conteo:
 *  - Sin perfil activo: cada carga de página suma una visita.
 *  - Con perfil activo: solo suma una visita por sesión de login; el resto de
 *    cargas solo leen el valor (sessionStorage se limpia al cerrar sesión).
 */

const ABACUS_BASE = "https://abacus.jasoncameron.dev";
const NAMESPACE = "estimprog-del.github.io"; // se conserva el namespace antiguo para no perder el histórico
const COUNTER_KEY = "visits";
const SESSION_FLAG = "rodilloint_visit_counted";
const CONTAINER_ELEMENT_ID = "visit-counter";
const VALUE_ELEMENT_ID = "visit-counter-value";

/**
 * Decide si esta carga debe incrementar el contador ("hit") o solo leerlo ("get").
 * Función pura para poder probarla sin navegador.
 */
export function decideCounterAction({ hasUser = false, countedInSession = false } = {}) {
  if (!hasUser) return "hit";
  return countedInSession ? "get" : "hit";
}

function readSessionFlag() {
  try {
    return sessionStorage.getItem(SESSION_FLAG) === "1";
  } catch {
    return false;
  }
}

function writeSessionFlag() {
  try {
    sessionStorage.setItem(SESSION_FLAG, "1");
  } catch {
    /* sessionStorage no disponible: se pierde la deduplicación, no es crítico */
  }
}

/** Borra la marca de sesión; se llama al cerrar sesión para que el próximo login cuente. */
export function clearVisitSessionFlag() {
  try {
    sessionStorage.removeItem(SESSION_FLAG);
  } catch {
    /* noop */
  }
}

async function requestCounter(action) {
  const response = await fetch(
    `${ABACUS_BASE}/${action}/${NAMESPACE}/${COUNTER_KEY}`,
    { cache: "no-store" },
  );
  if (!response.ok) {
    throw new Error(`Abacus respondió ${response.status}`);
  }
  const data = await response.json();
  const value = Number(data?.value);
  if (!Number.isFinite(value)) {
    throw new Error("Respuesta de Abacus inválida");
  }
  return value;
}

function renderVisitCount(value) {
  const container = document.getElementById(CONTAINER_ELEMENT_ID);
  const valueElement = document.getElementById(VALUE_ELEMENT_ID);
  if (!container || !valueElement) return;
  valueElement.textContent = Number(value).toLocaleString();
  container.hidden = false;
}

/**
 * Actualiza el contador de visitas. Debe llamarse una vez por carga de página,
 * cuando state.currentUser ya está resuelto.
 */
export async function initVisitCounter({ hasUser = false } = {}) {
  const countedInSession = readSessionFlag();
  const action = decideCounterAction({ hasUser, countedInSession });
  try {
    const value = await requestCounter(action);
    if (action === "hit" && hasUser) writeSessionFlag();
    renderVisitCount(value);
  } catch (error) {
    console.warn("[visitCounter] No se pudo actualizar el contador de visitas:", error);
  }
}
