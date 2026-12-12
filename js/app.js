import L from "leaflet";
import mapLibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "leaflet/dist/leaflet.css";

import {
  showModal,
  hideModal,
  setElDisplay,
  setElText,
  safeSetText,
  isMobilePortrait,
} from "./modules/ui.js";
import {
  state,
  saveStateToLocalStorage,
  loadStateFromLocalStorage,
  loadWorkoutLayoutForUser,
  rememberVirtualGearSetup,
} from "./modules/state.js";
import { initNavigation } from "./ui/navigation.js";
import { loadDashboardHeader } from "./ui/dashboard.js";
import { updateClock, updatePauseButton } from "./ui/uiHelpers.js";
import { applyWorkoutPanels, applyWorkoutLayout } from "./ui/workoutHud.js";
import {
  positionMapNavigationControls,
  initLeafletMap,
  drawRouteOnMap,
} from "./ui/mapEngine.js";
import { bindEvents } from "./modules/events.js";
import { initPrivacyConsent } from "./modules/privacyConsent.js";
import { initVisitCounter } from "./modules/visitCounter.js";
import { initAudioSettings } from "./modules/settingsAudio.js";
import { initLanguageSettings, initUserLanguageSelector } from "./modules/settingsLanguage.js";
import { initI18n, t, subscribeLanguageChange } from "./core/i18n.js";
import { initHelpView, refreshHelpStatus } from "./modules/helpView.js";
import { initGoogleSync, autoPushIfConnected } from "./modules/googleSync.js";
import { showToast, showConfirm } from "./modules/toast.js";
import { audioPlayer } from "./modules/audioPlayer.js";
import {
  RemoteRoomClient,
  buildQrUrl,
  buildRemoteUrl,
  createRemoteRoom,
  createRoomId,
  getRemoteRoomId,
  isRemoteRoute,
  isRemoteAuthConfigured,
} from "./modules/remoteRoom.js";
import {
  clampVirtualGear,
  DEFAULT_VIRTUAL_GEAR,
  formatVirtualGear,
  formatVirtualGearLines,
  getVirtualGearRatio,
  calculateVirtualSpeedFactor,
  calculateVirtualResistanceSlope,
} from "./modules/virtualGears.js";
import { exportAllData, getBackupStatus } from "./db.js";
import { initZwiftClick } from "./modules/zwiftClick.js";
import { initZwiftClickConfig } from "./ui/zwiftClickConfig.js";
import { sanitizeName } from "./utils/sanitize.js";
import { extractMainAssetUrl } from "./utils/appVersion.js";
import {
  calculateNormalizedPowerFromValues,
  calculateIntensityFactor,
  calculateTSS,
  calculateKilojoulesStep,
  calculateDescentTerminalSpeed,
  calculatePhysicsSpeedKph,
} from "./core/physics.js";
import {
  loadProfilesGrid,
  selectUser,
  handleLogout,
  handleAddUserSubmit,
  handleEditUserSubmit,
  handleImportUserSubmit,
  handleDeleteProfile,
  handleExportProfile,
} from "./core/userProfile.js";
import {
  loadHistoryList,
  openHistoricalSessionSummary,
  checkPendingSessions,
  downloadSpecificHistoryCsv,
  downloadSpecificHistoryFit,
  loadProgressStats,
  repeatRouteFromHistory,
  deleteHistorySession,
  changeTrainingCalendarMonth,
  selectTrainingCalendarDate,
  goToTrainingCalendarToday,
} from "./core/history.js";
import {
  renderRouteLibrary,
  setRouteLibraryFilter,
  saveUserRoute,
  populateSessionSavedRoutes,
  loadSavedRouteInSessionModal,
} from "./core/routeLibrary.js";
import { renderWorkoutLibrary } from "./core/workoutLibrary.js";
import { createWorkoutEditorController } from "./core/workoutEditor.js";
import { initializeRemoteController } from "./modules/remoteController.js";
import { createSensorConnectionsController } from "./modules/sensorConnections.js";
import { createMapCameraController } from "./modules/mapCamera.js";
import {
  calculateTotalRouteAscent,
  createRouteOverviewController,
} from "./modules/routeOverview.js";
import { createRouteSimulationController } from "./modules/routeSimulation.js";
import { createSessionTimerController } from "./modules/sessionTimer.js";
import {
  flushTelemetryBuffer,
  recoverTelemetryBackup,
  saveTelemetryPoint,
} from "./modules/telemetryStorage.js";
import {
  getWorkoutPowerAdherence,
  renderSummaryMetrics,
  renderSummaryRoute,
  setSessionSaveStatus,
} from "./core/sessionSummary.js";
import {
  initWorkoutEngine,
  resetWorkoutEngine,
  tickWorkout,
  adjustWorkoutBias,
  resetWorkoutBias,
  getWorkoutBias,
  renderActiveWorkoutHudSvg,
  calculateRampTestFtpEstimate,
} from "./core/workoutEngine.js";
import { initUserView } from "./ui/userView.js";

window.adjustWorkoutBias = adjustWorkoutBias;
window.resetWorkoutBias = resetWorkoutBias;
globalThis.L = L;
// MapLibre se inicializa de forma diferida (ver ensureMapLibre).

// MapLibre GL se carga de forma diferida (lazy) solo cuando el usuario
// cambia al motor de mapa 3D, para no bloquear la carga inicial.
async function ensureMapLibre() {
  if (globalThis.maplibregl) return globalThis.maplibregl;
  const mod = await import("maplibre-gl");
  const lib = mod?.default || mod;
  globalThis.maplibregl = lib;
  try {
    await import("maplibre-gl/dist/maplibre-gl.css");
  } catch (e) {
    console.warn("[MapLibre] No se pudo cargar el CSS de forma diferida:", e);
  }
  if (typeof lib?.setWorkerUrl === "function") {
    lib.setWorkerUrl(mapLibreWorkerUrl);
  }
  return lib;
}

let swRegistrationRef = null;
let swUpdatePending = false;
let swReloadNeeded = false;
let swHadController = Boolean(navigator.serviceWorker?.controller);
let swReloadInProgress = false;
let pendingUpdateTarget = null;
let updateCheckInProgress = false;

// Evita bucles de recarga si el despliegue queda a medias (index nuevo, asset 404).
const UPDATE_RELOAD_KEY = "rodilloint_update_reloaded_for";

function isSafeToUpdateApp() {
  try {
    if (state?.isSessionActive) return false;
    // No recargar mientras hay un proceso Google/backup en curso.
    const overlay = document.getElementById("global-loading-overlay");
    if (overlay?.classList.contains("visible")) return false;
    const screen = state?.currentScreen;
    // Solo actualizar en pantalla inicial/principal (dashboard) o selección de usuario
    return screen === "dashboard" || screen === "user-select" || !screen;
  } catch (e) {
    return false;
  }
}

function getCurrentMainAssetUrl() {
  const script = document.querySelector('script[type="module"][src*="/assets/"]');
  return script ? script.src : null;
}

function reloadForUpdate(target = null) {
  if (swReloadInProgress) return;
  swReloadInProgress = true;
  try {
    if (target) sessionStorage.setItem(UPDATE_RELOAD_KEY, target);
  } catch (e) {}
  window.location.reload();
}

function applySwUpdate() {
  if (!swRegistrationRef || !swRegistrationRef.waiting) return false;
  swRegistrationRef.waiting.postMessage({ type: "SKIP_WAITING" });
  return true;
}

function handleSwUpdateAvailable() {
  swUpdatePending = true;
  checkPendingSwUpdate();
}

function checkPendingSwUpdate() {
  if (!isSafeToUpdateApp()) return;
  // El SW nuevo ya controla la página: recargar para ejecutar el código nuevo.
  if (swReloadNeeded) {
    swReloadNeeded = false;
    swUpdatePending = false;
    reloadForUpdate(pendingUpdateTarget);
    return;
  }
  if (!swUpdatePending) return;
  // Esperar a que el SW termine de instalarse antes de recargar.
  if (swRegistrationRef?.installing) return;
  // Si hay un SW esperando, se activa y la recarga llega con controllerchange.
  if (applySwUpdate()) return;
  swUpdatePending = false;
}
window.checkPendingSwUpdate = checkPendingSwUpdate;

// Detecta también despliegues que solo cambian el bundle JS (sin tocar sw.js),
// comparando el asset que sirve index.html con el que está ejecutando la app.
async function checkForAppUpdate() {
  if (updateCheckInProgress || !navigator.onLine) return;
  updateCheckInProgress = true;
  try {
    if (swRegistrationRef) {
      try {
        await swRegistrationRef.update();
      } catch (e) {}
      if (swRegistrationRef.waiting) handleSwUpdateAvailable();
    }

    const currentAsset = getCurrentMainAssetUrl();
    if (!currentAsset) return; // desarrollo local u otro entrypoint
    const indexUrl = new URL(
      `${import.meta.env.BASE_URL}index.html?ts=${Date.now()}`,
      window.location.origin,
    );
    const response = await fetch(indexUrl, { cache: "no-store" });
    if (!response.ok) return;
    const html = await response.text();
    const latestAsset = extractMainAssetUrl(html, indexUrl);
    if (!latestAsset || latestAsset === currentAsset) return;

    let alreadyTried = null;
    try {
      alreadyTried = sessionStorage.getItem(UPDATE_RELOAD_KEY);
    } catch (e) {}
    if (alreadyTried === latestAsset) return;

    pendingUpdateTarget = latestAsset;
    handleSwUpdateAvailable();
  } catch (error) {
    console.warn("[PWA] No se pudo comprobar si hay actualización:", error);
  } finally {
    updateCheckInProgress = false;
  }
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const serviceWorkerUrl = new URL(
      `${import.meta.env.BASE_URL}sw.js`,
      window.location.origin,
    );
    navigator.serviceWorker.register(serviceWorkerUrl)
      .then((registration) => {
        console.log("[PWA] SW registrado:", registration.scope);
        swRegistrationRef = registration;
        if (registration.waiting) handleSwUpdateAvailable();
        registration.addEventListener("updatefound", () => {
          const newWorker = registration.installing;
          if (!newWorker) return;
          newWorker.addEventListener("statechange", () => {
            if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
              handleSwUpdateAvailable();
            }
          });
        });
        void checkForAppUpdate();
      })
      .catch((error) => console.warn("[PWA] SW error:", error));
  }, { once: true });

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // La primera vez el SW toma el control sin que haya una versión anterior.
    if (!swHadController) {
      swHadController = true;
      return;
    }
    // Hay una versión nueva controlando la página: recargar cuando sea seguro.
    swReloadNeeded = true;
    checkPendingSwUpdate();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      checkPendingSwUpdate();
      void checkForAppUpdate();
    }
  });
  window.addEventListener("online", () => void checkForAppUpdate());

  // Las PWA pueden quedar abiertas días: comprobar periódicamente.
  setInterval(() => {
    if (document.visibilityState === "visible") void checkForAppUpdate();
  }, 10 * 60 * 1000);
}


const MAX_SLOPE_CHANGE_PER_SEC = 1.0;
const WHEEL_INACTIVITY_TIMEOUT_MS = 10000;
const MAPTILER_API_KEY = import.meta.env.VITE_MAPTILER_API_KEY || "";
const MAP_VIEW_MODES = ["2D", "3D_AEREO", "3D_FPV"];
let activeRemoteRoomClient = null;
let remoteRoomInitialization = 0;
let lastFpvDebugState = "";
let mapReadyInstance = null;
let workoutHudResizeObserver = null;
let mapControlsResizeObserver = null;
let observedMapControls = null;
let observedMapHudGroup = null;
let countdownTimer = null;
let countdownFinishTimer = null;
let movementWaitTimer = null;
let sessionSafetyAcknowledged = false;
let lastPowerReceivedAt = 0;
let lastCadenceReceivedAt = 0;
let workoutPowerSamples = [];
let kilojuliosAcumulados = 0;

function logFpvDebug(message, details = {}) {
  const stateKey = `${message}:${JSON.stringify(details)}`;
  if (stateKey === lastFpvDebugState) return;
  lastFpvDebugState = stateKey;
  console.debug(`[FPV] ${message}`, details);
}


function getMapSdk() {
  return (
    [globalThis.maptilersdk, globalThis.maplibregl].find(
      (sdk) => sdk?.Map && sdk?.MercatorCoordinate,
    ) || null
  );
}

function isMapReady(map) {
  return Boolean(
    map &&
      (map === mapReadyInstance ||
        typeof map.isStyleLoaded !== "function" ||
        map.isStyleLoaded()),
  );
}

const mapCamera = createMapCameraController({
  state,
  getMapSdk,
  isMapReady,
});
const routeOverview = createRouteOverviewController(state);
const routeSimulation = createRouteSimulationController(state);
const sessionTimer = createSessionTimerController(state);

window.applyWorkoutLayout = applyWorkoutLayout;

function updateFullscreenButton() {
  const button = document.getElementById("btn-toggle-fullscreen");
  if (!button) return;
  button.textContent = document.fullscreenElement
    ? t("fullscreenExit")
    : t("fullscreenEnter");
}

function saveFullscreenPreference(value) {
  state.fullscreenPreference = value;
  saveStateToLocalStorage();
}

async function toggleFullscreen() {
  if (!document.fullscreenEnabled) {
    showToast(t("toast.fullscreenUnsupported"), "warning");
    return;
  }

  if (document.fullscreenElement) {
    await document.exitFullscreen();
    saveFullscreenPreference(false);
  } else {
    await document.documentElement.requestFullscreen();
    saveFullscreenPreference(true);
  }
  updateFullscreenButton();
}

window.toggleFullscreen = toggleFullscreen;
document.addEventListener("fullscreenchange", () => {
  updateFullscreenButton();
  if (!state.fullscreenFilePickerActive) {
    saveFullscreenPreference(!!document.fullscreenElement);
  }
});

function showFullscreenRecovery() {
  showModal("fullscreen-recovery");
}

function closeFullscreenRecovery() {
  hideModal("fullscreen-recovery");
}

async function reactivateFullscreen() {
  closeFullscreenRecovery();
  if (!document.fullscreenEnabled) {
    showToast(t("toast.fullscreenUnsupported"), "warning");
    return;
  }
  await document.documentElement.requestFullscreen();
  saveFullscreenPreference(true);
  updateFullscreenButton();
}

window.closeFullscreenRecovery = closeFullscreenRecovery;
window.reactivateFullscreen = reactivateFullscreen;

function cycleWorkoutLayout() {
  const layouts = ["auto", "horizontal-1", "horizontal-2", "vertical-1", "vertical-2"];
  const currentIndex = layouts.indexOf(state.workoutLayout);
  state.workoutLayout = layouts[(currentIndex + 1) % layouts.length];
  saveStateToLocalStorage();
  applyWorkoutLayout();
}

function toggleCompactWorkoutPanels(force) {
  const viewport = document.querySelector(".workout-viewport");
  const drawer = document.getElementById("workout-compact-drawer");
  const button = document.getElementById("btn-compact-panels");
  if (!viewport || !drawer) return;

  const currentlyOpen = viewport.classList.contains("compact-panels-open");
  const shouldOpen =
    typeof force === "boolean" ? force : !currentlyOpen;

  viewport.classList.toggle("compact-panels-open", shouldOpen);
  if (shouldOpen) {
    drawer.removeAttribute("hidden");
    drawer.setAttribute("aria-hidden", "false");
  } else {
    drawer.setAttribute("hidden", "");
    drawer.setAttribute("aria-hidden", "true");
  }
  if (button) {
    button.setAttribute("aria-expanded", shouldOpen ? "true" : "false");
    button.textContent = shouldOpen ? t("hudLessData") : t("hudMoreDataShort");
  }
}

window.cycleWorkoutLayout = cycleWorkoutLayout;
window.toggleCompactWorkoutPanels = toggleCompactWorkoutPanels;
window.addEventListener("resize", () => {
  const viewport = document.querySelector(".workout-viewport");
  if (viewport) viewport.classList.toggle("workout-compact", isMobilePortrait());
  const ergPanel = document.getElementById("workout-erg-panel");
  if (ergPanel && viewport) ergPanel.classList.toggle("workout-compact", viewport.classList.contains("workout-compact"));  if (state.workoutLayout === "auto") applyWorkoutLayout();
  else positionMapNavigationControls();
});

function formatWorkoutTimer(totalSeconds) {
  const safeSeconds = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function syncErgViewportState(active) {
  const on = !!active;
  const vp = document.querySelector(".workout-viewport");
  const panel = document.getElementById("workout-erg-panel");
  vp?.classList.toggle("erg-active", on);
  panel?.classList.toggle("erg-active", on);
  document.getElementById("screen-workout")?.classList.toggle("erg-active", on);
  if (panel) panel.classList.toggle("workout-compact", !!vp?.classList.contains("workout-compact"));
}

function updateWorkoutErgHud(workoutStatus) {
  if (!workoutStatus || !state.currentWorkout) {
    setElDisplay("workout-erg-panel", "none");
    syncErgViewportState(false);
    return;
  }

  syncErgViewportState(true);

  const step = workoutStatus.step || {};
  const stepTypeLabel = {
    warmup: t("hudWarmup"),
    steady: t("stepSteady"),
    interval: t("stepInterval"),
    ramp: t("stepRamp"),
    cooldown: t("stepRecovery"),
  }[step.type] || t("stepBlock");

  const stepTag = document.getElementById("workout-step-tag");
  const stepCounter = document.getElementById("workout-step-counter");
  const countdown = document.getElementById("workout-step-countdown");
  const progressBar = document.getElementById("workout-step-progress-bar");
  const powerLabel = document.getElementById("workout-target-power-val");
  const actualPowerLabel = document.getElementById("workout-current-power-val");
  const actualPowerDelta = document.getElementById("workout-power-delta");
  const cadenceLabel = document.getElementById("workout-target-cadence-val");
  const actualCadenceLabel = document.getElementById("workout-current-cadence-val");
  const actualPowerPill = document.getElementById("workout-current-power-pill");
  const messageBanner = document.getElementById("workout-message-banner");
  const nextName = document.getElementById("workout-next-step-name");
  const nextMeta = document.getElementById("workout-next-step-meta");
  const biasLabel = document.getElementById("workout-bias-label");
  const timelineProgress = document.getElementById("workout-timeline-progress");
  const timelineContainer = document.getElementById("workout-timeline-container");

  if (stepTag) stepTag.textContent = stepTypeLabel;
  if (stepCounter) stepCounter.textContent = t("blockCounter", { current: workoutStatus.stepIndex || 1, total: workoutStatus.totalSteps || 1 });
  if (countdown) countdown.textContent = formatWorkoutTimer(workoutStatus.stepRemaining || 0);

  const progressValue = step.durationSeconds > 0 ? Math.min(100, Math.max(0, ((step.durationSeconds - (workoutStatus.stepRemaining || 0)) / step.durationSeconds) * 100)) : 0;
  if (progressBar) progressBar.style.width = `${progressValue}%`;
  if (powerLabel) powerLabel.textContent = `${Math.round(workoutStatus.targetWatts || 0)} W`;
  if (cadenceLabel) cadenceLabel.textContent = `${workoutStatus.targetCadence ?? "--"} rpm`;
  const hasRecentPower = Date.now() - lastPowerReceivedAt < 5000;
  const hasRecentCadence = Date.now() - lastCadenceReceivedAt < 5000;
  const currentPower = hasRecentPower ? Math.round(Number(state.currentPower) || 0) : null;
  const currentCadence = hasRecentCadence ? Math.round(Number(state.currentCadence) || 0) : null;
  if (actualPowerLabel) actualPowerLabel.textContent = currentPower === null ? "-- W" : `${currentPower} W`;
  if (actualCadenceLabel) actualCadenceLabel.textContent = currentCadence === null ? "-- rpm" : `${currentCadence} rpm`;
  if (actualPowerDelta && actualPowerPill) {
    const delta = currentPower === null ? null : currentPower - workoutStatus.targetWatts;
    const tolerance = Math.max(5, workoutStatus.targetWatts * 0.05);
    actualPowerDelta.textContent = delta === null
      ? "Esperando potenciómetro"
      : `${delta > tolerance ? "Por encima" : delta < -tolerance ? "Por debajo" : "En objetivo"} · ${delta > 0 ? "+" : ""}${delta} W`;
    actualPowerPill.classList.toggle("is-above", delta !== null && delta > tolerance);
    actualPowerPill.classList.toggle("is-below", delta !== null && delta < -tolerance);
    actualPowerPill.classList.toggle("is-on-target", delta !== null && Math.abs(delta) <= tolerance);
    actualPowerPill.classList.toggle("is-waiting", delta === null);
  }
  if (messageBanner) {
    const msg = workoutStatus.textMessage || step.text || "";
    messageBanner.textContent = msg;
    messageBanner.classList.toggle("visible", Boolean(msg));
  }

  if (nextName) {
    nextName.textContent = workoutStatus.nextStep ? (workoutStatus.nextStep.text || stepTypeLabel) : "Fin del entrenamiento";
  }
  if (nextMeta) {
    nextMeta.textContent = workoutStatus.nextStep
      ? `${formatWorkoutTimer(workoutStatus.nextStep.durationSeconds)} · ${Math.round(workoutStatus.nextStepWatts || 0)} W`
      : "Sesión completa";
  }
  if (biasLabel) {
    const bias = Math.round(workoutStatus.biasWatts || 0);
    const base = Math.round(workoutStatus.baseTargetWatts || workoutStatus.targetWatts || 0);
    const effective = Math.round(workoutStatus.targetWatts || 0);
    biasLabel.textContent = bias === 0
      ? "Bias: 0 W"
      : `Bias: ${bias > 0 ? "+" : ""}${bias} W · Objetivo ${effective} W`;
    biasLabel.title = bias === 0 ? "Sin ajuste de intensidad" : `Base ${base} W, ajuste ${bias > 0 ? "+" : ""}${bias} W`;
  }
  if (timelineProgress) {
    const total = Math.max(1, state.currentWorkout.totalDurationSeconds || 1);
    timelineProgress.textContent = `${formatWorkoutTimer(state.elapsedSeconds || 0)} / ${formatWorkoutTimer(total)}`;
  }

  if (timelineContainer) {
    const svg = renderActiveWorkoutHudSvg(
      state.currentWorkout,
      state.elapsedSeconds || 0,
      state.currentUser?.ftp || 200,
      640,
      110,
      workoutPowerSamples,
    );
    timelineContainer.innerHTML = svg || "";
  }
}

function loadWorkoutsScreen(filter = "all") {
  const filterElement = document.getElementById("workout-library-filter");
  if (filterElement) filterElement.value = filter;

  renderWorkoutLibrary(filter, (workout) => {
    state.currentWorkout = workout;
    state.currentMode = "ERG";
    state.connectionsReturnScreen = "workouts";
    saveStateToLocalStorage();
    showToast(t("toast.workoutLoaded", { name: workout.name }), "success");
    navigateTo("connections");
  }, undefined, (workout) => {
    workoutEditor.openWorkoutEditor(workout, "copy");
  }, (workout) => {
    workoutEditor.openWorkoutEditor(workout, "edit");
  }, (workout) => workoutEditor.exportWorkoutAsZwo(workout));
}

// Global Navigation function (injected)
let navigateTo;
const sensorConnections = createSensorConnectionsController();
const workoutEditor = createWorkoutEditorController({
  refreshLibrary: (filter) => loadWorkoutsScreen(filter),
});

// UI Elements references
const UI = {
  screens: {},
  buttons: {},
  inputs: {},
  labels: {},
  modals: {},
};

// --- INITIALIZATION ---
document.addEventListener("DOMContentLoaded", async () => {
  console.log("RodilloInt SPA initializing...");

  if (isRemoteRoute()) {
    initializeRemoteController();
    return;
  }

  // Cargar estado guardado sin bloquear el arranque si existe un valor corrupto.
  try {
    loadStateFromLocalStorage();
  } catch (error) {
    console.error("No se pudo restaurar el estado guardado:", error);
    localStorage.removeItem("rodilloint_state");
  }

  // Initialize Navigation
  const navigationCallbacks = {
    "user-select": () => {
      const infoLine = document.getElementById("start-info-line");
      if (infoLine) infoLine.style.display = state.currentUser ? "none" : "block";
    },
    dashboard: () => {
      loadDashboardHeader(state);
      sensorConnections.syncDashboardSensorStatus();
      setTimeout(() => {
        if (typeof BleManager.autoReconnectSavedDevices === "function") {
          BleManager.autoReconnectSavedDevices();
        }
      }, 600);
    },
    workout: () => enterWorkoutScreen(),
    history: () => loadHistoryList(),
    stats: () => loadProgressStats(),
    connections: () => sensorConnections.syncBluetoothScreenStatus(),
    routes: () => renderRouteLibrary(),
    workouts: () => loadWorkoutsScreen(),
    help: () => refreshHelpStatus(),
  };

  navigateTo = initNavigation(UI, state, navigationCallbacks);
  const initialInfoLine = document.getElementById("start-info-line");
  if (initialInfoLine) initialInfoLine.style.display = state.currentUser ? "none" : "block";
  initUserView({ navigateTo });

  // Exponer bridges para que los módulos core/ puedan acceder a funciones de app.js
  window._navigateTo = navigateTo;
  window._renderSummaryMetrics = renderSummaryMetrics;
  window._renderSummaryRoute = renderSummaryRoute;
  window._loadDashboardHeader = loadDashboardHeader;
  window.updateRouteProgressHud = updateRouteProgressHud;
  window.refreshUpcomingPreview = refreshUpcomingPreview;

  // Bind UI Elements
  cacheUiElements();
  bindEvents({
    handleAddUserSubmit,
    handleEditUserSubmit,
    handleImportUserSubmit,
    handleDeleteProfile,
    handleExportProfile,
    handleLogout,
    startModeFlow,
    navigateTo,
    triggerBleConnection: sensorConnections.triggerBleConnection,
    togglePause,
    stopSessionFlow,
    handleGpxUpload,
    adjustManualSlope,
    adjustManualPower,
    setWorkoutFontScale,
    startSession,
    changeVirtualGear,
    confirmSessionSafety,
    saveUserRoute,
    setRouteLibraryFilter,
    populateSessionSavedRoutes,
    loadSavedRouteInSessionModal,
    changeTrainingCalendarMonth,
    selectTrainingCalendarDate,
    goToTrainingCalendarToday,
  });

  workoutEditor.bindEvents();
  loadWorkoutsScreen();
  initPrivacyConsent();
  initAudioSettings();
  initI18n();
  initLanguageSettings();
  initUserLanguageSelector();
  // Actualizar textos de la UI al cargar y al cambiar de idioma
  const translateDashboard = () => {
    const textTargets = {
      "app-title": t("appTitle"),
      "modo-route": t("modeTitleRoute"),
      "modo-manual": t("modeTitleManual"),
      "modo-erg": t("modeTitleErg"),
      "modo-traditional": t("modeTitleTraditional"),
      "dashboard-stats-heading": t("dashboardStatsHeading"),
      "dashboard-training-heading": t("trainingHeading"),
      "btn-dashboard-sensors": t("sensors"),
      "btn-dashboard-settings": t("settingsBtn"),
      "btn-open-help": t("infoBtn"),
      "btn-open-info-start": t("infoBtn"),
      "btn-show-add-user": t("addUser"),
      "btn-show-import-user": t("importProfile"),
      "btn-trigger-import-backup": t("restoreBackup"),
      "btn-logout": t("logout"),
      "mode-route-start": t("startLabel"),
      "mode-manual-start": t("startLabel"),
      "mode-erg-start": t("chooseWorkoutLabel"),
      "mode-traditional-start": t("startLabel"),
      "btn-open-saved-routes": t("savedRoutesLabel"),
      "route-segment-title": t("segmentTitle"),
      "route-segment-hint": t("segmentDragHint"),
      "segment-full-label": t("segmentFullLabel"),
      "segment-elev-label": t("elevationLabel"),
      "btn-route-segment-reset": t("fullRouteBtn"),
      "route-warmup-title": t("warmupToggleTitle"),
      "route-warmup-desc": t("warmupToggleDesc"),
      "route-cooldown-title": t("cooldownToggleTitle"),
      "route-cooldown-desc": t("cooldownToggleDesc"),
      "start-info-line": t("startInfoLine"),
      "visit-counter-label": t("visitCounterVisits"),
      "mode-route-desc": t("modeRouteDesc"),
      "mode-manual-desc": t("modeManualDesc"),
      "mode-erg-desc": t("modeErgDesc"),
      "mode-traditional-desc": t("modeTraditionalDesc"),
      "shortcut-history-label": t("shortcutHistory"),
      "shortcut-progress-label": t("shortcutProgress"),
      "routes-heading": t("routesHeading"),
      "routes-intro": t("routesIntro"),
      "routes-filter-label": t("filterShow"),
      "route-filter-all": t("routeFilterAll"),
      "route-filter-app": t("routeFilterApp"),
      "route-filter-user": t("routeFilterUser"),
      "btn-add-saved-route": t("addSavedRoute"),
      "workouts-heading": t("workoutsHeading"),
      "workouts-intro": t("workoutsIntro"),
      "workouts-filter-label": t("filterShow"),
      "workout-filter-all": t("workoutFilterAll"),
      "workout-filter-presets": t("workoutFilterPresets"),
      "workout-filter-user": t("workoutFilterUser"),
      "btn-import-workout": t("importWorkout"),
      "btn-create-workout": t("createWorkout"),
      "help-heading": t("helpHeading"),
      "btn-routes-back": t("backBtn"),
      "btn-workouts-back": t("backBtn"),
      "btn-help-back": t("backBtn"),
      "btn-history-back-top": t("backBtn"),
      "history-heading": t("historyHeading"),
      "settings-title": t("settingsTitle"),
      "btn-close-settings": t("closeBtn"),
      "setting-language-label": t("languageLabel"),
      "setting-language-desc": t("languageDesc"),
      "setting-audio-label": t("radioLabel"),
      "setting-audio-desc": t("radioDesc"),
      "setting-pinganillo-label": t("pinganilloLabel"),
      "setting-voice-label": t("voiceLabel"),
      "btn-save-settings": t("saveChanges"),
      "btn-settings-help": t("infoBtn"),
      "btn-settings-privacy": t("privacyBtn"),
      "backup-advanced-summary": t("backupAdvanced"),
      "btn-backup-profiles": t("backupProfilesBtn"),
      "btn-backup-history": t("backupHistoryBtn"),
      "btn-backup-csv": t("backupCsvBtn"),
      "btn-backup-session": t("backupSessionBtn"),
      "summary-heading": t("summaryHeading"),
      "summary-intro": t("summaryIntro"),
      "summary-zones-heading": t("summaryZonesHeading"),
      "btn-export-gpx": t("exportGpx"),
      "btn-export-csv": t("exportCsv"),
      "btn-export-fit": t("exportFit"),
      "btn-summary-close": t("backBtn"),
      "summary-altitude-heading": t("summaryAltitudeProfile"),
      "summary-track-heading": t("summaryRouteTrack"),
      "summary-download-heading": t("summaryDownloadData"),
      "summary-download-desc": t("summaryDownloadDesc"),
      "btn-summary-backup": t("downloadFullBackup"),
      "summary-route-note": t("summaryRouteNote"),
    };
    for (const [id, text] of Object.entries(textTargets)) {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    }
    // Modales de perfil: labels por atributo "for" (se repiten en varios modales)
    const profileFields = {
      "new-user-name": t("fieldName"),
      "edit-user-name": t("fieldName"),
      "new-user-weight": t("fieldWeight"),
      "edit-user-weight": t("fieldWeight"),
      "new-user-ftp": t("fieldFtpLong"),
      "edit-user-ftp": t("fieldFtp"),
      "new-user-maxhr": t("fieldMaxHr"),
      "edit-user-maxhr": t("fieldMaxHr"),
      "new-user-age": t("fieldAge"),
      "edit-user-age": t("fieldAge"),
      "new-user-height": t("fieldHeight"),
      "edit-user-height": t("fieldHeight"),
      "import-json-data": t("importJsonLabel"),
    };
    for (const [forAttr, text] of Object.entries(profileFields)) {
      const label = document.querySelector(`label[for="${forAttr}"]`);
      if (label) label.textContent = text;
    }
    const profileButtons = {
      "new-user-avatar-remove": t("removeBtn"),
      "edit-user-avatar-remove": t("removePhotoBtn"),
      "btn-submit-import-user": t("importProfile"),
      "btn-link-google-profile": t("linkGoogle"),
      "btn-unlink-google-profile": t("unlinkGoogle"),
      "btn-delete-profile": t("deleteBtn"),
      "btn-export-profile": t("exportBtn"),
    };
    for (const [id, text] of Object.entries(profileButtons)) {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    }
    const profileTitles = [
      ["#modal-add-user h3", t("createCyclistProfile")],
      ["#modal-import-user h3", t("importCyclistProfile")],
      ["#modal-edit-user h3", t("profileSettings")],
      ["#modal-add-user .avatar-btn-upload", t("chooseAvatar")],
      ["#modal-edit-user .avatar-btn-upload", t("changeAvatar")],
      ["#modal-add-user .avatar-help-text", t("avatarHelp")],
      ["#modal-edit-user .avatar-help-text", t("avatarHelp")],
      ["#form-add-user button[type='submit']", t("createProfileBtn")],
      ["#form-edit-user button[type='submit']", t("saveBtn")],
    ];
    for (const [selector, text] of profileTitles) {
      const el = document.querySelector(selector);
      if (el) el.textContent = text;
    }
    // Editor de entrenamientos (labels que envuelven inputs: se cambia solo el nodo de texto)
    const setWrappingLabel = (inputId, text) => {
      const input = document.getElementById(inputId);
      const label = input?.closest("label");
      if (label && label.childNodes[0]) label.childNodes[0].nodeValue = text + " ";
    };
    setWrappingLabel("workout-editor-name", t("fieldName"));
    setWrappingLabel("workout-editor-description", t("fieldDescription"));
    setWrappingLabel("workout-editor-unit", t("powerUnitLabel"));
    const placeholderTargets = {
      "workout-editor-name": t("weNamePlaceholder"),
      "workout-editor-description": t("weDescPlaceholder"),
    };
    for (const [id, placeholder] of Object.entries(placeholderTargets)) {
      const el = document.getElementById(id);
      if (el) el.placeholder = placeholder;
    }
    const editorSelectors = [
      ["btn-add-workout-step", t("addBlockBtn")],
      ["btn-add-workout-repeat", t("addRepeatBtn")],
      ["btn-cancel-workout-editor", t("cancelBtn")],
      ["btn-save-created-workout", t("saveWorkoutBtn")],
    ];
    for (const [id, text] of editorSelectors) {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    }
    const editorQueries = [
      ["#workout-editor h4", t("weBlocks")],
      ["#workout-editor .workout-editor-header p", t("weSubtitle")],
      ["#workout-editor .workout-editor-preview-heading strong", t("weProfile")],
      ["#workout-editor-unit option[value='watts']", t("wattsOption")],
    ];
    for (const [selector, text] of editorQueries) {
      const el = document.querySelector(selector);
      if (el) el.textContent = text;
    }
    // Pantalla de conexiones Bluetooth
    const connectionTargets = {
      "connections-heading": t("connectionsHeading"),
      "connections-intro": t("connectionsIntro"),
      "virtual-mode-title": t("virtualModeTitle"),
      "virtual-mode-desc": t("virtualModeDesc"),
      "btn-connections-back": t("backShort"),
      "btn-connections-continue": t("continueSession"),
    };
    for (const [id, text] of Object.entries(connectionTargets)) {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    }
    const sensorNames = {
      "#sensor-TRAINER .sensor-name": t("sensorTrainer"),
      "#sensor-HRM .sensor-name": t("sensorHrm"),
      "#sensor-POWER .sensor-name": t("sensorPower"),
      "#sensor-CSC .sensor-name": t("sensorCsc"),
      "#sensor-ZWIFT-LEFT .sensor-name": t("sensorZwiftLeft"),
      "#sensor-ZWIFT-RIGHT .sensor-name": t("sensorZwiftRight"),
    };
    for (const [selector, text] of Object.entries(sensorNames)) {
      const el = document.querySelector(selector);
      if (el) el.textContent = text;
    }
    const diagSummary = document.querySelector("#ble-diagnostics summary");
    if (diagSummary) diagSummary.textContent = t("bleDiagTitle");
    const diagTerms = [
      t("bleBrowser"),
      t("bleSecureConn"),
      t("bleWebBt"),
      t("blePermission"),
      t("bleSensors"),
      t("bleLastError"),
    ];
    document.querySelectorAll("#ble-diagnostics dt").forEach((el, i) => {
      if (diagTerms[i]) el.textContent = diagTerms[i];
    });
    // Modal de configuración del Zwift Click
    const zwiftQueries = [
      ["#modal-zwift-click h3", t("zwiftModalTitle")],
      ["#modal-zwift-click .modal-header p", t("zwiftModalDesc")],
      ["#btn-close-zwift-click", t("closeBtn")],
      ["#modal-zwift-click .zwift-click-tab[data-side='LEFT']", t("leftTab")],
      ["#modal-zwift-click .zwift-click-tab[data-side='RIGHT']", t("rightTab")],
      ["#modal-zwift-click .zwift-click-panel[data-side='LEFT'] .zwift-click-title", t("leftRemoteTitle")],
      ["#modal-zwift-click .zwift-click-panel[data-side='RIGHT'] .zwift-click-title", t("rightRemoteTitle")],
      ["#btn-zwift-restore-LEFT", t("restoreThisRemote")],
      ["#btn-zwift-restore-RIGHT", t("restoreThisRemote")],
      ["#btn-zwift-restore-all", t("restoreBothRemotes")],
      ["#modal-zwift-click .modal-footer span", t("zwiftFooterHint")],
    ];
    for (const [selector, text] of zwiftQueries) {
      const el = document.querySelector(selector);
      if (el) el.textContent = text;
    }
    const pressLabels = [t("shortPress"), t("longPress"), t("shortPress"), t("longPress")];
    document.querySelectorAll("#modal-zwift-click .zwift-click-press-label").forEach((el, i) => {
      if (pressLabels[i]) el.textContent = pressLabels[i];
    });
    // Botón del Rodillo Virtual (conserva el estado activo/inactivo)
    const simBtn = document.getElementById("btn-toggle-sim");
    if (simBtn) {
      const isActive = simBtn.className.includes("btn-danger");
      simBtn.textContent = isActive ? t("deactivateVirtualRoller") : t("activateVirtualRoller");
    }
    // Modal de configuración de sesión de ruta
    const routeModalQueries = [
      ["#route-modal .route-modal-title", t("configureNewSession")],
      ["#route-load-title", t("loadRouteFromDevice")],
      ["#route-saved-title", t("orChooseSavedRoute")],
      ["#route-hardness-title", t("hardnessAdjust")],
      ["#btn-trigger-gpx-pick", t("selectGpxFile")],
      ["#btn-load-saved-route", t("loadSavedRoute")],
      ["#route-modal label[for='realism-slider']", t("realismFactorLabel")],
      ["#route-modal label[for='route-segment-start']", t("kmStartLabel")],
      ["#route-modal label[for='route-segment-end']", t("kmEndLabel")],
      ["#btn-modal-cancel", t("cancelBtn")],
      ["#btn-modal-confirm", t("startSessionBtn")],
    ];
    for (const [selector, text] of routeModalQueries) {
      const el = document.querySelector(selector);
      if (el) el.textContent = text;
    }
    // El nombre de archivo solo se traduce si no hay archivo elegido
    const gpxLabel = document.getElementById("gpx-filename-label");
    if (gpxLabel) {
      const current = (gpxLabel.textContent || "").trim();
      const noFileTexts = [
        "Ningún archivo seleccionado.",
        "No file selected.",
        "Aucun fichier sélectionné.",
        "Nenhum arquivo selecionado.",
      ];
      if (noFileTexts.includes(current)) gpxLabel.textContent = t("noFileSelected");
    }
    // Saludo, nota de Zwift, diagnóstico BLE y footer
    const miscTargets = {
      "dashboard-greeting": t("greetingHello"),
      "btn-copy-ble-diag": t("copyReport"),
      "footer-apps-link": t("footerApps"),
    };
    for (const [id, text] of Object.entries(miscTargets)) {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    }
    const showAllDevicesSpan = document.querySelector("#ble-diagnostics .ble-diag-toggle span");
    if (showAllDevicesSpan) showAllDevicesSpan.textContent = t("showAllDevices");
    // Explorador de radio/podcasts: textos estáticos
    const audioExplorerTargets = {
      "audio-explorer-fav-filter": t("audioFavOnly"),
      "audio-explorer-search-btn": t("audioSearchBtn"),
    };
    for (const [id, text] of Object.entries(audioExplorerTargets)) {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    }
    const audioSearchInput = document.getElementById("audio-explorer-search-input");
    if (audioSearchInput) {
      audioSearchInput.placeholder = t("audioSearchPlaceholder");
      audioSearchInput.setAttribute("aria-label", t("audioSearchAria"));
    }
    const audioExplorerTitle = document.getElementById("audio-explorer-title");
    if (audioExplorerTitle) audioExplorerTitle.textContent = t("hudExploreRadio");
    const audioWidgetBtn = document.getElementById("audio-widget-explorer");
    if (audioWidgetBtn) audioWidgetBtn.setAttribute("aria-label", t("hudExploreRadio"));
    // Estados iniciales de los mandos Zwift (solo si aún muestran el texto por defecto)
    const defaultStatusTexts = ["Desconectado", "Disconnected", "Déconnecté"];
    for (const id of ["status-label-ZWIFT-LEFT", "status-label-ZWIFT-RIGHT", "status-label-ZWIFT-CLICK"]) {
      const el = document.getElementById(id);
      if (el && defaultStatusTexts.includes((el.textContent || "").trim())) {
        el.textContent = t("disconnectedStatus");
      }
    }
    // Botones "Conectar" iniciales de las tarjetas de sensores (sin pisar estados conectados)
    const defaultConnectTexts = ["Conectar", "Connect", "Connecter"];
    document.querySelectorAll("#screen-connections [id^='btn-connect-']").forEach((btn) => {
      if (defaultConnectTexts.includes((btn.textContent || "").trim())) {
        btn.textContent = t("connectBtn");
      }
    });
    // La nota de los mandos conserva negrita y salto de línea
    const zwiftNote = document.getElementById("zwift-note");
    if (zwiftNote) zwiftNote.innerHTML = t("zwiftNoteHtml");
    // HUD de entrenamiento: claves estables por texto (sin tocar contenedores)
    const workoutRoot = document.getElementById("screen-workout");
    if (workoutRoot) {
      const hudTargets = [
        ["VISTA GENERAL", "hudOverview"],
        ["PROGRESO RUTA", "hudRouteProgress"],
        ["Recorrido", "hudDistance"],
        ["Restante", "hudRemaining"],
        ["Km Real", "hudRealKm"],
        ["Desnivel +", "hudElevation"],
        ["MANDO MÓVIL", "hudRemoteTitle"],
        ["PERFIL ALTITUD RUTA", "hudAltitudeProfile"],
        ["RODILLO", "hudRoller"],
        ["RUTA REAL", "hudRealRoute"],
        ["Más datos de la sesión", "hudMoreData"],
        ["PERFIL DEL ENTRENAMIENTO", "hudTrainingProfile"],
        ["Calentamiento", "hudWarmup"],
        ["Restante bloque", "hudBlockRemaining"],
        ["Potencia Objetivo", "hudTargetPower"],
        ["Tu potencia", "hudYourPower"],
        ["Esperando potenciómetro", "hudWaitingPower"],
        ["Siguiente Bloque", "hudNextBlock"],
        ["Ajuste de Intensidad", "hudIntensity"],
        ["🎛️ Consola del Rodillo Virtual", "hudVirtualConsole"],
        ["Pedaleo Virtual: Potencia", "hudVirtualPower"],
        ["Pedaleo Virtual: Cadencia", "hudVirtualCadence"],
        ["Ritmo Cardíaco Ficticio", "hudFakeHr"],
        ["Explorar emisoras y podcasts", "hudExploreRadio"],
        ["Subir Marcha", "hudGearUp"],
        ["Bajar Marcha", "hudGearDown"],
        ["Sesión finalizada", "sessionFinished"],
        ["Tiempo", "hudTime"],
        ["Distancia", "hudSummaryDistance"],
        ["Velocidad media", "hudAvgSpeed"],
        ["Velocidad máxima", "hudMaxSpeed"],
        ["Potencia media", "hudAvgPower"],
        ["Potencia máxima", "hudMaxPower"],
        ["Pulso medio", "hudAvgHr"],
        ["Pulso máximo", "hudMaxHr"],
        ["Desnivel", "hudElevationTotal"],
        ["Calorías", "hudCalories"],
        ["Prox 500m", "hudNext500"],
        ["Faltan", "hudToGo"],
        ["⏹ Finalizar", "hudFinishBtn"],
        ["− Marcha", "gearMinus"],
        ["+ Marcha", "gearPlus"],
      ];
      const hudCandidates = [...workoutRoot.querySelectorAll("span, label, h3, h4, h5, summary, button")];
      const hudNorm = (node) => (node.textContent || "").replace(/\s+/g, " ").trim();
      for (const [source, key] of hudTargets) {
        const el =
          hudCandidates.find((node) => node.dataset.i18nKey === key) ||
          hudCandidates.find((node) => hudNorm(node) === source) ||
          hudCandidates.find((node) => hudNorm(node).startsWith(source));
        if (el) {
          el.dataset.i18nKey = key;
          el.textContent = t(key);
        }
      }
    }
    // Títulos y leyenda de la línea de tiempo (divs y spans con hijos)
    const timelineTitles = [
      ["#screen-workout .workout-next-title", t("hudNextBlock")],
      ["#screen-workout .workout-bias-title", t("hudIntensity")],
    ];
    for (const [selector, text] of timelineTitles) {
      const el = document.querySelector(selector);
      if (el) el.textContent = text;
    }
    const timelineLegend = document.querySelector("#screen-workout .workout-timeline-legend");
    if (timelineLegend) {
      timelineLegend.setAttribute("aria-label", t("chartLegendAria"));
      timelineLegend.querySelectorAll(":scope > span").forEach((span, i) => {
        const textNode = [...span.childNodes].find((n) => n.nodeType === 3 && n.nodeValue.trim());
        if (textNode) textNode.nodeValue = i === 0 ? t("hudTarget") : t("hudRealPower");
      });
    }
    // Etiquetas del reloj y títulos de los botones de marcha
    document.querySelectorAll("#screen-workout .clock-label").forEach((el) => {
      const cur = (el.textContent || "").trim();
      if (!el.dataset.i18nKey) {
        if (cur === "HORA") el.dataset.i18nKey = "hudClockHour";
        else if (cur === "SESIÓN") el.dataset.i18nKey = "hudSessionLabel";
      }
      if (el.dataset.i18nKey) el.textContent = t(el.dataset.i18nKey);
    });
    const gearDownBtn = document.getElementById("btn-gear-down");
    if (gearDownBtn) gearDownBtn.title = t("hudGearDown");
    const gearUpBtn = document.getElementById("btn-gear-up");
    if (gearUpBtn) gearUpBtn.title = t("hudGearUp");
    // Ventana de Ajustes: labels con atributo "for"
    const settingsFieldLabels = {
      "setting-map-orientation": t("mapOrientationLabel"),
      "setting-workout-layout": t("workoutLayoutLabel"),
      "setting-start-on-movement": t("startOnMovement"),
      "setting-session-safety-notice": t("safetyNoticeLabel"),
      "setting-ghost-enabled": t("ghostLabel"),
      "setting-virtual-gears-enabled": t("virtualGearsLabel"),
      "setting-initial-virtual-gear": t("initialGearLabel"),
      "setting-virtual-chainring": t("chainringLabel"),
      "setting-virtual-cog": t("cogLabel"),
      "setting-virtual-slope-min": t("slopeMinLabel"),
      "setting-virtual-slope-max": t("slopeMaxLabel"),
      "setting-descent-sim-threshold": t("descentThresholdLabel"),
    };
    for (const [forAttr, text] of Object.entries(settingsFieldLabels)) {
      const label = document.querySelector(`#modal-settings label[for="${forAttr}"]`);
      if (label) label.textContent = text;
    }
    // Labels sin "for" que preceden a su control
    const setPrevLabel = (inputId, text) => {
      const input = document.getElementById(inputId);
      const label = input?.previousElementSibling;
      if (label && label.tagName === "LABEL") label.textContent = text;
    };
    setPrevLabel("setting-map-type", t("mapDefaultLabel"));
    setPrevLabel("setting-font-scale", t("hudFontLabel"));
    setPrevLabel("btn-group-smoothing", t("smoothingLabel"));
    setPrevLabel("setting-power-zones", t("zonesLabel"));
    setPrevLabel("setting-countdown-duration", t("countdownLabel"));
    // Label del factor de realismo (contiene el valor en un span)
    const realismLabelEl = document.getElementById("setting-realism")?.previousElementSibling;
    if (realismLabelEl && realismLabelEl.childNodes[0]) {
      realismLabelEl.childNodes[0].nodeValue = t("realismLabel") + " (";
    }
    // Opciones de los selects de Ajustes
    const settingsOptions = [
      ["#setting-map-orientation option[value='NORTE']", t("mapNorth")],
      ["#setting-map-orientation option[value='RUTA']", t("mapRoute")],
      ["#setting-workout-layout option[value='auto']", t("layoutAuto")],
      ["#setting-workout-layout option[value='horizontal-1']", t("layoutH1")],
      ["#setting-workout-layout option[value='horizontal-2']", t("layoutH2")],
      ["#setting-workout-layout option[value='vertical-1']", t("layoutV1")],
      ["#setting-workout-layout option[value='vertical-2']", t("layoutV2")],
    ];
    for (const [selector, text] of settingsOptions) {
      const el = document.querySelector(selector);
      if (el) el.textContent = text;
    }
    // Nota de referencia del Zwift Cog
    const cogRef = [...document.querySelectorAll("#modal-settings small")].find(
      (el) =>
        el.dataset.i18nKey === "cogReference" ||
        (el.textContent || "").trim().startsWith("Referencia real")
    );
    if (cogRef) {
      cogRef.dataset.i18nKey = "cogReference";
      cogRef.textContent = t("cogReference");
    }
    // Avisos de compatibilidad (Conexiones)
    const warningQueries = [
      ["#bluetooth-support-warning h3", t("webbleWarningTitle")],
      ["#bluetooth-support-warning p", t("webbleWarningText")],
      ["#ios-webble-warning p", t("iosWarningText")],
      ["#ios-webble-warning a", t("downloadBluefy")],
    ];
    for (const [selector, text] of warningQueries) {
      const el = document.querySelector(selector);
      if (el) el.textContent = text;
    }
    // Modal de privacidad y aviso de seguridad antes de la sesión
    const privacyQueries = [
      ["#modal-privacy .privacy-content h3:nth-of-type(1)", t("privacyStoredDataTitle")],
      ["#modal-privacy .privacy-content h3:nth-of-type(2)", t("privacyExternalTitle")],
      ["#modal-privacy .privacy-content h3:nth-of-type(3)", t("privacyUsageTitle")],
      ["#modal-privacy .privacy-content h3:nth-of-type(4)", t("privacyTermsTitle")],
      ["label[for='privacy-analytics-consent'] span", t("privacyAnalyticsLabel")],
      ["label[for='privacy-ads-consent'] span", t("privacyAdsLabel")],
      ["#btn-privacy-reject", t("privacyRejectAll")],
      ["#btn-privacy-save", t("privacySaveChoice")],
      ["#btn-privacy-accept", t("privacyAcceptAll")],
      ["#modal-session-safety .privacy-eyebrow", t("safetyEyebrow")],
      ["#session-safety-title", t("safetyTitle")],
      ["label[for='session-safety-acknowledgement'] span", t("safetyAck")],
      ["label[for='session-safety-skip-future'] span", t("safetySkip")],
      ["#btn-session-safety-confirm", t("safetyContinue")],
      ["#btn-session-safety-cancel", t("cancelBtn")],
    ];
    for (const [selector, text] of privacyQueries) {
      const el = document.querySelector(selector);
      if (el) el.textContent = text;
    }
    // Párrafos del modal de privacidad y del aviso de seguridad
    const paragraphTargets = [
      ["#modal-privacy .privacy-content p:nth-of-type(1)", t("privacyIntro")],
      ["#modal-privacy .privacy-content p:nth-of-type(2)", t("privacyStoredDataBody")],
      ["#modal-privacy .privacy-content p:nth-of-type(3)", t("privacyUsageBody")],
      ["#modal-session-safety .privacy-content p:nth-of-type(1)", t("safetyBody1")],
      ["#modal-session-safety .privacy-content p:nth-of-type(2)", t("safetyBody2")],
    ];
    for (const [selector, text] of paragraphTargets) {
      const el = document.querySelector(selector);
      if (el) el.textContent = text;
    }
    const privacyExt = [t("privacyExt1"), t("privacyExt2"), t("privacyExt3"), t("privacyExt4")];
    document.querySelectorAll("#modal-privacy .privacy-content ul li").forEach((el, i) => {
      if (privacyExt[i]) el.textContent = privacyExt[i];
    });
    const safetyList = [t("safetyLi1"), t("safetyLi2"), t("safetyLi3")];
    document.querySelectorAll("#modal-session-safety .privacy-content ul li").forEach((el, i) => {
      if (safetyList[i]) el.textContent = safetyList[i];
    });
    // Párrafos con enlaces: se usa innerHTML con traducciones estáticas propias
    const htmlTargets = [
      ["#modal-privacy .privacy-content p:nth-of-type(4)", t("privacyTermsBody")],
      ["#modal-privacy .privacy-content p:nth-of-type(5)", t("privacyFootnote")],
      ["#modal-session-safety .privacy-content p:nth-of-type(3)", t("safetyFootnote")],
    ];
    for (const [selector, html] of htmlTargets) {
      const el = document.querySelector(selector);
      if (el) el.innerHTML = html;
    }
    // Modal de configuración de marchas virtuales
    const vgQueries = [
      ["#modal-virtual-gear-setup .privacy-eyebrow", t("vgEyebrow")],
      ["#virtual-gear-setup-title", t("vgTitle")],
      ["#modal-virtual-gear-setup .privacy-content > p:nth-of-type(1)", t("vgBody")],
      ["#vg-setup-error", t("vgError")],
      ["#btn-vg-setup-cancel", t("cancelBtn")],
      ["#btn-vg-setup-confirm", t("safetyContinue")],
    ];
    for (const [selector, text] of vgQueries) {
      const el = document.querySelector(selector);
      if (el) el.textContent = text;
    }
    const vgList = [t("vgLi1"), t("vgLi2"), t("vgLi3")];
    document.querySelectorAll("#modal-virtual-gear-setup .privacy-content ul li").forEach((el, i) => {
      if (vgList[i]) el.textContent = vgList[i];
    });
    const vgLabels = [
      ["vg-setup-chainring", t("vgChainringLabel")],
      ["vg-setup-cog", t("vgCogLabel")],
    ];
    for (const [id, text] of vgLabels) {
      const input = document.getElementById(id);
      const label = input?.closest("label");
      if (label && label.childNodes[0]) label.childNodes[0].nodeValue = text + " ";
    }
    const vgPlaceholders = [
      ["vg-setup-chainring", t("vgChainringPlaceholder")],
      ["vg-setup-cog", t("vgCogPlaceholder")],
    ];
    for (const [id, placeholder] of vgPlaceholders) {
      const el = document.getElementById(id);
      if (el) el.placeholder = placeholder;
    }
    // Ayuda: cabecera, intro, TOC y barra de herramientas
    const helpChrome = {
      "help-intro": t("helpIntro"),
      "help-meta": t("helpMeta"),
      "btn-help-check": t("helpCheckAgain"),
      "btn-help-open-diagnostics": t("helpOpenDiag"),
      "btn-help-expand-all": t("helpExpandAll"),
      "btn-help-collapse-all": t("helpCollapseAll"),
    };
    for (const [id, text] of Object.entries(helpChrome)) {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    }
    const helpStatusSub = document.querySelector(".help-status-subtitle");
    if (helpStatusSub) helpStatusSub.textContent = t("helpStatusSubtitle");
    const helpTocLabel = document.querySelector(".help-toc-label");
    if (helpTocLabel) helpTocLabel.textContent = t("helpTocLabel");
    const helpTocLinks = {
      "#help-requisitos": t("helpTocReqs"),
      "#help-primeros-pasos": t("helpTocStart"),
      "#help-sensores": t("helpTocSensors"),
      "#help-modos": t("helpTocModes"),
      "#help-sesion": t("helpTocSession"),
      "#help-datos": t("helpTocData"),
      "#help-problemas": t("helpTocProblems"),
      "#help-novedades": t("helpTocNews"),
    };
    for (const [href, text] of Object.entries(helpTocLinks)) {
      const el = document.querySelector(`.help-toc a[href='${href}']`);
      if (el) el.textContent = text;
    }
    const helpDtTerms = [t("bleBrowser"), t("bleSecureConn"), t("bleWebBt")];
    document.querySelectorAll("#screen-help .help-status-list dt").forEach((el, i) => {
      if (helpDtTerms[i]) el.textContent = helpDtTerms[i];
    });
    // Ayuda: headings y summaries con clave i18n estable en data-i18n-key
    const helpRoot = document.getElementById("screen-help");
    if (helpRoot) {
      const helpTargets = [
        ["Comprueba tu navegador", "helpCheckBrowser"],
        ["✅ Qué es y qué necesitas", "helpWhatIs"],
        ["🚀 Primeros pasos", "helpGettingStarted"],
        ["📡 Sensores y mandos", "helpSensors"],
        ["🚴 Modos y marchas", "helpModes"],
        ["🎧 Durante la sesión", "helpDuringSession"],
        ["💾 Datos, historial y copias", "helpData"],
        ["🛠️ Si algo no funciona", "helpTroubleshooting"],
        ["✨ Novedades de esta versión", "helpChangelog"],
        ["RodilloInt registra velocidad", "helpWhatIsBody"],
        ["Compatibilidad con Bluetooth", "helpBtCompat"],
        ["* En Linux, Web Bluetooth", "helpLinuxNote"],
        ["HTTPS es obligatorio para los sensores", "helpHttpsNote"],
        ["Requisitos y conexión a Internet", "helpReqs"],
        ["Navegador compatible y actualizado", "helpReq1"],
        ["Bluetooth activado y permisos concedidos", "helpReq2"],
        ["Internet solo para mapas", "helpReq3"],
        ["No hace falta cuenta", "helpReq4"],
        ["Puedes instalarla como app", "helpReq5"],
        ["Abre la app con HTTPS", "helpStep1"],
        ["Crea o selecciona un perfil", "helpStep2"],
        ["Entra en Sensores", "helpStep3"],
        ["Elige un modo de entrenamiento", "helpStep4"],
        ["Ajusta cuenta atrás", "helpStep5"],
        ["Inicia la sesión y mantén la pestaña abierta", "helpStep6"],
        ["Al terminar, revisa el resumen", "helpStep7"],
        ["Consejo:", "helpStartTip"],
        ["Sensores compatibles", "helpSensorCompat"],
        ["Sensor", "helpSensorColSensor"],
        ["Estándar", "helpSensorColStd"],
        ["Qué aporta", "helpSensorColWhat"],
        ["Rodillo controlable", "sensorTrainer"],
        ["Pulsómetro", "sensorHrm"],
        ["Potenciómetro", "sensorPower"],
        ["Velocidad / cadencia", "sensorCsc"],
        ["Resistencia, potencia, cadencia y velocidad", "helpSensorTrainerWhat"],
        ["Pulso en tiempo real", "helpSensorHrmWhat"],
        ["Potencia y cadencia", "helpSensorPowerWhat"],
        ["Velocidad y cadencia", "helpSensorCscWhat"],
        ["Consejos de conexión", "helpSensorTips"],
        ["Conecta los sensores de uno en uno", "helpSensorTip1"],
        ["Acepta los permisos del navegador", "helpSensorTip2"],
        ["Despierta el sensor", "helpSensorTip3"],
        ["Cierra Zwift u otras apps", "helpSensorTip4"],
        ["El contorno naranja de un indicador", "helpSensorTip5"],
        ["En Bluefy/WebBLE se muestran todos", "helpSensorTip6"],
        ["Si el rodillo no aparece:", "helpRollerNotFound"],
        ["Nueva sesión (ruta)", "helpModeRouteTitle"],
        ["Carga un GPX/TCX o elige una ruta guardada", "helpModeRouteBody"],
        ["Sesión manual", "helpModeManualTitle"],
        ["Entrena sin ruta y ajusta la pendiente", "helpModeManualBody"],
        ["Entrenamiento ERG", "helpModeErgTitle"],
        ["Sigue bloques estructurados por potencia", "helpModeErgBody"],
        ["Rodillo tradicional", "helpModeTradTitle"],
        ["Registra los sensores externos sin controlar", "helpModeTradBody"],
        ["Rodillo Virtual", "helpModeVirtualTitle"],
        ["Simula la sesión sin sensores físicos", "helpModeVirtualBody"],
        ["Marchas virtuales", "helpGears"],
        ["Hay 22 marchas", "helpGearsBody"],
        ["En simulación de ruta, la marcha modifica", "helpGear1"],
        ["En ERG manda la potencia objetivo", "helpGear2"],
        ["Cambia de marcha con los botones", "helpGear3"],
        ["Los desarrollos van del 30x38", "helpGear4"],
        ["Pantalla y datos", "helpHudData"],
        ["La ficha Progreso Ruta muestra", "helpHud1"],
        ["Puedes pausar, reanudar, finalizar", "helpHud2"],
        ["La distancia y la velocidad media se calculan", "helpHud3"],
        ["Los indicadores superiores muestran conexión", "helpHud4"],
        ["Puedes cambiar el diseño (horizontal/vertical", "helpHud5"],
        ["En navegadores compatibles se mantiene la pantalla activa", "helpHud6"],
        ["Pinganillo (guía por voz)", "helpPingTitle"],
        ["El Pinganillo usa la voz del navegador", "helpPingBody"],
        ["Actívalo o desactívalo en", "helpPing1"],
        ["Durante la sesión, el botón", "helpPing2"],
        ["Las voces disponibles dependen", "helpPing3"],
        ["Cazador de récords", "helpRecordsTitle"],
        ["La app detecta tus mejores potencias", "helpRecordsBody"],
        ["Radio y podcasts", "helpRadioTitle"],
        ["Durante la sesión tienes un reproductor flotante", "helpRadioBody"],
        ["Mando remoto (móvil)", "helpRemoteTitle"],
        ["Abre el mando con el botón", "helpRemoteBody"],
        ["Ambos dispositivos deben abrir la misma URL", "helpRemote1"],
        ["La sala usa un token", "helpRemote2"],
        ["Mantén abierta la pestaña de la sesión", "helpRemote3"],
        ["Seguridad:", "helpSafety"],
        ["Entrenamientos ERG", "helpErgWorkouts"],
        ["Puedes usar entrenamientos predefinidos", "helpErg1"],
        ["El editor permite añadir bloques", "helpErg2"],
        ["Los personalizados se pueden editar", "helpErg3"],
        ["Durante la sesión puedes ajustar el", "helpErg4"],
        ["El resumen muestra la adherencia", "helpErg5"],
        ["Métricas del resumen", "helpMetrics"],
        ["NP:", "helpMetricNp"],
        ["TSS:", "helpMetricTss"],
        ["IF:", "helpMetricIf"],
        ["kJ:", "helpMetricKj"],
        ["Dónde se guardan los datos", "helpWhereTitle"],
        ["Perfiles, sesiones, telemetría", "helpWhereBody"],
        ["Historial, progreso y calendario", "helpHistoryTitle"],
        ["En el Historial puedes consultar", "helpHistory1"],
        ["Progreso muestra la evolución", "helpHistory2"],
        ["El calendario muestra las sesiones", "helpHistory3"],
        ["En Rutas guardadas puedes añadir", "helpHistory4"],
        ["Exportaciones", "helpExportsTitle"],
        ["GPX:", "helpExportGpx"],
        ["CSV:", "helpExportCsv"],
        ["FIT:", "helpExportFit"],
        ["También puedes exportar una sesión concreta", "helpExportMore"],
        ["Backups y recuperación", "helpBackupTitle"],
        ["El backup completo (JSON) incluye", "helpBackupBody"],
        ["Los backups no están cifrados", "helpBackup1"],
        ["Al restaurar, los registros con el mismo", "helpBackup2"],
        ["Antes de restaurar se ofrece descargar", "helpBackup3"],
        ["No aparece Web Bluetooth", "helpProbBtTitle"],
        ["Comprueba que la URL empieza por", "helpProbBt1"],
        ["Usa Chrome/Edge en Android", "helpProbBt2"],
        ["Revisa los permisos de Bluetooth", "helpProbBt3"],
        ["Si estás en Safari de iOS", "helpProbBt4"],
        ["No aparece el rodillo", "helpProbRollerTitle"],
        ["Activa “Mostrar todos los dispositivos” en el diagnóstico.", "helpProbRoller1"],
        ["Pedalea unos segundos para despertarlo.", "helpProbRoller2"],
        ["Cierra Zwift u otra app que lo tenga conectado.", "helpProbRoller3"],
        ["Apaga y enciende el Bluetooth", "helpProbRoller4"],
        ["Conecta pero no responde", "helpProbNoRespTitle"],
        ["Comprueba la batería del sensor", "helpProbNoResp1"],
        ["Si es un Zwift Click v2, ábrelo una vez", "helpProbNoResp2"],
        ["Si el indicador está naranja", "helpProbNoResp3"],
        ["Desconecta y vuelve a conectar el sensor.", "helpProbNoResp4"],
        ["El mando remoto no responde", "helpProbRemoteTitle"],
        ["Comprueba que ambos dispositivos tienen Internet", "helpProbRemote1"],
        ["Mantén abierta la pestaña de la sesión.", "helpProbRemote2"],
        ["Pulsa ↻ para reconectar.", "helpProbRemote3"],
        ["Si sigue igual, abre una sala nueva", "helpProbRemote4"],
        ["Se sale de pantalla completa", "helpProbFsTitle"],
        ["El navegador puede pedir reactivarla", "helpProbFs1"],
        ["Vuelve a pulsar el botón de pantalla completa.", "helpProbFs2"],
        ["Evita cambiar de pestaña", "helpProbFs3"],
        ["Sesión incompleta", "helpProbIncompleteTitle"],
        ["Al volver a abrir la app se ofrece", "helpProbIncomplete1"],
        ["Si no la necesitas, puedes descartarla.", "helpProbIncomplete2"],
        ["Mapas o radio no cargan", "helpProbMapTitle"],
        ["Necesitan conexión a Internet.", "helpProbMap1"],
        ["Comprueba que el navegador no bloquea", "helpProbMap2"],
        ["La sesión y los sensores pueden seguir", "helpProbMap3"],
        ["Han desaparecido datos", "helpProbDataTitle"],
        ["Abre la app en el mismo navegador", "helpProbData1"],
        ["No borres los datos del sitio", "helpProbData2"],
        ["Restaura el último backup completo.", "helpProbData3"],
        ["¿Sigue sin funcionar?", "helpProbStill"],
        ["Privacidad y datos", "helpPrivacyTitle"],
        ["La analítica es opcional", "helpPrivacyBody"],
        ["🔒 Ver privacidad y preferencias", "helpPrivacyBtn"],
        ["Política de privacidad", "helpPrivacyPolicy"],
        ["Consultas de privacidad:", "helpPrivacyContact"],
        ["Diagnóstico Bluetooth con estado", "helpNews1"],
        ["iPhone/iPad: aviso específico", "helpNews2"],
        ["Mandos Zwift Click v2: mapeo", "helpNews3"],
        ["22 marchas virtuales", "helpNews4"],
        ["Exportación FIT, calendario", "helpNews5"],
        ["PWA: instalación como app", "helpNews6"],
        ["Cambiar de cuenta Google a usuario local", "helpSwitchTitle"],
        ["Haz un backup", "helpSwitch1"],
        ["Pulsa “Eliminar datos Drive”", "helpSwitch2"],
        ["Vuelve a abrir la app:", "helpSwitch3"],
        ["Si quieres recuperar los datos", "helpSwitch4"],
        ["Si eliminas los datos de Drive sin backup", "helpSwitchWarning"],
      ];
      const candidates = [
        ...helpRoot.querySelectorAll("h2, h3, h4, h5, summary, p, li, td, th, .help-callout"),
      ];
      const normalize = (node) => (node.textContent || "").replace(/\s+/g, " ").trim();
      for (const [source, key] of helpTargets) {
        const el =
          candidates.find((node) => node.dataset.i18nKey === key) ||
          candidates.find((node) => normalize(node) === source) ||
          candidates.find((node) => normalize(node).startsWith(source));
        if (el) {
          el.dataset.i18nKey = key;
          el.textContent = t(key);
        }
      }
    }
    // Tarjetas de métricas del resumen (mismo orden que en el HTML)
    const summaryTitles = [
      t("sumActivityTime"),
      t("sumTotalTime"),
      t("sumDistance"),
      t("sumNP"),
      t("sumTss"),
      t("sumIF"),
      t("sumCalories"),
      t("sumWork"),
      t("sumPowerAvgMax"),
      t("sumErgAdherence"),
      t("sumSpeedAvgMax"),
      t("sumHrAvgMax"),
    ];
    document.querySelectorAll("#screen-summary .summary-num-title").forEach((el, i) => {
      if (summaryTitles[i]) el.textContent = summaryTitles[i];
    });
    // El botón de pantalla completa tiene texto dinámico según el estado
    updateFullscreenButton();
  };
  // Aplicar inmediatamente y suscribirse a cambios de idioma
  translateDashboard();
  const unsubscribe = subscribeLanguageChange(translateDashboard);

  // Persistir el idioma elegido dentro del perfil del usuario activo
  // (se incluye automáticamente en el backup/exportación de perfiles)
  subscribeLanguageChange((lang) => {
    if (!state.currentUser) return;
    state.currentUser = { ...state.currentUser, language: lang };
    DbManager.updateUser(state.currentUser).catch((err) =>
      console.warn("[i18n] No se pudo guardar el idioma en el perfil:", err)
    );
  });
  
  initGoogleSync();
  try { initZwiftClick(); } catch (e) { console.warn('ZwiftClick init failed:', e); }
  try { initZwiftClickConfig(); } catch (e) { console.warn('ZwiftClick config init failed:', e); }
  try { initVirtualGearControl(); } catch (e) { console.warn('Virtual gear control init failed:', e); }

  // Init Database and listeners
  try {
    await DbManager.initDb();
    await recoverTelemetryBackup();
    await loadProfilesGrid();

    state.telemetryBackupInterval = setInterval(() => {
      if (state.isSessionActive && state.currentSessionId) {
        localStorage.setItem("rodilloint_active_session", JSON.stringify({
          sessionId: state.currentSessionId,
          lastUpdated: Date.now(),
          elapsedSeconds: state.elapsedSeconds,
          totalDistance: state.totalDistance
        }));
        if (typeof flushTelemetryBuffer === 'function') flushTelemetryBuffer();
      }
    }, 15000);

    window.addEventListener("beforeunload", async (e) => {
      void releaseWorkoutWakeLock();
      if (state.telemetryBackupInterval) {
        clearInterval(state.telemetryBackupInterval);
        state.telemetryBackupInterval = null;
      }
      if (state.isSessionActive && typeof flushTelemetryBuffer === 'function') {
        await flushTelemetryBuffer();
      }
    });

    const savedUserId = localStorage.getItem("rodilloint_userId");
    if (savedUserId) {
      const user = await DbManager.getUserById(savedUserId);
      if (user) selectUser(user);
    }
    // Debe ejecutarse después de resolver el perfil activo desde IndexedDB.
    await checkPendingSessions();
  } catch (e) {
    console.error("Failed to init IndexedDB", e);
    const container = document.getElementById("users-grid-container");
    if (container) {
      container.innerHTML = `
        <div class="glass-card" style="text-align:center;padding:30px;color:var(--accent-red);">
          No se pudieron cargar los perfiles guardados.
        </div>
      `;
    }
  }

  // Contador anónimo de visitas: sin perfil cuenta cada carga; con perfil, una vez por sesión.
  initVisitCounter({ hasUser: Boolean(state.currentUser) });

  // Expose state globally for easier debugging in DevTools console (solo en desarrollo)
  if (import.meta.env?.DEV) {
    try {
      window.state = state;
    } catch (err) {
      // noop if running in restricted environment
    }
  }

  BleManager.setBleListener({
    onPowerReceived,
    onHeartRateReceived,
    onCadenceReceived,
    onSpeedReceived,
    onStatusChanged: sensorConnections.onStatusChanged,
  });
  sensorConnections.initSensorReconnectControls();
  sensorConnections.initBleDiagnostics();
  initHelpView();
});

function cacheUiElements() {
  // Screens
  [
    "user-select",
    "dashboard",
    "connections",
    "workouts",
    "workout",
    "remote",
    "summary",
    "history",
    "stats",
    "help",
    "routes",
  ].forEach((s) => {
    UI.screens[s] = document.getElementById(`screen-${s}`);
  });

  // Modals
  ["add-user", "import-user", "edit-user", "scan-overlay"].forEach((m) => {
    UI.modals[m] = document.getElementById(`modal-${m}`);
  });
  if (!UI.modals.scanOverlay)
    UI.modals.scanOverlay = document.getElementById("radar-scan-overlay");

  // Forms
  UI.formAddUser = document.getElementById("form-add-user");
  UI.formEditUser = document.getElementById("form-edit-user");

  // Inputs
  UI.inputs.gpxFileInput = document.getElementById("gpx-file-input");
  UI.routeModal = document.getElementById("route-modal");
}

// UI Update throttling to prevent DOM congestion
// UI Update throttling to prevent DOM congestion (ahora importado desde modules/ui.js)

// --- Funciones persistencia movidas a modules/state.js ---
// --- Funciones UI movidas a modules/ui.js ---

// NOTA: Las funciones showModal, hideModal, setElDisplay, setElText,
// y safeSetText han sido eliminadas de este archivo.
// Ahora se utilizan las versiones importadas.

function showRouteModal() {
  if (UI.routeModal) {
    UI.routeModal.classList.add("active");
    if (typeof window.updateRouteModalConfirmState === "function") {
      window.updateRouteModalConfirmState();
    }

    const savedRealism = localStorage.getItem("rodilloint_realism");
    if (savedRealism) {
      state.realismFactor = parseFloat(savedRealism);
    }

    const realismSlider = document.getElementById("realism-slider");
    const realismValue = document.getElementById("realism-value");
    if (realismSlider && realismValue) {
      realismSlider.value = Math.round((state.realismFactor || 1.0) * 100);
      realismValue.textContent = `${realismSlider.value}%`;

      realismSlider.oninput = (e) => {
        const val = e.target.value;
        realismValue.textContent = `${val}%`;
        state.realismFactor = parseFloat(val) / 100;
        localStorage.setItem("rodilloint_realism", state.realismFactor);
        saveStateToLocalStorage();

        const sessionSlider = document.getElementById("realism-slider-session");
        const sessionValue = document.getElementById("realism-value-session");
        if (sessionSlider && sessionValue) {
          sessionSlider.value = val;
          sessionValue.textContent = `${val}%`;
        }
      };
    }
  }
}

function hideRouteModal() {
  if (UI.routeModal) UI.routeModal.classList.remove("active");
}

// --- ROUTE LIBRARY --- (migrado a js/core/routeLibrary.js)
// renderRouteLibrary, buildRouteCardEl, loadRouteCardData, setRouteLibraryFilter,
// saveUserRoute, populateSessionSavedRoutes, loadSavedRouteInSessionModal, escapeHtml

function updateRouteProgressHud() {
  if (state.routeDistances.length === 0) return;

  const totalKm = state.routeDistances[state.routeDistances.length - 1];
  const routeDist = state.routeWarmupActive
    ? 0
    : Math.max(0, state.totalDistance - (state.routeWarmupDistanceKm || 0));
  const remainingKm = Math.max(0, totalKm - routeDist);
  setElText("submetrics-remaining", `${remainingKm.toFixed(2)} km`);

  if (!state.routeTotalAscent) {
    state.routeTotalAscent = calculateTotalRouteAscent(state.routeElevations);
  }
  const remainingAscent = Math.max(
    0,
    state.routeTotalAscent - state.totalAscent,
  );
  setElText("submetrics-remaining-ascent", `${Math.round(remainingAscent)} m+`);

  // Punto real en ruta (si es un tramo recortado o reanudado)
  const isSegment = Boolean(
    (state.routeSegmentOffsetKm && state.routeSegmentOffsetKm > 0.05) ||
    (state.routeOriginalTotalKm && state.routeOriginalTotalKm > totalKm + 0.1)
  );

  const realKmRow = document.getElementById("hud-progress-real-km-row");
  const realKmPoint = document.getElementById("metrics-route-real-point");

  if (isSegment && state.routeOriginalTotalKm) {
    const currentRealKm = (state.routeSegmentOffsetKm || 0) + routeDist;
    const realText = `Km ${currentRealKm.toFixed(1)} / ${state.routeOriginalTotalKm.toFixed(1)}`;

    if (realKmRow) realKmRow.style.display = "flex";
    setElText("submetrics-real-km", realText);

    if (realKmPoint) {
      realKmPoint.style.display = "block";
      realKmPoint.textContent = `📍 ${realText}`;
    }
  } else {
    if (realKmRow) realKmRow.style.display = "none";
    if (realKmPoint) realKmPoint.style.display = "none";
  }
}

function updateSessionAverages() {
  const avgPower =
    state.powerHistory.length > 0
      ? Math.round(
          state.powerHistory.reduce((a, b) => a + b, 0) /
            state.powerHistory.length,
        )
      : 0;
  setElText("metrics-power-avg", `${avgPower} Ø`);

  const avgHr =
    state.hrHistory.length > 0
      ? Math.round(
          state.hrHistory.reduce((a, b) => a + b, 0) / state.hrHistory.length,
        )
      : 0;
  setElText("metrics-hr-avg", `${avgHr} Ø`);

  const avgSpeed =
    state.elapsedSeconds > 0
      ? (
          state.totalDistance /
          (state.elapsedSeconds / 3600.0)
        ).toFixed(1)
      : "0.0";
  setElText("metrics-speed-avg", `${avgSpeed} Ø`);
}

function configureWorkoutHudForMode() {
  const isRoute = state.currentMode === "ROUTE";
  const isManual = state.currentMode === "MANUAL";
  const isErg = state.currentMode === "ERG";
  const routeNameElement = document.getElementById("workout-route-name");
  if (routeNameElement) {
    const routeName = (
      state.routeName ||
      state.gpxFilename?.replace(/\.(gpx|tcx)$/i, "") ||
      ""
    ).trim();
    routeNameElement.textContent = routeName;
    routeNameElement.title = routeName;
    routeNameElement.hidden = !isRoute || !routeName;
  }

  setElDisplay("route-side-stack", isRoute ? "flex" : "none");
  setElDisplay("hud-progress", isRoute ? "block" : "none");
  setElDisplay("hud-profile", isRoute ? "flex" : "none");
  setElDisplay("hud-elevation-footer", isRoute ? "block" : "none");
  setElDisplay("workout-map", isRoute ? "block" : "none");
  setElDisplay("workout-erg-panel", isErg ? "flex" : "none");
  syncErgViewportState(isErg);

  setElDisplay("btn-toggle-3d", isRoute ? "block" : "none");
  setElDisplay("btn-orient-toggle", isRoute ? "block" : "none");
  setElDisplay("metrics-slope", isRoute ? "flex" : "none");
  setElDisplay("upcoming-profile-chart", isRoute ? "block" : "none");

  setElDisplay("manual-mode-panel", isManual ? "flex" : "none");
  if (isManual) {
    const label = document.getElementById("manual-slope-label");
    const modeText = document.getElementById("manual-mode-label-text");
    const btn = document.getElementById("btn-toggle-manual-mode");
    if (state.manualMode === "ERG") {
      if (modeText) modeText.textContent = t("hud.powerTarget");
      if (label) label.textContent = `${state.targetWatts || 150} W`;
      if (btn) btn.textContent = t("hud.changeToPending");
    } else {
      if (modeText) modeText.textContent = t("hud.pending");
      if (label) label.textContent = `${(state.currentSlope || 0).toFixed(1)}%`;
      if (btn) btn.textContent = t("hud.changeToErg");
    }
  }

  const ghostBanner = document.getElementById("ghost-banner");
  if (ghostBanner) {
    ghostBanner.classList.toggle(
      "visible",
      isRoute && state.ghostEnabled && (state.ghostPoints?.length || 0) > 0,
    );
  }

  if (isErg) {
    const workoutTitle = document.getElementById("workout-timeline-name");
    if (workoutTitle) {
      workoutTitle.textContent = state.currentWorkout?.name || "Entrenamiento";
    }
  }
}

function initConfiguredMap() {
    const configuredMode = MAP_VIEW_MODES.includes(state.mapViewMode)
        ? state.mapViewMode
        : state.mapType === "leaflet"
            ? "2D"
            : "3D_AEREO";
    const toggleButton = document.getElementById("btn-toggle-3d");

    if (state.map) {
        state.map.remove();
        state.map = null;
    }
    mapReadyInstance = null;

    if (configuredMode === "2D") {
        state.mapViewMode = "2D";
        state.mapType = "leaflet";
        initLeafletMap();
        drawRouteOnMap();
        createOrientationToggleButton();
        return;
    }

    if (!toggleButton || typeof window.toggleMapEngine !== "function") {
        console.error("No se pudo inicializar el mapa 3D: falta el control del motor.");
        return;
    }

    // Reutilizar el flujo probado del botón garantiza el mismo mapa al arrancar
    // desde Ajustes y al cambiarlo manualmente durante la sesión.
    state.mapViewMode = "2D";
    state.mapType = "leaflet";
    window.toggleMapEngine(toggleButton);

    if (configuredMode === "3D_FPV") {
        window.toggleMapEngine(toggleButton);
    }
}// --- Eventos movidos a modules/events.js ---
// Se ha importado la función bindEvents al inicio del archivo.

/*
   La función original bindEvents ha sido eliminada para evitar duplicidad.
*/

// --- NAVIGATION ENGINE ---

function setWorkoutFontScale(increment) {
  const viewport = document.querySelector(".workout-viewport");
  if (!viewport) return;

  // Obtener valor actual o default 1.0
  let currentScale = parseFloat(
    getComputedStyle(viewport).getPropertyValue("--workout-text-multiplier") ||
      1.0,
  );

  // Calcular nuevo valor: incrementar o decrementar
  let newScale = currentScale + increment;

  // Límite: entre 0.5 y 2.5
  newScale = Math.min(Math.max(newScale, 0.5), 2.5);

  // Aplicar
  viewport.style.setProperty("--workout-text-multiplier", newScale);
  localStorage.setItem("rodilloint_fontSize", newScale);
  syncWorkoutSlopePosition();
}

function syncWorkoutSlopePosition() {
  const viewport = document.querySelector(".workout-viewport");
  const hud = document.getElementById("hud-top-bar");
  if (!viewport || !hud) return;

  viewport.style.setProperty(
    "--workout-hud-height",
    `${Math.ceil(hud.getBoundingClientRect().height)}px`,
  );
}

function observeWorkoutHudSize() {
  workoutHudResizeObserver?.disconnect();
  const hud = document.getElementById("hud-top-bar");
  if (!hud) return;

  syncWorkoutSlopePosition();
  if (typeof ResizeObserver === "undefined") return;

  workoutHudResizeObserver = new ResizeObserver(() => {
    syncWorkoutSlopePosition();
  });
  workoutHudResizeObserver.observe(hud);
}


// --- USER PROFILE LOGIC --- (migrado a js/core/userProfile.js)
// loadProfilesGrid, selectUser, handleLogout, handleAddUserSubmit,
// handleEditUserSubmit, handleImportUserSubmit, handleDeleteProfile,
// handleExportProfile, deleteProfileFromSelectScreen


// --- WORKOUT LAUNCH MODAL/FLOW ---
function startModeFlow(mode) {
  state.currentMode = mode;

  // Check sensor setup
  const hasControllable = BleManager.connections.TRAINER.status === "CONECTADO";
  const hasPower = BleManager.connections.POWER.status === "CONECTADO";
  const hasSpeed = BleManager.connections.CSC.status === "CONECTADO";
  const isVirtual = BleManager.simulator.isActive;

  if (mode === "ROUTE" || mode === "MANUAL" || mode === "ERG") {
    // Requires a controllable trainer, speed or power sensors to calculate virtual metrics
    if (!hasControllable && !hasPower && !hasSpeed && !isVirtual) {
      showToast(t("toast.needSensor"), "warning");
      navigateTo("connections");
      return;
    }
  }

  if (mode === "ERG" && !state.currentWorkout) {
    showToast(t("toast.noWorkoutSelected"), "warning");
    navigateTo("workouts");
    return;
  }

  navigateTo("workout");
}

// --- TELEMETRY RX & CALCULATIONS ---
function onPowerReceived(power) {
  sensorConnections.onMetricReceived("power");
  state.currentPower = power;
  lastPowerReceivedAt = Date.now();

  // Lógica de inicio por movimiento
  if (state.isWaitingForMovement && power > 10) {
    console.log("Movimiento detectado, iniciando cuenta atrás...");
    state.isWaitingForMovement = false;
    startCountdown(() => {
      state.lastTelemetryTimestamp = Date.now();
      state.lastTelemetrySpeed = state.currentSpeed || 0;
      startTimerInterval();
      updatePauseButton(t("hudPause"));
    }, state.countdownDuration || 3);
  }

  setElText("metrics-power", power);

  // Power Buffer rolling average based on settings
  const windowSize = Math.max(1, Math.round((state.sensorSmoothing || 1000) / 1000));
  state.powerBuffer.push(power);
  if (state.powerBuffer.length > windowSize) state.powerBuffer.shift();
  state.power3s = Math.round(
    state.powerBuffer.reduce((a, b) => a + b, 0) / state.powerBuffer.length,
  );

  const ftp = state.currentUser ? state.currentUser.ftp : 200;
  // Usar zonas personalizadas del estado, divididas por 100 para obtener el factor
  const z = state.powerZones || [55, 75, 88, 95, 106];

  let zoneColor = "#10b981";
  let activeZoneIndex = 0;

  if (power < ftp * (z[0] / 100)) {
    zoneColor = "#6b7280";
    activeZoneIndex = 0;
  } else if (power < ftp * (z[1] / 100)) {
    zoneColor = "#3b82f6";
    activeZoneIndex = 1;
  } else if (power < ftp * (z[2] / 100)) {
    zoneColor = "#10b981";
    activeZoneIndex = 2;
  } else if (power < ftp * (z[3] / 100)) {
    zoneColor = "#f59e0b";
    activeZoneIndex = 3;
  } else if (power < ftp * (z[4] / 100)) {
    zoneColor = "#f97316";
    activeZoneIndex = 4;
  } else {
    zoneColor = "#ef4444";
    activeZoneIndex = 5;
  }

  const powerEl = document.getElementById("metrics-power");
  if (powerEl) powerEl.style.color = zoneColor;

  if (state.isSessionActive && !state.isPaused) {
    state.timeInPowerZones[activeZoneIndex]++;
    state.powerHistory.push(power);
    recordHunter.update(power);
    updateSessionAverages();
  }

  if (state.isSessionActive && power > 15) {
    const hasPedalingPower = state.currentMode !== "ROUTE" ||
      BleManager.calculateVirtualSpeed(
        power,
        state.currentSlope,
        state.currentUser ? state.currentUser.weight : 75.0,
      ) > 0.5;
    if (hasPedalingPower) resumeSessionOnMovement();
  }
}

function onHeartRateReceived(hr) {
  sensorConnections.onMetricReceived("heartRate");
  state.currentHr = hr;
  setElText("metrics-hr", hr);

  const maxHr = state.currentUser ? state.currentUser.maxHeartRate : 190;
  const ratio = hr / maxHr;
  let zoneColor = "#6b7280";

  if (ratio < 0.6) {
    zoneColor = "#6b7280";
  } else if (ratio < 0.7) {
    zoneColor = "#3b82f6";
  } else if (ratio < 0.8) {
    zoneColor = "#10b981";
  } else if (ratio < 0.9) {
    zoneColor = "#f59e0b";
  } else {
    zoneColor = "#ef4444";
  }

  const hrEl = document.getElementById("metrics-hr");
  if (hrEl) {
    hrEl.style.color = zoneColor;
    if (hr >= maxHr && hr > 0) {
      hrEl.style.animation = "radar-pulse 0.5s alternate infinite";
    } else {
      hrEl.style.animation = "";
    }
  }

  if (state.isSessionActive && !state.isPaused) {
    state.hrHistory.push(hr);
    updateSessionAverages();
  }
}

function onCadenceReceived(cad) {
  sensorConnections.onMetricReceived("cadence");
  state.currentCadence = cad;
  lastCadenceReceivedAt = Date.now();
  setElText("metrics-cadence", cad);
  if (state.isSessionActive && cad > 5) resumeSessionOnMovement();
}

function getVirtualSpeedFactor() {
  if (!state.virtualGearsEnabled) return 1;
  return calculateVirtualSpeedFactor(state.virtualGear);
}

function applyVirtualSpeedFactor(speedKph) {
  const speed = Number(speedKph) || 0;
  if (speed <= 0) return 0;
  return speed * getVirtualSpeedFactor();
}

// --- DEPURACION DE FISICA Y MARCHAS (local: abrir la app con ?debug en la URL) ---
const physicsDebugLog = [];

function isPhysicsDebugEnabled() {
  try {
    return (
      new URLSearchParams(window.location.search).has("debug") ||
      localStorage.getItem("rodilloint_debug") === "1"
    );
  } catch (e) {
    return false;
  }
}

function logPhysicsDebug(context = "") {
  const gear = state.virtualGearsEnabled ? state.virtualGear : DEFAULT_VIRTUAL_GEAR;
  const realism = Number.isFinite(Number(state.realismFactor))
    ? Number(state.realismFactor)
    : 1;
  const sentSlope = Number(state.currentSlope) || 0;
  const entry = {
    t: new Date().toISOString(),
    context,
    mode: state.currentMode,
    gear,
    k: Number(calculateVirtualSpeedFactor(gear).toFixed(3)),
    realSlope: Number((Number(state.realRouteSlope) || 0).toFixed(2)),
    sentSlope: Number(sentSlope.toFixed(2)),
    trainerGrade: Number(Math.max(-15, Math.min(20, sentSlope * realism)).toFixed(2)),
    targetSlope: Number((Number(state.targetSlope) || 0).toFixed(2)),
    power: Math.round(Number(state.currentPower) || 0),
    cadence: Math.round(Number(state.currentCadence) || 0),
    flywheelKph: Number((Number(state._lastRealSpeed) || 0).toFixed(1)),
    speedKph: Number((Number(state.currentSpeed) || 0).toFixed(1)),
  };
  physicsDebugLog.push(entry);
  if (physicsDebugLog.length > 1800) physicsDebugLog.shift();
  if (!isPhysicsDebugEnabled()) return;
  console.log(
    `[Física] ${context} · pendiente real ${entry.realSlope}% · marcha ${entry.gear} (k ${entry.k}) · enviada ${entry.sentSlope}% (rodillo ${entry.trainerGrade}%) · potencia ${entry.power} W · cadencia ${entry.cadence} rpm · volante ${entry.flywheelKph} km/h · velocidad ${entry.speedKph} km/h`,
  );
}

window.getPhysicsLog = () => physicsDebugLog;

/**
 * Pendiente que se envia al rodillo para una pendiente base dada, compensando
 * el desarrollo de la marcha virtual activa y la velocidad del volante.
 */
function getGearAdjustedSlope(baseSlope, gear = null) {
  const activeGear = gear ?? (state.virtualGearsEnabled
    ? state.virtualGear
    : DEFAULT_VIRTUAL_GEAR);
  return routeSimulation.coerceSlope(
    calculateVirtualResistanceSlope(baseSlope, activeGear, {
      flywheelSpeedKph: Number(state._lastRealSpeed) || 0,
      userWeight: state.currentUser?.weight || 75,
    }),
  );
}

function onSpeedReceived(speedKph, hasWheelRevolution = speedKph > 0) {
  sensorConnections.onMetricReceived("speed");
  // Seguimiento de la velocidad real del rodillo (base para el modo hibrido en descenso)
  state._lastRealSpeed = speedKph;
  state._lastRealSpeedTime = Date.now();
  // Velocidad virtual mostrada: velocidad del rodillo * (ratio virtual / ratio fisico)
  // Solo en modo TRADITIONAL (grabacion con sensores externos) se usa la velocidad medida.
  // En ROUTE/MANUAL/ERG el tick de sesion recalcula state.currentSpeed con fisica
  // (potencia + pendiente real), evitando multiplicar por el factor de marcha dos veces.
  if (state.currentMode === "TRADITIONAL") {
    state.currentSpeed = applyVirtualSpeedFactor(speedKph);
  }
  setElText("metrics-speed", state.currentSpeed.toFixed(1));
  const _speedEl = document.getElementById("metrics-speed");
  if (_speedEl) _speedEl.style.color = "";

  const now = Date.now();
  state.lastSpeedUpdateTime = now;
  if (hasWheelRevolution && speedKph > 0) {
    state.lastWheelRevolutionTime = now;
  }

  // Positive wheel movement can resume an automatic pause.
  if (state.isSessionActive) {
    if (hasWheelRevolution && speedKph > 0.5) {
      state.lastMovementTime = now;
      resumeSessionOnMovement();
    }
  }
}

function resumeSessionOnMovement() {
  if (
    !state.isSessionActive ||
    !state.isPaused ||
    state.isCountdownActive ||
    BleManager.simulator.isActive
  ) {
    return;
  }
  state.isAutoPaused = false;
  resumeTimer();
}


// --- CYCLING PHYSICS / TSS / IF MATH ---
function calculateNormalizedPower() {
  return calculateNormalizedPowerFromValues(state.powerHistory);
}

// --- Countdown Timer ---
function startCountdown(onComplete, duration) {
  cancelCountdown();
  // Reset forzado antes de empezar para evitar bloqueos
  state.isCountdownActive = true;
  toggleRemoteRoomPanel(true);

  const countdownOverlay = document.getElementById("workout-countdown-overlay");
  const countdownText = document.getElementById("countdown-text");

  if (!countdownOverlay || !countdownText) {
    toggleRemoteRoomPanel(false);
    if (onComplete) onComplete();
    state.isCountdownActive = false;
    return;
  }

  // Fuerza la visibilidad de la capa
  countdownOverlay.style.display = "flex";
  countdownOverlay.style.visibility = "visible";
  countdownOverlay.style.opacity = "1";

  let count = duration || state.countdownDuration || 3;
  countdownText.textContent = count;

  // Audio context se inicializa una vez
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

  let _beepDuckTimer = null;
  const playBeep = (freq = 880) => {
    // Audio Ducking: bajar el volumen del reproductor online durante el pitido
    const player = audioPlayer;
    const prevVolume = player.getState().volume;
    player.setVolume(0.2);
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(0.5, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.1);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.1);
    if (_beepDuckTimer) clearTimeout(_beepDuckTimer);
    _beepDuckTimer = setTimeout(() => {
      try { audioPlayer.setVolume(prevVolume); } catch (e) { /* noop */ }
    }, 1200);
  };

  // Intervalo solo para actualizar la UI
  countdownTimer = setInterval(() => {
    count--;
    if (count > 0) {
      countdownText.textContent = count;
      // Pitido para 3, 2, 1
      if (count <= 3) playBeep(880);
    } else {
      clearInterval(countdownTimer);
      countdownTimer = null;
      countdownText.textContent = "¡Listo!";
      // Pitido final
      playBeep(1200);
      countdownFinishTimer = setTimeout(() => {
        countdownFinishTimer = null;
        countdownOverlay.style.display = "none";
        toggleRemoteRoomPanel(false);
        state.isCountdownActive = false;
        audioCtx.close();
        if (onComplete) onComplete();
      }, 1000);
    }

  }, 1000);
}

function cancelCountdown() {
  if (countdownTimer !== null) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
  if (countdownFinishTimer !== null) {
    clearTimeout(countdownFinishTimer);
    countdownFinishTimer = null;
  }
  if (movementWaitTimer !== null) {
    clearTimeout(movementWaitTimer);
    movementWaitTimer = null;
  }
  state.isCountdownActive = false;
  const overlay = document.getElementById("workout-countdown-overlay");
  if (overlay) overlay.style.display = "none";
  toggleRemoteRoomPanel(false);
}

// --- WORKOUT SCREEN ACTIVATION ---
function enterWorkoutScreen() {
  initializeRemoteRoomPanel();
  toggleRemoteRoomPanel(true);
  applyWorkoutLayout();
  setElDisplay("hud-top-bar", "flex");
  observeWorkoutHudSize();
  setElDisplay("hud-bottom-left", "flex");
  setElDisplay("hud-bottom-right-group", "flex");
  setElDisplay("elevation-chart-cursor", "none");
  state.powerBuffer = [];
  state.powerHistory = [];
  state.hrHistory = [];
  state.speedHistory = [];
  state._lastRealSpeed = 0;
  state._lastRealSpeedTime = 0;
  state._descentSpeedSmoothed = null;
  state._speedSimulated = false;
  state._descentSimToastShown = false;
  state.elapsedSeconds = 0;
  workoutPowerSamples = [];
  state.totalDistance = 0.0;
  state.totalAscent = 0.0;
  state.currentRouteIndex = 0;
  state.isMapFollowingRoute = state.mapInitialOrientation === "RUTA";
  state.currentSlope = 0.0;
  state.targetSlope = 0.0;
  state.virtualGear = state.virtualGearsEnabled
    ? clampVirtualGear(state.initialVirtualGear || DEFAULT_VIRTUAL_GEAR)
    : DEFAULT_VIRTUAL_GEAR;
  updateVirtualGearDisplay();
  updateVirtualGearVisibility();
  state.lastSlopeRampTime = 0;
  state.timeInPowerZones = [0, 0, 0, 0, 0, 0];
  state.isPaused = false;
  state.isAutoPaused = false;
  state.isSessionActive = false;
  state.routeCooldownActive = false;
  state.routeCooldownRemainingSeconds = 0;
  state.routeCooldownStarted = false;
  setElDisplay("workout-cooldown-banner", "none");
  state.routeTotalAscent = 0;
  kilojuliosAcumulados = 0;
  state.kilojoules = 0;

  setElText("workout-timer", "00:00:00");
  setElText("metrics-power", "0");
  setElText("metrics-kj", "0");
  setElText("metrics-hr", "0");
  setElText("metrics-cadence", "0");
  setElText("metrics-speed", "0.0");
  setElText("metrics-power-avg", "0 Ø");
  setElText("metrics-hr-avg", "0 Ø");
  setElText("metrics-speed-avg", "0.0 Ø");
  setElText("submetrics-distance", "0.00 km");
  setElText("submetrics-ascent", "0 m");
  setElText("submetrics-remaining", "--");
  setElText("submetrics-remaining-ascent", "--");
  setElDisplay("workout-autopause-label", "none");

  updateClock();
  if (state.clockInterval) clearInterval(state.clockInterval);
  state.clockInterval = setInterval(updateClock, 30000);

  sensorConnections.onStatusChanged("TRAINER", BleManager.connections.TRAINER.status);
  sensorConnections.onStatusChanged("HRM", BleManager.connections.HRM.status);
  sensorConnections.onStatusChanged("POWER", BleManager.connections.POWER.status);
  sensorConnections.onStatusChanged("CSC", BleManager.connections.CSC.status);
  sensorConnections.resetMetricQuality();

  if (BleManager.simulator.isActive) {
    setElDisplay("virtual-trainer-panel", "block");

    // Lógica para el slider de realismo en sesión
    const realismSliderSession = document.getElementById("realism-slider-session");
    const realismValueSession = document.getElementById("realism-value-session");

    if (realismSliderSession && realismValueSession) {
      realismSliderSession.value = Math.round((state.realismFactor || 1.0) * 100);
      realismValueSession.textContent = `${realismSliderSession.value}%`;

      realismSliderSession.oninput = (e) => {
        const value = e.target.value;
        realismValueSession.textContent = `${value}%`;
        state.realismFactor = parseFloat(value) / 100;
        saveStateToLocalStorage();
      };
    }

  } else {
    setElDisplay("virtual-trainer-panel", "none");
  }

  configureWorkoutHudForMode();
  applyWorkoutPanels();

  // Aplicar tamaño de fuente guardado
  const viewport = document.querySelector(".workout-viewport");
  if (viewport) {
    const savedScale = localStorage.getItem("rodilloint_fontSize");
    if (savedScale) {
      viewport.style.setProperty("--workout-text-multiplier", savedScale);
    }
  }

  const isRouteMode = state.currentMode === "ROUTE";
  const ghostBanner = document.getElementById("ghost-banner");
  if (ghostBanner) ghostBanner.classList.remove("visible");

  if (isRouteMode && state.routeWarmupEnabled) {
    state.routeWarmupActive = true;
    state.routeWarmupRemainingSeconds = state.routeWarmupDurationSeconds || 300;
    state.routeWarmupDistanceKm = 0;
    setElDisplay("workout-warmup-banner", "flex");
    setElText("warmup-timer-text", "05:00 restantes");
    showToast(t("workout.warmupActivated"), "info");
  } else {
    state.routeWarmupActive = false;
    state.routeWarmupRemainingSeconds = 0;
    state.routeWarmupDistanceKm = 0;
    setElDisplay("workout-warmup-banner", "none");
  }

  if (isRouteMode) {
    if (state.ghostEnabled && state.gpxFilename) {
      void loadGhostRiderSession();
    }
    initConfiguredMap();
    window.ChartsManager.initUpcomingChart("upcoming-chart-inner");

    // Mostrar footer de elevación y cargar gráfico si hay puntos
    if (state.routePoints.length > 0) {
      if (!state.routeTotalAscent) {
        state.routeTotalAscent = calculateTotalRouteAscent(state.routeElevations);
      }
      setElDisplay("hud-elevation-footer", "block");
      window.ChartsManager.initElevationChart(
        "elevation-chart",
        state.routeDistances,
        state.routeElevations,
      );
      // Inicializar el SVG de vista general con la traza completa
      routeOverview.init();
      updateRouteProgressHud();
    }

    setTimeout(() => {
      if (state.map) {
          if (typeof state.map.resize === 'function') {
              state.map.resize();
          } else if (typeof state.map.invalidateSize === 'function') {
              state.map.invalidateSize();
          }
      }
      // Botón para alternar modo mapa (Norte/Ruta)
      createOrientationToggleButton();

      if (state.routePoints.length > 0) {
          drawRouteOnMap();
          refreshUpcomingPreview(0);
          updateRouteProgressHud();
      }
    }, 150);
  }

  updatePauseButton(t("hudStart"));
}

// --- GPX ROUTE LOADER & PARSER ---
async function handleGpxUpload(e) {
  const file = e.target.files[0];
  if (!file) return;
  state.fullscreenFilePickerActive = false;
  const shouldRecoverFullscreen = state.fullscreenPreference && !document.fullscreenElement;

  // Validación de extensión
  const fileName = file.name.toLowerCase();
  if (!fileName.endsWith(".gpx") && !fileName.endsWith(".tcx")) {
    showToast(t("toast.fileInvalidType"), "warning");
    return;
  }

  state.gpxFilename = file.name;
  state.routeName = sanitizeName(file.name.replace(/\.(gpx|tcx)$/i, ""), 120);
  state.routeLoadedFromHistory = false;
  const label = document.getElementById("gpx-filename-label");
  const btnPick = document.getElementById("btn-trigger-gpx-pick");

  if (label) label.textContent = `${file.name} (Procesando...)`;
  if (btnPick) {
    btnPick.disabled = true;
    btnPick.textContent = "Procesando...";
  }

  try {
    const text = await file.text();
    if (!text || text.trim().length === 0) throw new Error("Archivo vacío");

    const routeData = await GpxManager.parseRouteAsync(text);

    if (routeData) {
      state.originalRoute = {
        points: routeData.points,
        elevations: routeData.elevations,
        distances: routeData.distances,
        name: state.routeName,
      };
      state.routePoints = routeData.points;
      state.routeElevations = routeData.elevations;
      state.routeDistances = routeData.distances;
      state.currentRouteIndex = 0;
      state.routeTotalAscent = calculateTotalRouteAscent(state.routeElevations);
      state.routeSegmentOffsetKm = 0;
      state.routeOriginalTotalKm = null;

      initConfiguredMap();
      drawRouteOnMap();
      refreshUpcomingPreview(0);
      updateRouteProgressHud(state);

      setElDisplay("hud-elevation-footer", "block");
      window.ChartsManager.initElevationChart(
        "elevation-chart",
        state.routeDistances,
        state.routeElevations,
      );

      if (label) label.textContent = file.name;
      if (typeof window.updateRouteSegmentControls === "function") {
        window.updateRouteSegmentControls();
      }
      if (typeof window.updateRouteModalConfirmState === "function") {
        window.updateRouteModalConfirmState();
      }
      if (shouldRecoverFullscreen) showFullscreenRecovery();
    } else {
      throw new Error("No se encontraron puntos de ruta válidos.");
    }
  } catch (err) {
    console.error("Error al procesar el archivo GPX:", err);
    showToast(t("toast.fileInvalid"), "error");
    if (label) label.textContent = "Error al cargar archivo.";
  } finally {
    if (btnPick) {
      btnPick.disabled = false;
      btnPick.textContent = "Seleccionar Archivo GPX";
    }
  }
}

async function loadGhostRiderSession() {
  const ghostBanner = document.getElementById("ghost-banner");
  if (!state.currentUser || !state.ghostEnabled || !state.gpxFilename) {
    state.ghostPoints = [];
    ghostBanner?.classList.remove("visible");
    return;
  }
  try {
    const best = await DbManager.getBestSessionForRoute(
      state.currentUser.id,
      state.gpxFilename,
    );
    if (best) {
      state.ghostStartTime = best.startTime;
      state.ghostPoints = await DbManager.getSensorDataForSession(best.id);

      // Filter valid coordinates
      state.ghostPoints = state.ghostPoints.filter(
        (point) =>
          point.latitude !== null &&
          point.latitude !== undefined &&
          point.longitude !== null &&
          point.longitude !== undefined &&
          point.distance !== null &&
          point.distance !== undefined &&
          point.timestamp !== null &&
          point.timestamp !== undefined &&
          Number.isFinite(Number(point.latitude)) &&
          Number.isFinite(Number(point.longitude)) &&
          Number.isFinite(Number(point.distance)) &&
          Number.isFinite(Number(point.timestamp)),
      );

      // Filtrar puntos del ghost que estén muy lejos de los límites de la ruta
      // actual (evita dibujar el fantasma a 15-20 km por coordenadas corruptas
      // de una sesión antigua).
      if (state.routePoints && state.routePoints.length > 0) {
        const lats = state.routePoints.map((p) => Number(p.lat));
        const lons = state.routePoints.map((p) => Number(p.lon));
        const minLat = Math.min(...lats) - 0.05; // ~5 km de margen
        const maxLat = Math.max(...lats) + 0.05;
        const minLon = Math.min(...lons) - 0.05;
        const maxLon = Math.max(...lons) + 0.05;
        state.ghostPoints = state.ghostPoints.filter(
          (point) => {
            const la = Number(point.latitude);
            const lo = Number(point.longitude);
            return (
              la >= minLat &&
              la <= maxLat &&
              lo >= minLon &&
              lo <= maxLon
            );
          },
        );
      }

      if (state.ghostPoints.length > 0) {
        ghostBanner?.classList.add("visible");
        document.getElementById("ghost-time-gap").textContent = "-0:00";
        document.getElementById("ghost-time-gap").className =
          "ghost-value ahead";
        console.log(
          `Ghost Rider loaded from session: ${best.id}. Points count: ${state.ghostPoints.length}`,
        );
      }
    } else {
      state.ghostPoints = [];
      ghostBanner?.classList.remove("visible");
    }
  } catch (e) {
    state.ghostPoints = [];
    ghostBanner?.classList.remove("visible");
    console.error("Failed to load ghost session", e);
  }
}

// --- LEAFLET MAPS ENGINE (movido a ui/mapEngine.js) ---

async function initializeRemoteRoomPanel() {
  const panel = document.getElementById("remote-room-panel");
  const qr = document.getElementById("remote-room-qr");
  const label = document.getElementById("remote-room-id");
  const status = document.getElementById("remote-room-status");
  if (!panel || !qr || !label || !status) return;

  const initialization = ++remoteRoomInitialization;
  activeRemoteRoomClient?.disconnect();
  activeRemoteRoomClient = null;
  qr.hidden = true;
  qr.removeAttribute("src");
  let roomId;
  let remoteOrigin = window.location.origin;
  let hostSecret = null;
  try {
    if (isRemoteAuthConfigured()) {
      status.textContent = "Creando sala segura...";
      const room = await createRemoteRoom();
      if (initialization !== remoteRoomInitialization) return;
      roomId = room.roomId;
      hostSecret = room.hostSecret;
      remoteOrigin = room.remoteOrigin;
    } else {
      roomId = createRoomId();
    }
  } catch (error) {
    console.error("[Mando móvil] No se pudo crear una sala segura:", error);
    if (initialization === remoteRoomInitialization) {
      label.textContent = "Sala no disponible";
      status.textContent = error.message;
    }
    return;
  }
  const remoteUrl = buildRemoteUrl(roomId, remoteOrigin);

  label.textContent = `Sala: ${roomId}`;
  qr.title = remoteUrl;
  panel.title = `Mando móvil: ${remoteUrl}`;
  void buildQrUrl(remoteUrl)
    .then((qrDataUrl) => {
      if (!qr.isConnected || initialization !== remoteRoomInitialization) return;
      qr.src = qrDataUrl;
      qr.hidden = false;
    })
    .catch((error) => {
      console.error("[Mando móvil] No se pudo generar el QR:", error);
      status.textContent = "No se pudo generar el código QR local.";
    });

  if (!isRemoteAuthConfigured()) {
    status.textContent = "QR listo; mando desactivado hasta configurar la autenticación segura de Ably.";
    return;
  }

  activeRemoteRoomClient = new RemoteRoomClient(roomId, "host", hostSecret);
  status.textContent = "Ably: conectando...";
  activeRemoteRoomClient.onConnectionStateChange((change) => {
    const messages = {
      connecting: "Ably: conectando...",
      connected: "Ably: conectado",
      disconnected: "Ably: conexión perdida, reconectando...",
      suspended: "Ably: conexión suspendida",
      closed: "Ably: desconectado",
      failed: `Ably: error de conexión${change.reason?.message ? ` (${change.reason.message})` : ""}`,
    };
    status.textContent = messages[change.current] || `Ably: ${change.current}`;
  });
  void activeRemoteRoomClient.connect()
    .then(() => {
      const isAuthorized = (payload, message) => {
        const authorized = message?.clientId === "remote";
        if (authorized) {
          status.textContent = "Mando conectado";
          toggleRemoteRoomPanel(false);
        }
        return authorized;
      };
      activeRemoteRoomClient?.on("CHANGE_GEAR", (payload, message) => {
        if (!isAuthorized(payload, message)) return;
        const direction = payload?.direction;
        if (direction !== "up" && direction !== "down") return;
        toggleRemoteRoomPanel(false);
        changeVirtualGear(direction === "up" ? 1 : -1);
      });
      activeRemoteRoomClient?.on("TOGGLE_PAUSE", (payload, message) => {
        if (!isAuthorized(payload, message)) return;
        toggleRemoteRoomPanel(false);
        togglePause();
      });
      activeRemoteRoomClient?.on("STOP_SESSION", (payload, message) => {
        if (!isAuthorized(payload, message)) return;
        toggleRemoteRoomPanel(false);
        if (state.isSessionActive && !state.isPaused) {
          pauseTimer();
        }
        void stopSessionFlow();
      });

      // Controles de radio desde el mando
      activeRemoteRoomClient?.on("RADIO_VOLUME", (payload, message) => {
        if (!isAuthorized(payload, message)) return;
        const v = Number(payload?.volume);
        if (Number.isFinite(v)) {
          audioPlayer.setVolume(Math.max(0, Math.min(1, v)));
        }
        toggleRemoteRoomPanel(false);
      });
      activeRemoteRoomClient?.on("RADIO_MUTE", (payload, message) => {
        if (!isAuthorized(payload, message)) return;
        const current = audioPlayer.getState().volume;
        if (current > 0) {
          window.__remoteMutedPrevVolume = current;
          audioPlayer.setVolume(0);
        } else {
          const prev = Number(window.__remoteMutedPrevVolume);
          audioPlayer.setVolume(Number.isFinite(prev) && prev > 0 ? prev : 0.8);
        }
        toggleRemoteRoomPanel(false);
      });
      activeRemoteRoomClient?.on("RADIO_NEXT", (payload, message) => {
        if (!isAuthorized(payload, message)) return;
        audioPlayer.stepCurrent(1);
        toggleRemoteRoomPanel(false);
      });
      activeRemoteRoomClient?.on("RADIO_PREV", (payload, message) => {
        if (!isAuthorized(payload, message)) return;
        audioPlayer.stepCurrent(-1);
        toggleRemoteRoomPanel(false);
      });
      activeRemoteRoomClient?.on("RADIO_PLAY_PAUSE", (payload, message) => {
        if (!isAuthorized(payload, message)) return;
        audioPlayer.togglePlay();
        toggleRemoteRoomPanel(false);
      });

      // Sincronizar estado de radio hacia el mando
      if (!window.__remoteRadioStateListenerRegistered) {
        window.__remoteRadioStateListenerRegistered = true;
        audioPlayer.on("state", (s) => {
          if (!activeRemoteRoomClient) return;
          void activeRemoteRoomClient.emit("RADIO_STATE", {
            playing: !!s.playing,
            paused: !!s.paused,
            loading: !!s.loading,
            error: s.error || null,
            volume: typeof s.volume === "number" ? s.volume : audioPlayer.getState().volume,
            title: s.title || "",
            sourceUrl: s.sourceUrl || null,
          }).catch(() => {});
        });
      }

      // Enviar estado inicial de radio al mando
      void activeRemoteRoomClient.emit("RADIO_STATE", {
        playing: audioPlayer.getState().playing,
        paused: audioPlayer.getState().paused,
        loading: audioPlayer.getState().loading,
        error: audioPlayer.getState().error || null,
        volume: audioPlayer.getState().volume,
        title: audioPlayer.getState().title || "",
        sourceUrl: audioPlayer.getState().sourceUrl || null,
      }).catch(() => {});

      status.textContent = "Ably: conectado; esperando mando";
    })
    .catch((error) => {
      console.error("[Mando móvil] No se pudo abrir la sala Ably:", error);
      status.textContent = error?.message?.includes("Falta configurar")
        ? "Ably: no configurado"
        : "Ably: credencial rechazada";
    });

}

function toggleRemoteRoomPanel(isOpen = null) {
  const panel = document.getElementById("remote-room-panel");
  if (!panel) return;
  const nextIsOpen = isOpen === null
    ? !panel.classList.contains("is-open")
    : isOpen;
  panel.classList.toggle("is-open", nextIsOpen);
  panel.setAttribute("aria-hidden", String(!nextIsOpen));
}

window.toggleRemoteRoomPanel = toggleRemoteRoomPanel;

function disconnectRemoteRoom() {
  activeRemoteRoomClient?.disconnect();
  activeRemoteRoomClient = null;
  toggleRemoteRoomPanel(false);
}

// --- SCREEN WAKE LOCK (evita que la pantalla se apague en sesiones activas) ---
let workoutWakeLock = null;

async function requestWorkoutWakeLock() {
  if (!("wakeLock" in navigator) || document.visibilityState !== "visible") return;
  try {
    if (!workoutWakeLock) {
      workoutWakeLock = await navigator.wakeLock.request("screen");
      workoutWakeLock.addEventListener("release", () => {
        workoutWakeLock = null;
      });
      console.log("[WakeLock] Pantalla activa fijada para el entrenamiento");
    }
  } catch (err) {
    console.warn("[WakeLock] No se pudo activar WakeLock:", err);
  }
}

async function releaseWorkoutWakeLock() {
  if (workoutWakeLock) {
    try {
      await workoutWakeLock.release();
    } catch (error) {
      console.warn("[WakeLock] No se pudo liberar WakeLock:", error);
    }
    workoutWakeLock = null;
    console.log("[WakeLock] Pantalla liberada");
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.isSessionActive && !state.isPaused) {
    void requestWorkoutWakeLock();
  }
});

// --- SESSION WORKFLOW CONTROL ---
function togglePause() {
  if (!state.isSessionActive) {
    if (state.currentMode === "ROUTE" && state.routePoints.length === 0) {
      showRouteModal();
      return;
    }
    startSession();
  } else {
    // Toggle Pause Action
    if (state.isPaused) {
      resumeTimer();
    } else {
      pauseTimer();
    }
  }
}

import { recordHunter } from "./modules/recordHunter.js";
async function startSession() {
  if (!state.currentUser) return;
  recordHunter.startSession(state.currentUser.id);
  if (needsVirtualGearSetup()) {
    openVirtualGearSetupModal();
    return;
  }
  if (!sessionSafetyAcknowledged && state.sessionSafetyNoticeEnabled) {
    const acknowledgement = document.getElementById(
      "session-safety-acknowledgement",
    );
    const confirmButton = document.getElementById(
      "btn-session-safety-confirm",
    );
    const skipFutureNotice = document.getElementById(
      "session-safety-skip-future",
    );
    if (acknowledgement) acknowledgement.checked = false;
    if (confirmButton) confirmButton.disabled = true;
    if (skipFutureNotice) skipFutureNotice.checked = false;
    showModal("session-safety");
    return;
  }
  sessionSafetyAcknowledged = false;

  try {
    const sessId = await DbManager.insertSession({
      userId: state.currentUser.id,
      userUuid: state.currentUser.uuid || null,
      startTime: Date.now(),
      mode: state.currentMode,
      gpxPath: state.currentMode === "ROUTE" ? state.gpxFilename : null,
      routePoints: state.currentMode === "ROUTE"
        ? state.routePoints.map((point) => ({
            lat: Number(point.lat),
            lon: Number(point.lon),
          }))
        : null,
      routeElevations: state.currentMode === "ROUTE"
        ? [...state.routeElevations]
        : null,
      routeDistances: state.currentMode === "ROUTE"
        ? [...state.routeDistances]
        : null,
      routeTotalAscent: state.currentMode === "ROUTE"
        ? state.routeTotalAscent
        : 0,
      routeName: state.currentMode === "ROUTE"
        ? (state.routeName || state.gpxFilename || "Ruta")
        : null,
      virtualGear: state.virtualGear,
      gearRatio: getVirtualGearRatio(state.virtualGear),
    });

    state.currentSessionId = sessId;
    state.isSessionActive = true;
    state.isPaused = false;
    state.isAutoPaused = false;
    state.sessionStartTime = Date.now();
    state.lastSpeedUpdateTime = Date.now();
    state.lastMovementTime = Date.now();
    state.lastWheelRevolutionTime = Date.now();
    state.lastTelemetryTimestamp = Date.now(); // for centralized distance accumulation
    state.lastTelemetrySpeed = state.currentSpeed || 0.0;

    // Clean history array values
    state.powerHistory = [];
    state.hrHistory = [];
    state.speedHistory = [];
    state._lastRealSpeed = 0;
    state._lastRealSpeedTime = 0;
    state._descentSpeedSmoothed = null;
    state._speedSimulated = false;
    state._descentSimToastShown = false;
    state.elevationHistory = [];
    state.totalDistance = 0.0;
    state.totalAscent = 0.0;
    kilojuliosAcumulados = 0;
    state.kilojoules = 0;
    setElText("metrics-kj", "0");
    state.currentSlope = 0.0;
    state.targetSlope = 0.0;
    state.realRouteSlope = 0;
    state.manualBaseSlope = 0.0;
    state.lastSlopeRampTime = Date.now();

    // Forzamos el estado inicial en el rodillo
    state.currentSlope = 0;
    state.targetSlope = 0;
    state.realRouteSlope = 0;
    applyTrainerSlope(0);

    if (state.currentMode === "ERG") {
      if (!state.currentWorkout) {
        showToast(t("toast.noWorkoutSelectedErg"), "warning");
        navigateTo("workouts");
        state.isSessionActive = false;
        return;
      }
      initWorkoutEngine(state.currentWorkout, state.currentUser?.ftp || 200);
      const initialStatus = tickWorkout(0);
      updateWorkoutErgHud(initialStatus);
      const pills = document.getElementById("workout-erg-panel");
      if (pills) pills.style.display = "block";
    }

    if (state.currentMode === "ROUTE" && state.routePoints.length > 0) {
      routeSimulation.setTargetSlope(0);
      refreshUpcomingPreview(0);
    }

    // Inicializar gráficos manuales si estamos en modo manual
    if (state.currentMode === "MANUAL") {
      window.window.ChartsManager.initManualTrainingCharts("manual-power-chart", "manual-hr-chart");
      if (state.manualMode === "ERG" && typeof BleManager !== "undefined" && BleManager.connections.TRAINER.status === "CONECTADO") {
        BleManager.setTargetPower(state.targetWatts || 150);
      }
    }

    sensorConnections.startMetricQualityMonitoring();

    // Iniciar cuenta atrás condicional
    const startLogic = () => {
      const runCountdown = () => {
        startCountdown(() => {
          startTimerInterval();
          updatePauseButton(t("hudPause"));
          console.log(`Active training session started: ${sessId}`);
        }, state.countdownDuration || 3);
      };

      if (state.startOnMovement) {
        // Esperar a que haya movimiento
        console.log("Esperando movimiento para iniciar...");

        // Usamos una función para comprobar el estado
        const checkMovement = () => {
          movementWaitTimer = null;
          if (state.currentPower > 5 || state.currentSpeed > 0.5) {
            runCountdown();
          } else {
            // Reintentar en 1 segundo si aún no hay movimiento
            movementWaitTimer = setTimeout(checkMovement, 1000);
          }
        };

        checkMovement();
      } else {
        runCountdown();
      }
    };

    startLogic();


  } catch (e) {
    console.error(e);
    showToast(t("toast.dbError"), "error");
  }
}

function confirmSessionSafety() {
  const acknowledgement = document.getElementById(
    "session-safety-acknowledgement",
  );
  if (!acknowledgement?.checked) return;

  const skipFutureNotice = document.getElementById(
    "session-safety-skip-future",
  );
  if (skipFutureNotice?.checked) {
    state.sessionSafetyNoticeEnabled = false;
    saveStateToLocalStorage();
  }
  hideModal("session-safety");
  sessionSafetyAcknowledged = true;
  void startSession();
}

/** Con marchas virtuales activas, el plato y el piñón son obligatorios. */
function needsVirtualGearSetup() {
  return (
    state.virtualGearsEnabled &&
    (!state.virtualGearChainring || !state.virtualGearCog)
  );
}

/**
 * Tarjeta previa a la sesion: pide plato y piñon cuando faltan y recuerda
 * que la cadena debe ir lo mas recta posible.
 */
function openVirtualGearSetupModal() {
  const chainringInput = document.getElementById("vg-setup-chainring");
  const cogInput = document.getElementById("vg-setup-cog");
  const confirmBtn = document.getElementById("btn-vg-setup-confirm");
  const errorEl = document.getElementById("vg-setup-error");
  const cancelBtn = document.getElementById("btn-vg-setup-cancel");

  if (chainringInput) chainringInput.value = state.virtualGearChainring ?? "";
  if (cogInput) cogInput.value = state.virtualGearCog ?? "";

  const readValues = () => {
    const chainring = Number(chainringInput?.value);
    const cog = Number(cogInput?.value);
    const chainringOk =
      Number.isFinite(chainring) && chainring >= 20 && chainring <= 60;
    const cogOk = Number.isFinite(cog) && cog >= 10 && cog <= 24;
    return { chainring, cog, valid: chainringOk && cogOk };
  };

  const validate = () => {
    const { valid } = readValues();
    if (confirmBtn) confirmBtn.disabled = !valid;
    if (errorEl) errorEl.style.display = valid ? "none" : "block";
    return valid;
  };

  if (chainringInput) chainringInput.oninput = validate;
  if (cogInput) cogInput.oninput = validate;
  if (confirmBtn) {
    confirmBtn.onclick = () => {
      const { chainring, cog, valid } = readValues();
      if (!valid) return;
      state.virtualGearChainring = Math.round(chainring);
      state.virtualGearCog = Math.round(cog);
      rememberVirtualGearSetup();
      saveStateToLocalStorage();
      updateVirtualGearDisplay();
      hideModal("virtual-gear-setup");
      void startSession();
    };
  }
  if (cancelBtn) {
    cancelBtn.onclick = () => hideModal("virtual-gear-setup");
  }

  validate();
  showModal("virtual-gear-setup");
}

function startTimerInterval() {
  void requestWorkoutWakeLock();
  sessionTimer.start((now) => {

      // Acumulación de Kilojulios (kJ) segundo a segundo
      const currentWatts = Number(state.currentPower) || 0;
      kilojuliosAcumulados += calculateKilojoulesStep(currentWatts, 1);
      state.kilojoules = kilojuliosAcumulados;
      setElText("metrics-kj", String(Math.round(kilojuliosAcumulados)));

      // 1. Cálculos de velocidad (física): Potencia + Pendiente real del terreno.
      //    Unifica freewheeling (P=0 en descenso) y pedaleo en bajada (P>0) via physics.
      if (state.currentMode === "ROUTE") {
        const realSlope = Number(state.realRouteSlope) || 0;
        const recentMovement =
          !!state._lastRealSpeedTime &&
          now - state._lastRealSpeedTime < 5000;
        const realSpeed = Number(state._lastRealSpeed) || 0;
        // Movimiento activo: velocidad medida, potencia o cadencia detectables
        const recentRealMovement =
          recentMovement &&
          (realSpeed > 1.5 || state.currentPower > 15 || state.currentCadence > 15);
        let simulated = false;

        // Fisica unificada: potencia + pendiente real (freewheeling o pedaleo en bajada).
        // Usa la potencia suavizada (3 s) para que la velocidad no salte con cada muestra.
        state.currentSpeed = calculatePhysicsSpeedKph({
          powerWatts: state.power3s || state.currentPower,
          realSlopePercent: realSlope,
          userWeight: state.currentUser ? state.currentUser.weight : 75.0,
          currentSpeedKph: state.currentSpeed,
          dtSeconds: 1.0,
        });

        const descentThreshold = Number(state.descentSimThreshold);
        const threshold = Number.isFinite(descentThreshold) ? descentThreshold : -3;
        simulated = realSlope < threshold && (state.currentPower || 0) <= 0;
        state._speedSimulated = simulated;
        if (simulated) {
          // Evitar auto-pause mientras se simula movimiento en descenso
          state.lastWheelRevolutionTime = now;
          state.lastMovementTime = now;
          const badge = document.getElementById("metrics-speed-sim-badge");
          if (badge) badge.style.display = "inline-block";
          if (!state._descentSimToastShown) {
            state._descentSimToastShown = true;
            if (typeof showToast === "function") {
              showToast(t("workout.freewheeling"), "info", 3000);
            }
          }
        } else {
          const badge = document.getElementById("metrics-speed-sim-badge");
          if (badge) badge.style.display = "none";
        }

        setElText("metrics-speed", state.currentSpeed.toFixed(1));
        const speedEl = document.getElementById("metrics-speed");
        if (speedEl) {
          speedEl.style.color = simulated ? "#06b6d4" : "";
          speedEl.title = simulated
            ? "Velocidad simulada en descenso (freewheeling)"
            : "";
        }

        if (!state.isPaused && state.currentSpeed > 0) {
          state.speedHistory.push(state.currentSpeed);
        }

        // Auto-pause is based on the last detected wheel revolution, not on
        // residual speed values reported by a trainer or its motor.
        // Strong pedaling (power/cadence) also counts as movement: a very short
        // gear on a steep ramp can spin the flywheel below the speed threshold.
        if (
          state.lastWheelRevolutionTime &&
          now - state.lastWheelRevolutionTime >= WHEEL_INACTIVITY_TIMEOUT_MS &&
          !(state.currentPower > 15) &&
          !(state.currentCadence > 15)
        ) {
          state.currentSpeed = 0;
          state._descentSpeedSmoothed = null;
          state._speedSimulated = false;
          const badge = document.getElementById("metrics-speed-sim-badge");
          if (badge) badge.style.display = "none";
          setElText("metrics-speed", "0.0");
          const speedEl2 = document.getElementById("metrics-speed");
          if (speedEl2) speedEl2.style.color = "";
          if (!state.isPaused && !state.isAutoPaused) {
            state.isAutoPaused = true;
            pauseTimer();
          }
        }
        logPhysicsDebug("ROUTE");
      }

      // Modos controlados por pendiente o potencia (MANUAL/ERG): la velocidad se calcula con fisica
      if (state.currentMode === "MANUAL" || state.currentMode === "ERG") {
        const manualSlope =
          state.currentMode === "MANUAL"
            ? Number(state.manualBaseSlope) || 0
            : 0;
        state.currentSpeed = calculatePhysicsSpeedKph({
          powerWatts: state.power3s || state.currentPower,
          realSlopePercent: manualSlope,
          userWeight: state.currentUser ? state.currentUser.weight : 75.0,
          currentSpeedKph: state.currentSpeed,
          dtSeconds: 1.0,
        });
        setElText("metrics-speed", state.currentSpeed.toFixed(1));
        logPhysicsDebug(state.currentMode);
      }

      // 2. Rampa de pendiente y Simulador (respetando calentamiento/enfriamiento planos)
      if (state.routeWarmupActive || state.routeCooldownActive) {
        state.targetSlope = 0.0;
        state.currentSlope = 0.0;
        state.realRouteSlope = 0.0;
        applyTrainerSlope(0.0);
        if (BleManager.simulator.isActive) {
          BleManager.simulator.slope = 0.0;
        }
      } else {
        stepSlopeRamp();
        if (BleManager.simulator.isActive && state.currentMode === "ROUTE") {
          BleManager.simulator.slope = state.currentSlope;
        }
      }

      // Calentamiento plano: actualizar temporizador restante
      if (state.routeWarmupActive) {
        if (state.routeWarmupRemainingSeconds > 0) {
          state.routeWarmupRemainingSeconds -= 1;
          const wm = Math.floor(state.routeWarmupRemainingSeconds / 60);
          const ws = state.routeWarmupRemainingSeconds % 60;
          setElText(
            "warmup-timer-text",
            `${String(wm).padStart(2, "0")}:${String(ws).padStart(2, "0")} restantes`
          );
        }
        if (state.routeWarmupRemainingSeconds <= 0) {
          finishWarmup();
        }
      }

      // Enfriamiento plano: actualizar temporizador restante
      if (state.routeCooldownActive) {
        if (state.routeCooldownRemainingSeconds > 0) {
          state.routeCooldownRemainingSeconds -= 1;
          const cm = Math.floor(state.routeCooldownRemainingSeconds / 60);
          const cs = state.routeCooldownRemainingSeconds % 60;
          setElText(
            "cooldown-timer-text",
            `${String(cm).padStart(2, "0")}:${String(cs).padStart(2, "0")} restantes`
          );
        }
        if (state.routeCooldownRemainingSeconds <= 0) {
          finishCooldown();
        }
      }

      // 3. Actualizar UI de tiempo y métricas
      const h = Math.floor(state.elapsedSeconds / 3600);
      const m = Math.floor((state.elapsedSeconds % 3600) / 60);
      const s = state.elapsedSeconds % 60;
      const formatted = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
      setElText("workout-timer", formatted);

      if (state.currentMode === "ERG") {
        const workoutStatus = tickWorkout(state.elapsedSeconds);
        if (workoutStatus) {
          if (Date.now() - lastPowerReceivedAt < 5000) {
            const lastSample = workoutPowerSamples[workoutPowerSamples.length - 1];
            if (lastSample?.elapsedSeconds !== state.elapsedSeconds) {
              workoutPowerSamples.push({
                elapsedSeconds: state.elapsedSeconds,
                watts: Math.max(0, Number(state.currentPower) || 0),
                targetWatts: workoutStatus.targetWatts,
              });
            }
          }
          updateWorkoutErgHud(workoutStatus);
        }
      }

      if (state.currentMode === "MANUAL") {
        window.window.ChartsManager.updateManualTrainingCharts(state.currentPower, state.currentHr);
      }

      // Update distance before refreshing averages, HUD, and map position.
      saveTelemetryPoint();

      if (state.currentMode === "ROUTE") {
        const routeDist = state.routeWarmupActive
          ? 0
          : Math.max(0, state.totalDistance - (state.routeWarmupDistanceKm || 0));

        maybeStartCooldown(routeDist);

        if (window.ChartsManager) {
          window.window.ChartsManager.setElevationCursor(routeDist, state.routeTotalDistance);
        }
        setElText("submetrics-distance", `${state.totalDistance.toFixed(2)} km`);
        updateRouteProgressHud(state);
        updateRouteSimulation(routeDist);
        if (!state.routeWarmupActive && !state.routeCooldownActive) {
          routeSimulation.setTargetSlope(routeDist);
        } else {
          state.targetSlope = 0.0;
        }
        syncSlopeDisplayLabels();
        // Actualizar posición en el mini-mapa de vista general
        routeOverview.updatePosition(state.currentRouteIndex);
      }

      updateSessionAverages();

      const avgPower =
        state.powerHistory.length > 0
          ? Math.round(
              state.powerHistory.reduce((a, b) => a + b, 0) /
                state.powerHistory.length,
            )
          : 0;
      state.calories = Math.round(
        avgPower * (state.elapsedSeconds / 3600.0) * 3.6,
      );

      updateGhostProgress();

      if (state.elapsedSeconds % 30 === 0) {
        flushTelemetryBuffer();
      }
      sensorConnections.refreshMetricQuality();
  });
}

function pauseTimer() {
  sessionTimer.pause();
  void releaseWorkoutWakeLock();
  // Reducir resistencia a 0 mientras está pausado para evitar bloqueo
  state.currentSlope = 0;
  applyTrainerSlope(0);
  state.lastSlopeRampTime = Date.now();
  state.lastTelemetryTimestamp = Date.now();
  state.lastTelemetrySpeed = state.currentSpeed || 0;

  updatePauseButton(t("hudResume"), "resume");
  if (state.isAutoPaused) {
    setElDisplay("workout-autopause-label", "block");
  }
}

function resumeTimer() {
  sessionTimer.resume();
  void requestWorkoutWakeLock();

  state.lastSpeedUpdateTime = Date.now();
  state.lastMovementTime = Date.now();
  state.lastSlopeRampTime = Date.now();
  state.lastTelemetryTimestamp = Date.now();
  state.lastTelemetrySpeed = state.currentSpeed || 0;

  updatePauseButton(t("hudPause"));
  setElDisplay("workout-autopause-label", "none");
}

async function stopSessionFlow(options = {}) {
  recordHunter.stopSession();
  cancelCountdown();
  setElDisplay("workout-warmup-banner", "none");
  setElDisplay("workout-cooldown-banner", "none");
  state.routeWarmupActive = false;
  state.routeCooldownActive = false;
  state.routeCooldownRemainingSeconds = 0;
  if (!state.isSessionActive) {
    disconnectRemoteRoom();
    setElDisplay("manual-mode-panel", "none");
    setElDisplay("workout-erg-panel", "none");
    setElDisplay("virtual-trainer-panel", "none");
    document.getElementById("ghost-banner")?.classList.remove("visible");
    navigateTo("dashboard");
    return;
  }

  if (!options.skipConfirm) {
    const confirmStop = await showConfirm(
      t("confirmFinishWorkout"),
    );
    if (!confirmStop) return;
  }

  BleManager.stopAutoReconnect();
  void releaseWorkoutWakeLock();
  sessionTimer.stop();

  state.isSessionActive = false;
  // Resetear resistencia del rodillo al finalizar para evitar que quede bloqueado
  state.currentSlope = 0;
  state.targetSlope = 0;
  state.realRouteSlope = 0;
  state.lastSlopeRampTime = Date.now();
  applyTrainerSlope(0);
  sensorConnections.stopMetricQualityMonitoring();
  // Detectar si la sesión actual es un test de rampa FTP (para estimar FTP al finalizar)
  const isRampFtpTest = state.currentMode === "ERG" && !!state.currentWorkout?.id?.startsWith("preset-ftp-ramp-test");
  let rampFtpEstimate = null;
  if (isRampFtpTest) {
    rampFtpEstimate = calculateRampTestFtpEstimate(state.currentWorkout, state.elapsedSeconds, state.currentUser?.ftp || 200);
  }
  if (state.currentMode === "ERG") {
    // Liberar el modo ERG del rodillo inmediatamente (evita la "espiral de la muerte")
    window.BleManager?.releaseErg?.();
    resetWorkoutEngine();
    updateWorkoutErgHud(null);
  }
  state.lastSavedSessionId = state.currentSessionId;
  state.summaryReturnScreen = "dashboard";

  // Calculate average telemetry fields
  const avgPower =
    state.powerHistory.length > 0
      ? Math.round(
          state.powerHistory.reduce((a, b) => a + b, 0) /
            state.powerHistory.length,
        )
      : 0;
  const maxPower =
    state.powerHistory.length > 0 ? Math.max(...state.powerHistory) : 0;
  const maxSpeed =
    state.speedHistory.length > 0
      ? Math.max(...state.speedHistory)
      : state.currentSpeed || 0;

  const avgHr =
    state.hrHistory.length > 0
      ? Math.round(
          state.hrHistory.reduce((a, b) => a + b, 0) / state.hrHistory.length,
        )
      : 0;
  const maxHr = state.hrHistory.length > 0 ? Math.max(...state.hrHistory) : 0;

  // Normalized Power, TSS, IF calculations
  const ftp = state.currentUser ? state.currentUser.ftp : 200;
  const np = Math.round(calculateNormalizedPower());
  const intensityFactor = calculateIntensityFactor(np, ftp);
  const tss = calculateTSS(state.elapsedSeconds, np, intensityFactor, ftp);

  // Distance / Speed averages
  const duration = document.getElementById("workout-timer").textContent;
  let finalDistance = state.totalDistance; // km

  try {
    setSessionSaveStatus("Guardando sesión...", "var(--accent-blue)");
    // Guardar los puntos pendientes en el búfer
    await flushTelemetryBuffer();

    // Use the live state.totalDistance as canonical finalDistance to keep HUD and summary consistent
    try {
      await DbManager.getSensorDataForSession(state.currentSessionId); // ensure telemetry flushed/accessible
    } catch (e) {
      console.warn('Failed to access telemetry for finalization:', e);
    }
    finalDistance = state.totalDistance;

    const currentSession = await DbManager.getSessionById(
      state.currentSessionId,
    );
    const endTime = Date.now();
    const totalDurationSeconds = currentSession
        ? Math.max(0, (endTime - currentSession.startTime) / 1000)
        : state.elapsedSeconds;
    const totalDuration = new Date(totalDurationSeconds * 1000)
        .toISOString()
        .substr(11, 8);

    const avgSpeed =
        finalDistance > 0 && state.elapsedSeconds > 0
        ? finalDistance / (state.elapsedSeconds / 3600.0)
        : 0.0;

    // Update DB Session headers
    if (currentSession) {
      await DbManager.updateSession({
        ...currentSession,
        endTime,
        totalDistance: finalDistance,
        activeDuration: state.elapsedSeconds,
        totalDuration: totalDurationSeconds,
        normalizedPower: np,
        tss,
        intensityFactor,
        calories: state.calories,
        kilojoules: Math.round(kilojuliosAcumulados),
        maxSpeed,
        maxHeartRate: maxHr,
        averageSpeed: avgSpeed,
        averagePower: avgPower,
        averageHeartRate: avgHr,
      });
    }
    let backupStatusMessage = t("sessionSavedOk");
    let backupStatusColor = "var(--accent-green)";
    if (state.autoBackupOnSessionEnd) {
      try {
        await exportAllData({ automatic: true });
        backupStatusMessage = t("sessionSavedBackupStarted");
      } catch (backupError) {
        console.error("No se pudo descargar el backup automático:", backupError);
        backupStatusMessage = t("sessionSavedBackupFailed");
        backupStatusColor = "var(--accent-orange)";
      }
    }
    setSessionSaveStatus(backupStatusMessage, backupStatusColor);

    // Sincronizar con Google Drive si hay cuenta conectada (silencioso)
    void autoPushIfConnected();

    // Si el usuario es LOCAL (sin Google Drive) y no tiene auto-backup a disco, comprobar sesiones sin respaldo
    if (!state.currentUser?.googleEmail && !state.autoBackupOnSessionEnd) {
      void (async () => {
        try {
          const userSessions = await DbManager.getAllSessions(state.currentUser?.id);
          const lastBackup = localStorage.getItem("rodilloint_last_backup");
          // Si acumula 3 o más sesiones y no hay backup reciente o nunca lo hubo
          if (userSessions.length >= 3 && !lastBackup) {
            setTimeout(async () => {
              const wantBackup = await showConfirm(
                "🛡️ SEGURIDAD DE DATOS: Llevas varias sesiones completadas en modo local y aún no tienes copia de seguridad en Google Drive ni en disco.\n\n¿Deseas descargar un backup en archivo .json ahora para no perder tu historial?",
                "Descargar Backup ahora",
                "primary"
              );
              if (wantBackup) {
                try {
                  await exportAllData({ automatic: false });
                  showToast(t("backup.downloadSuccess"), "success");
                } catch (e) {
                  console.error("Error al exportar backup:", e);
                }
              }
            }, 1200);
          }
        } catch (e) {
          console.warn("No se pudo comprobar sesiones para aviso de backup:", e);
        }
      })();
    }

    renderSummaryMetrics({
      duration,
      totalDuration,
      distance: finalDistance,
      np,
      tss,
      intensityFactor,
      calories: state.calories,
      kilojoules: Math.round(kilojuliosAcumulados),
      avgPower,
      maxPower,
      avgSpeed,
      maxSpeed,
      avgHr,
      maxHr,
      timeInPowerZones: state.timeInPowerZones,
      workoutAdherence: state.currentMode === "ERG" ? getWorkoutPowerAdherence(workoutPowerSamples) : null,
    });

    if (activeRemoteRoomClient) {
      try {
        await activeRemoteRoomClient.emit("SESSION_SUMMARY", {
          duration,
          distance: finalDistance,
          avgSpeed,
          maxSpeed,
          avgPower,
          maxPower,
          avgHr,
          maxHr,
          ascent: state.totalAscent,
          calories: state.calories,
          kilojoules: Math.round(kilojuliosAcumulados),
          np,
          tss,
        });
      } catch (remoteError) {
        console.warn(
          "La sesión se guardó, pero no se pudo enviar el resumen al mando remoto:",
          remoteError,
        );
      }
    }
    disconnectRemoteRoom();

    // Ocultar elementos de la UI del entrenamiento
    document
      .getElementById("hud-top-bar")
      ?.style.setProperty("display", "none");
    document
      .getElementById("hud-bottom-left")
      ?.style.setProperty("display", "none");
    document
      .getElementById("hud-bottom-right-group")
      ?.style.setProperty("display", "none");
    document
      .getElementById("manual-mode-panel")
      ?.style.setProperty("display", "none");
    document
      .getElementById("virtual-trainer-panel")
      ?.style.setProperty("display", "none");
    document
      .getElementById("elevation-chart-cursor")
      ?.style.setProperty("display", "none");
    document
      .getElementById("ghost-banner")
      ?.style.setProperty("display", "none");

    // Si la sesión fue un test de rampa FTP, proponer actualizar el FTP del perfil
    if (rampFtpEstimate) {
      try {
        const currentFtp = state.currentUser?.ftp || 200;
        const msg =
          `¡Test de Rampa completado!\n\n` +
          `Potencia máxima alcanzada (MAP): ${rampFtpEstimate.mapWatts} W\n` +
          `Tu FTP actual: ${currentFtp} W\n` +
          `🚀 Nuevo FTP estimado: ${rampFtpEstimate.estimatedFtp} W\n\n` +
          `¿Actualizar tu perfil con el nuevo FTP?`;
        const updateFtp = await showConfirm(msg, "Actualizar FTP", "primary");
        if (updateFtp && state.currentUser) {
          const updatedUser = { ...state.currentUser, ftp: rampFtpEstimate.estimatedFtp };
          await DbManager.updateUser(updatedUser);
          state.currentUser = updatedUser;
          saveStateToLocalStorage();
          if (window._loadDashboardHeader) window._loadDashboardHeader(state);
          showToast(t("toast.ftpUpdated", { ftp: rampFtpEstimate.estimatedFtp }), "success");
        } else {
          showToast(t("toast.ftpKept"), "info");
        }
      } catch (ftpError) {
        console.warn("No se pudo actualizar el FTP tras el ramp test:", ftpError);
      }
    }

    navigateTo("summary");
    renderSummaryRoute(
      currentSession || {
        routePoints: state.currentMode === "ROUTE" ? state.routePoints : null,
        routeDistances: state.currentMode === "ROUTE" ? state.routeDistances : null,
        routeElevations: state.currentMode === "ROUTE" ? state.routeElevations : null,
      },
      finalDistance,
    );
  } catch (e) {
    disconnectRemoteRoom();
    setSessionSaveStatus("Error al guardar la sesión", "var(--accent-red)");
    console.error("Failed to close session", e);
    navigateTo("dashboard");
  }
}

// --- GPX ROUTE SIMULATION UPDATES ---
function updateRouteSimulation(currentDistKm) {
  if (state.currentMode !== "ROUTE" || state.routePoints.length === 0) return;

  // Find closest point indexes along distances array
  let index = state.routeDistances.findIndex((d) => d >= currentDistKm);
  if (index === -1) index = state.routeDistances.length - 1;
  index = Math.max(0, Math.min(state.routePoints.length - 1, index));

  if (index !== state.currentRouteIndex) {
      state.currentRouteIndex = index;
      const point = state.routePoints[index];

      // 1. Mover Marcador/Posición
      // ... (código existente de posición)

      // 2. Actualizar el gráfico "Prox 500m" y el desnivel
      refreshUpcomingPreview(currentDistKm);

      if (index < state.routePoints.length - 1) {
          const elevationDiffMeters = state.routeElevations[index + 1] - state.routeElevations[index];
          if (elevationDiffMeters > 0) {
              state.totalAscent += elevationDiffMeters;
              setElText("submetrics-ascent", `${Math.round(state.totalAscent)} m`);
              updateRouteProgressHud();
          }
      }
  }

  // 2. Sync elevation chart cursor (always for smooth movement)
  const totalDistKm =
    state.routeDistances[state.routeDistances.length - 1] || 0.1;
  window.ChartsManager.setElevationCursor(currentDistKm, totalDistKm);

    // Lógica para banner de alerta de distancia restante
    const remaining = (state.routeDistances[state.routeDistances.length - 1] - currentDistKm);
    const thresholds = [20, 10, 5, 4, 3, 2, 1];
    const trigger = thresholds.find(t => Math.abs(remaining - t) < 0.05);

    if (trigger && state.lastAlertedThreshold !== trigger) {
        state.lastAlertedThreshold = trigger;
        const banner = document.getElementById("route-alert-banner");
        if (banner) {
            banner.textContent = `¡Quedan ${trigger} km para el final!`;
            banner.style.display = "block";
            setTimeout(() => { banner.style.display = "none"; }, 3000);
        }
    }

    // Actualizar posición del usuario en el mapa según el motor
    const point = state.routePoints[state.currentRouteIndex];
    if (!point) return;
    if (state.map && typeof state.map.addSource === "function") {
        if (!isMapReady(state.map)) return;
        const posicionCiclistaActual = mapCamera.normalizeLngLat({
            lon: point.lon,
            lat: point.lat,
        });
        if (!posicionCiclistaActual) return;
        const puntoSiguienteData = state.routePoints[
            Math.min(state.currentRouteIndex + 5, state.routePoints.length - 1)
        ] || point;
        const posicionCiclistaSiguiente = mapCamera.normalizeLngLat({
            lon: puntoSiguienteData.lon,
            lat: puntoSiguienteData.lat,
        }) || posicionCiclistaActual;

        // Motor 3D (MapLibre)
        if (state.map && !state.map.getSource('user-location')) {
            state.map.addSource('user-location', {
                type: 'geojson',
                data: { type: 'Point', coordinates: posicionCiclistaActual },
            });
            state.map.addLayer({
                id: 'user-location',
                type: 'circle',
                source: 'user-location',
                paint: { 'circle-radius': 8, 'circle-color': '#4264fb', 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' }
            });
        } else {
            state.map.getSource('user-location').setData({
                type: 'Point',
                coordinates: posicionCiclistaActual,
            });
        }
        if (state.map.getLayer("user-location")) {
            state.map.setLayoutProperty(
                "user-location",
                "visibility",
                "visible",
            );
        }
        // Seguimiento suave de cámara y rotación según rumbo
        const center = posicionCiclistaActual;
        const options = {
          center,
          pitch: 60,
          essential: true,
          zoom: state.map && typeof state.map.getZoom === "function" ? state.map.getZoom() : undefined,
        };

        if (state.mapViewMode === "3D_FPV") {
            logFpvDebug("Actualizando desde telemetría", {
                routeIndex: state.currentRouteIndex,
                position: posicionCiclistaActual,
                nextPosition: posicionCiclistaSiguiente,
            });
            mapCamera.updateFpvCamera(
                posicionCiclistaActual,
                posicionCiclistaSiguiente,
                state.isMapFollowingRoute,
            );
            if (!mapCamera.isAnimationFrameActive()) mapCamera.startFpvCameraLoop();
        } else if (state.isMapFollowingRoute) {
            // Calcular el rumbo (bearing) del movimiento actual
            const dx = posicionCiclistaSiguiente[0] - posicionCiclistaActual[0];
            const dy = posicionCiclistaSiguiente[1] - posicionCiclistaActual[1];
            const bearing = (Math.atan2(dx, dy) * 180) / Math.PI;
            options.bearing = bearing;
        } else {
            // Resetear la orientación al Norte
            options.bearing = 0;
        }

        if (
            state.mapViewMode !== "3D_FPV" &&
            mapCamera.isValidLngLat(options.center) &&
            Number.isFinite(options.bearing)
        ) {
            try {
                state.map.flyTo(options);
            } catch (mapUpdateError) {
                console.error("Error controlado actualizando el mapa:", mapUpdateError);
            }
        }
    } else {
        // Motor 2D (Leaflet) - Actualizar marcador
        if (state.userMarker) {
            state.userMarker.setLatLng([point.lat, point.lon]);

            if (state.isMapFollowingRoute) {
                // Leaflet no tiene rotación nativa integrada de mapa de la misma manera que 3D,
                // pero podemos orientar el marcador o rotar el mapa si se usara un plugin.
                // Lo más estándar sin plugins pesados es ajustar la vista para seguir la dirección (Rumbo)
                // calculando un ángulo. Como mínimo, panteamos al marcador para mantenerlo centrado.
                state.map.panTo([point.lat, point.lon]);
            } else {
                // Modo Norte estándar (mantener centrado)
                state.map.panTo([point.lat, point.lon]);
            }
        }
    }
  }

function updateVirtualGearDisplay() {
  const gearLines = formatVirtualGearLines(state.virtualGear, state.virtualGearChainring, state.virtualGearCog);
  const gearNumEl = document.getElementById("metrics-gear-number");
  const gearRatioEl = document.getElementById("metrics-gear-ratio");
  if (gearNumEl) gearNumEl.textContent = gearLines.number;
  if (gearRatioEl) {
    gearRatioEl.textContent = gearLines.ratio;
    gearRatioEl.style.display = gearLines.ratio ? "" : "none";
  }
}

function updateVirtualGearVisibility() {
  const control = document.getElementById("virtual-gear-control");
  if (control) control.style.display = state.virtualGearsEnabled ? "flex" : "none";
}

// --- Tarjeta de marchas virtuales flotante y arrastrable ---
let vgDrag = { active: false, startX: 0, startY: 0, initialX: 0, initialY: 0 };
let vgEl = null;

function initVirtualGearControl() {
  vgEl = document.getElementById("virtual-gear-control");
  if (!vgEl) return;

  // Aplicar posición y estado minimizado guardados
  const { x, y, minimized } = state.virtualGearControl || { x: null, y: null, minimized: false };
  if (x !== null && y !== null) {
    vgEl.style.left = `${x}px`;
    vgEl.style.top = `${y}px`;
    vgEl.style.bottom = "auto";
    vgEl.style.transform = "none";
  }
  if (minimized) {
    vgEl.classList.add("is-minimized");
  }

  const minimizeBtn = document.getElementById("btn-virtual-gear-minimize");
  if (minimizeBtn) {
    minimizeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      toggleVirtualGearMinimize();
    });
    minimizeBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
    minimizeBtn.textContent = minimized ? "↥" : "─";
    minimizeBtn.title = minimized
      ? "Restaurar tarjeta de marchas"
      : "Minimizar tarjeta de marchas";
  }

  // Los botones internos no inician arrastre al hacer clic
  vgEl.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("pointerdown", (e) => e.stopPropagation());
  });

  vgEl.addEventListener("pointerdown", (e) => {
    if (vgEl.classList.contains("is-minimized")) return;
    if (e.target.closest("button")) return;
    startDrag(e, vgEl);
  });

  window.addEventListener("pointermove", onDragMove);
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);
}

function startDrag(e, el) {
  vgDrag.active = true;
  el.classList.add("is-dragging");
  const rect = el.getBoundingClientRect();
  vgDrag.startX = e.clientX;
  vgDrag.startY = e.clientY;
  vgDrag.initialX = rect.left;
  vgDrag.initialY = rect.top;
}

function onDragMove(e) {
  if (!vgDrag.active || !vgEl) return;
  e.preventDefault();
  const dx = e.clientX - vgDrag.startX;
  const dy = e.clientY - vgDrag.startY;
  let newX = vgDrag.initialX + dx;
  let newY = vgDrag.initialY + dy;

  // Límites: no salir de la pantalla
  const rect = vgEl.getBoundingClientRect();
  const maxX = window.innerWidth - rect.width;
  const maxY = window.innerHeight - rect.height;
  newX = Math.max(0, Math.min(maxX, newX));
  newY = Math.max(0, Math.min(maxY, newY));

  vgEl.style.left = `${newX}px`;
  vgEl.style.top = `${newY}px`;
  vgEl.style.bottom = "auto";
  vgEl.style.transform = "none";
}

function endDrag() {
  if (!vgDrag.active) return;
  vgDrag.active = false;
  if (vgEl) {
    vgEl.classList.remove("is-dragging");
    const rect = vgEl.getBoundingClientRect();
    state.virtualGearControl = state.virtualGearControl || {};
    state.virtualGearControl.x = Math.round(rect.left);
    state.virtualGearControl.y = Math.round(rect.top);
    saveStateToLocalStorage();
  }
}

function toggleVirtualGearMinimize() {
  if (!vgEl) return;
  const minimized = vgEl.classList.toggle("is-minimized");
  state.virtualGearControl = state.virtualGearControl || {};
  state.virtualGearControl.minimized = minimized;
  saveStateToLocalStorage();
  const btn = document.getElementById("btn-virtual-gear-minimize");
  if (btn) {
    btn.textContent = minimized ? "↥" : "─";
    btn.title = minimized
      ? "Restaurar tarjeta de marchas"
      : "Minimizar tarjeta de marchas";
  }
}

window.initVirtualGearControl = initVirtualGearControl;
window.toggleVirtualGearMinimize = toggleVirtualGearMinimize;

window.changeVirtualGear = changeVirtualGear;
window.updateVirtualGearDisplay = updateVirtualGearDisplay;
window.togglePause = togglePause;
let lastGearDisabledToastAt = 0;
function changeVirtualGear(delta) {
  if (!state.virtualGearsEnabled) {
    const now = Date.now();
    if (now - lastGearDisabledToastAt > 3000) {
      lastGearDisabledToastAt = now;
      showToast(
        t("toast.virtualGearsDisabled"),
        "warning"
      );
    }
    return;
  }
  const previousGear = state.virtualGear;
  const nextGear = clampVirtualGear(previousGear + delta);
  if (nextGear === previousGear) return;

  state.virtualGear = nextGear;
  if (isPhysicsDebugEnabled()) {
    console.log(
      `[Marcha] ${previousGear} -> ${nextGear} · desarrollo ${getVirtualGearRatio(nextGear).toFixed(2)} · factor ${calculateVirtualSpeedFactor(nextGear).toFixed(3)}`,
    );
  }
  const userKey = state.currentUser?.uuid || state.currentUser?.id;
  if (userKey) state.virtualGearByUser[userKey] = nextGear;
  saveStateToLocalStorage();
  updateVirtualGearDisplay();

  if (state.currentMode === "ROUTE" && state.isSessionActive) {
    if (!state.routeWarmupActive && !state.routeCooldownActive) {
      const routeDist = Math.max(0, state.totalDistance - (state.routeWarmupDistanceKm || 0));
      routeSimulation.setTargetSlope(routeDist);
    }
  }

  if (state.currentMode === "MANUAL" && state.isSessionActive) {
    // En modo manual la marcha virtual ajusta la resistencia sobre la pendiente base
    const resistanceSlope = getGearAdjustedSlope(state.manualBaseSlope, nextGear);
    state.currentSlope = resistanceSlope;
    applyTrainerSlope(resistanceSlope);
  }
}

function finishWarmup() {
  if (!state.routeWarmupActive) return;
  state.routeWarmupActive = false;
  state.routeWarmupDistanceKm = state.totalDistance;
  setElDisplay("workout-warmup-banner", "none");

  if (state.currentMode === "ROUTE") {
    routeSimulation.setTargetSlope(0);
    state.currentSlope = 0;
    state.realRouteSlope = 0;
    state.lastSlopeRampTime = Date.now();
    syncSlopeDisplayLabels();
  }
  showToast(t("workout.warmupFinished"), "success");
}
window.finishWarmup = finishWarmup;

/** Activa el enfriamiento llano (0%) al cruzar la meta de la ruta. */
function maybeStartCooldown(routeDistKm) {
  if (
    !state.routeCooldownEnabled ||
    state.routeCooldownStarted ||
    state.routeWarmupActive
  ) {
    return;
  }
  const totalKm =
    state.routeDistances.length > 0
      ? state.routeDistances[state.routeDistances.length - 1]
      : 0;
  if (totalKm <= 0 || routeDistKm < totalKm - 0.05) return;

  state.routeCooldownStarted = true;
  state.routeCooldownActive = true;
  state.routeCooldownRemainingSeconds =
    state.routeCooldownDurationSeconds || 300;
  state.targetSlope = 0;
  state.currentSlope = 0;
  state.realRouteSlope = 0;
  state.lastSlopeRampTime = Date.now();
  applyTrainerSlope(0);
  setElDisplay("workout-cooldown-banner", "flex");
  setElText(
    "cooldown-timer-text",
    `${String(Math.floor(state.routeCooldownRemainingSeconds / 60)).padStart(2, "0")}:${String(state.routeCooldownRemainingSeconds % 60).padStart(2, "0")} restantes`
  );
  syncSlopeDisplayLabels();
  showToast(
    t("workout.routeCompleted"),
    "info"
  );
}

/** Termina el enfriamiento (por tiempo o por el boton de omitir) y guarda la sesion. */
function finishCooldown() {
  if (!state.routeCooldownActive) return;
  state.routeCooldownActive = false;
  state.routeCooldownRemainingSeconds = 0;
  setElDisplay("workout-cooldown-banner", "none");
  state.targetSlope = 0;
  state.currentSlope = 0;
  state.realRouteSlope = 0;
  state.lastSlopeRampTime = Date.now();
  applyTrainerSlope(0);
  syncSlopeDisplayLabels();
  showToast(t("workout.cooldownCompleted"), "success");
  void stopSessionFlow({ skipConfirm: true });
}
window.finishCooldown = finishCooldown;
window.stopSessionFlow = stopSessionFlow;

function applyTrainerSlope(slope) {
  BleManager.setTrainerSlope(slope);
}

function syncSlopeDisplayLabels() {
  const formatted = `${state.currentSlope >= 0 ? "+" : ""}${state.currentSlope.toFixed(1)}%`;

  // Actualizar etiqueta en panel manual
  const manualLabel = document.getElementById("manual-slope-label");
  if (manualLabel) manualLabel.textContent = formatted;

  // Actualizar etiqueta de depuración/envío
  const sentLabel = document.getElementById("current-slope-sent-label");
  if (sentLabel) {
    sentLabel.textContent = `Rodillo: ${formatted}`;
  }

  // Actualizar etiqueta principal del HUD (metrics-slope)
  // Ahora el usuario ve exactamente lo que el rodillo está aplicando
  const slopeEl = document.getElementById("metrics-slope");
  const trainerSlopeValue = document.getElementById("metrics-trainer-slope");
  if (trainerSlopeValue) trainerSlopeValue.textContent = formatted;

  const routeSlopeValue = document.getElementById("metrics-route-slope");
  const routeDist = state.routeWarmupActive
    ? 0
    : Math.max(0, state.totalDistance - (state.routeWarmupDistanceKm || 0));
  const routeSlope =
    state.routeWarmupActive || state.routeCooldownActive
      ? 0
      : routeSimulation.getRouteSlopeAtDistance(routeDist);
  if (routeSlopeValue) {
    routeSlopeValue.textContent = state.routeWarmupActive
      ? "0.0% (Calent.)"
      : state.routeCooldownActive
        ? "0.0% (Enfr.)"
        : `${routeSlope >= 0 ? "+" : ""}${routeSlope.toFixed(1)}%`;
  }

  const slopeColor = (slope) => {
    if (slope < 0) return "#10b981";
    if (slope <= 3) return "#059669";
    if (slope <= 7) return "#f59e0b";
    if (slope <= 10) return "#f97316";
    if (slope <= 15) return "#ef4444";
    return "#7f1d1d";
  };
  const trainerReading = document.getElementById("trainer-slope-reading");
  const routeReading = document.getElementById("route-slope-reading");
  if (trainerReading) trainerReading.style.background = slopeColor(state.currentSlope);
  if (routeReading) routeReading.style.background = slopeColor(routeSlope);
  if (slopeEl) {
    slopeEl.style.display = state.currentMode === "ROUTE" ? "flex" : "none";
  }
}

function updateTrainerSlope(slope, immediate = false) {
  const coerced = routeSimulation.coerceSlope(slope);

  if (immediate || state.currentMode !== "ROUTE") {
    state.targetSlope = coerced;
    state.manualBaseSlope = coerced;
    // En manual se envia la pendiente compensada por la marcha virtual activa.
    state.currentSlope = state.currentMode === "MANUAL"
      ? getGearAdjustedSlope(coerced)
      : coerced;
    syncSlopeDisplayLabels();
    applyTrainerSlope(state.currentSlope);
    return;
  }

  state.targetSlope = coerced;
}

function stepSlopeRamp(now = Date.now()) {
  if (
    state.currentMode !== "ROUTE" ||
    !state.isSessionActive ||
    state.isPaused
  ) {
    if (state.isSessionActive) state.lastSlopeRampTime = now;
    return;
  }

  if (!state.lastSlopeRampTime) {
    state.lastSlopeRampTime = now;
    return;
  }

  const deltaSec = (now - state.lastSlopeRampTime) / 1000;
  // El timer de sesion es de 1 s: con 0.9 s la rampa se aplica en cada tick
  // (con 1.5 s se saltaba uno y se enviaban pasos dobles de 1%).
  if (deltaSec < 0.9) return;
  state.lastSlopeRampTime = now;

  const target = state.targetSlope;
  const current = state.currentSlope;
  const diff = target - current;

  if (Math.abs(diff) < 0.05) {
    if (Math.abs(diff) > 0) {
      state.currentSlope = target;
      syncSlopeDisplayLabels();
      applyTrainerSlope(target);
    }
    return;
  }

  const maxChange = MAX_SLOPE_CHANGE_PER_SEC * deltaSec;
  const newSlope =
    Math.abs(diff) <= maxChange
      ? target
      : current + Math.sign(diff) * maxChange;

  state.currentSlope = newSlope;
  syncSlopeDisplayLabels();
  applyTrainerSlope(newSlope);
}

function adjustManualPower(delta) {
  const newWatts = Math.max(50, state.targetWatts + delta * 10);
  console.log(`[Manual ERG] Ajustando potencia: ${state.targetWatts}W -> ${newWatts}W`);
  BleManager.setTargetPower(newWatts);
  state.targetWatts = newWatts;
  setElText("manual-slope-label", `${newWatts} W`);
}

function adjustManualSlope(delta) {
  // Los botones ajustan la pendiente base del terreno; la marcha se aplica al enviar.
  const newSlope = state.manualBaseSlope + delta;
  console.log(`[Manual Slope] Ajustando manualmente: ${state.manualBaseSlope} -> ${newSlope}`);
  updateTrainerSlope(newSlope, true);
}

function applySlopeTrendStyle(slope, slopeLabel, arrowLabel) {
  if (!slopeLabel || !arrowLabel) return;

  slopeLabel.textContent = `${slope >= 0 ? "+" : ""}${slope.toFixed(1)}%`;

  if (slope > 1.0) {
    arrowLabel.textContent = "🔺";
    slopeLabel.style.color = "#ef4444";
  } else if (slope > 0.2) {
    arrowLabel.textContent = "↗️";
    slopeLabel.style.color = "#f97316";
  } else if (slope < -1.0) {
    arrowLabel.textContent = "🔻";
    slopeLabel.style.color = "#10b981";
  } else if (slope < -0.2) {
    arrowLabel.textContent = "↘️";
    slopeLabel.style.color = "#10b981";
  } else {
    arrowLabel.textContent = "➡️";
    slopeLabel.style.color = "#9ca3af";
  }
}

function refreshUpcomingPreview(currentDistKm = null) {
  const distKm =
    currentDistKm !== null
      ? currentDistKm
      : state.routeDistances[state.currentRouteIndex] || 0;

  const preview = routeSimulation.getUpcoming(500, distKm);
  if (!preview) return;

  const slope = preview.avgSlope;
  const upcomingSlopeLabel = document.getElementById("upcoming-slope-label");
  if (upcomingSlopeLabel) {
    upcomingSlopeLabel.textContent =
      `⛰️ ${slope >= 0 ? "+" : ""}${slope.toFixed(1)}%`;
  }

  window.ChartsManager.updateUpcomingChart(
    preview.distances,
    preview.elevations,
    slope,
  );
}

// Distancia aproximada (km) entre dos coordenadas (fórmula del haversine simplificada).
function distanceBetweenCoordsKm(lat1, lon1, lat2, lon2) {
  const toRad = (x) => (x * Math.PI) / 180;
  const R = 6371; // radio de la Tierra en km
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// --- GHOST RIDER GAP AND METRICS UPDATE ---
function updateGhostProgress() {
  if (
    !state.ghostPoints ||
    state.ghostPoints.length === 0 ||
    !state.isSessionActive ||
    state.isPaused
  )
    return;

  const currentElapsedMillis = state.elapsedSeconds * 1000;
  const currentDist = state.totalDistance;

  // Find closest point by distance in ghost rider list
  let closest = state.ghostPoints[0];
  let minDist = Math.abs(closest.distance - currentDist);

  for (let i = 1; i < state.ghostPoints.length; i++) {
    const d = Math.abs(state.ghostPoints[i].distance - currentDist);
    if (d < minDist) {
      minDist = d;
      closest = state.ghostPoints[i];
    }
  }

  if (closest && closest.latitude !== null && closest.longitude !== null) {
    // No pintar el fantasma si está demasiado lejos de la posición actual
    // del usuario (coordenadas corruptas de una sesión antigua).
    const currentPoint = state.routePoints?.[state.currentRouteIndex];
    if (currentPoint) {
      const distKm = distanceBetweenCoordsKm(
        Number(currentPoint.lat),
        Number(currentPoint.lon),
        Number(closest.latitude),
        Number(closest.longitude),
      );
      if (!Number.isFinite(distKm) || distKm > 2) {
        // Ocultar capa del fantasma si estaba pintada
        if (state.map && typeof state.map.getSource === "function") {
          const src = state.map.getSource("ghost-location");
          if (src) {
            try {
              state.map.getLayer("ghost-location")?.setVisibility("none");
            } catch {}
          }
        } else if (state.ghostMarker) {
          try { state.ghostMarker.setLatLng([0, 0]); } catch {}
        }
        return;
      }
    }

    // Draw/Move ghost marker
    if (state.map) {
      if (typeof state.map.addSource === "function") {
        if (!isMapReady(state.map)) {
          return;
        }
        const ghostCoordinates = [Number(closest.longitude), Number(closest.latitude)];
        if (!mapCamera.isValidLngLat(ghostCoordinates)) return;

        const ghostData = {
          type: "Feature",
          geometry: { type: "Point", coordinates: ghostCoordinates },
          properties: {},
        };
        if (!state.map.getSource("ghost-location")) {
          state.map.addSource("ghost-location", {
            type: "geojson",
            data: ghostData,
          });
          state.map.addLayer({
            id: "ghost-location",
            type: "circle",
            source: "ghost-location",
            paint: {
              "circle-radius": 7,
              "circle-color": "#39ff88",
              "circle-stroke-width": 2,
              "circle-stroke-color": "#123d28",
            },
          });
        } else {
          state.map.getSource("ghost-location").setData(ghostData);
        }
      } else if (!state.ghostMarker) {
        // Create green neon icon or marker for rival ghost in Leaflet.
        const ghostIcon = L.divIcon({
          className: "custom-ghost-marker",
          html: '<div class="ghost-marker-core"></div>',
          iconSize: [12, 12],
        });
        state.ghostMarker = L.marker([closest.latitude, closest.longitude], {
          icon: ghostIcon,
        }).addTo(state.map);
      } else {
        state.ghostMarker.setLatLng([closest.latitude, closest.longitude]);
      }
    }

    // Compute Time Gap
    const ghostElapsedMillis = closest.timestamp - state.ghostStartTime;
    const gapSeconds = Math.round(
      (ghostElapsedMillis - currentElapsedMillis) / 1000,
    );

    state.ghostTimeGap = gapSeconds;

    const prefix = gapSeconds >= 0 ? "-" : "+"; // (-) means user is ahead, (+) means behind
    const absSeconds = Math.abs(gapSeconds);
    const m = Math.floor(absSeconds / 60);
    const s = absSeconds % 60;

    const formatted = `${prefix}${m}:${String(s).padStart(2, "0")}`;
    const valueLabel = document.getElementById("ghost-time-gap");
    valueLabel.textContent = formatted;

    if (gapSeconds >= 0) {
      valueLabel.className = "ghost-value ahead";
    } else {
      valueLabel.className = "ghost-value behind";
    }
  }
}

function createOrientationToggleButton() {
    console.log("Configurando funcionalidad del botón de orientación...");
    const btn = document.getElementById("btn-orient-toggle");
    if (!btn) {
        console.warn("No se encontró el botón btn-orient-toggle en el DOM.");
        return;
    }

    // Inicializar texto según estado actual
    btn.textContent = state.isMapFollowingRoute ? t("hudRouteArrow") : t("hudNorthArrow");

    // Solo añadimos el evento de clic y la actualización del estado
    btn.onclick = () => {
        state.isMapFollowingRoute = !state.isMapFollowingRoute;
        btn.textContent = state.isMapFollowingRoute ? t("hudRouteArrow") : t("hudNorthArrow");
    };
}

window.toggleMapEngine = async function(btn) {
    console.log("¡Clic recibido en toggleMapEngine!");
    mapCamera.stopFpvCameraLoop();
    const container = document.getElementById("workout-map");
    const currentMode = state.mapViewMode || (state.mapType === "leaflet" ? "2D" : "3D_AEREO");
    const nextMode = MAP_VIEW_MODES[(MAP_VIEW_MODES.indexOf(currentMode) + 1) % MAP_VIEW_MODES.length];
    state.mapViewMode = nextMode;
    state.mapType = nextMode === "2D" ? "leaflet" : "maplibre";
    if (nextMode === "3D_FPV") {
        state.isMapFollowingRoute = true;
    }
    saveStateToLocalStorage();

    if (nextMode === "2D") {
        console.log("Cambiando a motor Leaflet 2D...");
        if (state.map) {
            state.map.remove();
            state.map = null;
        }
        mapReadyInstance = null;
        container.className = "workout-map-fullscreen";
        container.style.height = "100%";
        container.style.width = "100%";

        btn.textContent = mapCamera.getMapViewLabel(nextMode);
        initLeafletMap();
        drawRouteOnMap();

        // Re-configurar botón de orientación para 2D Leaflet
        createOrientationToggleButton();
    }
    else {
        console.log(`Cambiando a motor MapLibre ${nextMode}...`);
        if (!MAPTILER_API_KEY) {
            showToast(t("toast.map3dNotConfigured"), "warning");
            return;
        }

        if (state.map) {
            state.map.remove();
            state.map = null;
        }
        mapReadyInstance = null;
        btn.textContent = mapCamera.getMapViewLabel(nextMode);

        container.className = "workout-map-fullscreen";
        container.style.height = "100%";
        container.style.width = "100%";

        try {
            await ensureMapLibre();
            const mapSdk = getMapSdk();
            if (!mapSdk?.Map) {
                throw new Error("El SDK 3D no está disponible.");
            }

            state.map = new mapSdk.Map({
                container: 'workout-map',
                style: `https://api.maptiler.com/maps/streets-v2/style.json?key=${MAPTILER_API_KEY}`,
                center: state.routePoints.length > 0 ? [state.routePoints[0].lon, state.routePoints[0].lat] : [-1.9297, 43.3178],
                zoom: 14,
                pitch: nextMode === "3D_FPV" ? 82 : 60,
                maxPitch: 85,
                antialias: true
            });
            const mapInstance = state.map;

            // Añadir controles de navegación (Zoom y Brújula)
            state.map.addControl(new mapSdk.NavigationControl({
                showCompass: true,
                showZoom: true
            }), 'top-right');

            state.map.on("load", () => {
                if (state.map !== mapInstance) return;
                mapReadyInstance = mapInstance;
                console.log(`Mapa ${nextMode} cargado correctamente.`);
                logFpvDebug("Mapa cargado", {
                    mode: nextMode,
                    routePoints: state.routePoints.length,
                    currentRouteIndex: state.currentRouteIndex,
                    hasFreeCamera:
                        typeof state.map.getFreeCameraOptions === "function" &&
                        typeof state.map.setFreeCameraOptions === "function",
                    sdk: getMapSdk()?.version || "desconocido",
                });
                if (typeof state.map.setFog === "function") {
                    state.map.setFog({
                        range: [0.5, 10],
                        color: "#ffffff",
                        "horizon-blend": 0.1,
                    });
                }
                state.map.setMaxPitch(85);
                if (nextMode === "3D_FPV") state.map.setPitch(85);
                if (nextMode === "3D_FPV" && !state.map.getSource("terrain")) {
                    state.map.addSource("terrain", {
                        type: "raster-dem",
                        url: `https://api.maptiler.com/tiles/terrain-rgb-v2/tiles.json?key=${MAPTILER_API_KEY}`,
                        tileSize: 256,
                        encoding: "mapbox",
                    });
                    state.map.setTerrain({ source: "terrain", exaggeration: 1 });
                }
                state.map.resize();
                requestAnimationFrame(positionMapNavigationControls);
                drawRouteOnMap();

                // Ocultar el punto azul nativo de GPS y añadir indicador desplazado a la izquierda
                try {
                    // 1. Ocultar el punto azul por defecto (símbolo "point" de la capa locate)
                    if (state.map.getLayer('point')) {
                        state.map.setLayoutProperty('point', 'visibility', 'none');
                    }
                    if (state.map.getLayer('compass')) {
                        state.map.setLayoutProperty('compass', 'visibility', 'none');
                    }

                    // 2. Añadir una fuente y capa con un círculo desplazado a 1/3 de ancho desde la izquierda
                    //    Usamos coordenadas aproximadas que sitúan el marcador a la izquierda del centro
                    //    en un mapa zoom 14 centr en el punto de partida.
                    const leftShiftCoord = [state.routePoints.length > 0 
                        ? state.routePoints[0].lon - 0.01 
                        : -1.93,
                        state.routePoints.length > 0 
                        ? state.routePoints[0].lat 
                        : 43.32];

                    if (!state.map.getSource('custom-cyclist')) {
                        state.map.addSource('custom-cyclist', {
                            'type': 'geojson',
                            'data': {
                                'type': 'FeatureCollection',
                                'features': [{
                                    'type': 'Feature',
                                    'properties': { },
                                    'geometry': {
                                        'type': 'Point',
                                        'coordinates': leftShiftCoord
                                    }
                                }]
                            }
                        });
                    }

                    if (!state.map.getLayer('custom-cyclist')) {
                        state.map.addLayer({
                            'id': 'custom-cyclist',
                            'type': 'circle',
                            'source': 'custom-cyclist',
                            'paint': {
                                'circle-color': '#3b82f6',
                                'circle-radius': 10,
                                'circle-stroke-color': '#ffffff',
                                'circle-stroke-width': 3
                            }
                        });
                    }

                    // Actualizar la posición cada vez que el mapa se mueve para mantenerlo desplazado a la izquierda
                    state.map.on('move', () => {
                        const center = state.map.getCenter();
                        // Mover la fuente al centro-izquierda (aprox 1/3 desde el borde izquierdo)
                        const adjustedLng = center.lng - 0.015; // ajustar según zoom/visibilidad
                        state.map.getSource('custom-cyclist').setData({
                            'type': 'FeatureCollection',
                            'features': [{
                                'type': 'Feature',
                                'properties': { },
                                'geometry': {
                                    'type': 'Point',
                                    'coordinates': [adjustedLng, center.lat]
                                }
                            }]
                        });
                    });
                } catch (e) {
                    console.warn('No se pudieron personalizar los indicadores del mapa:', e);
                }

                // Re-configurar botón de orientación para 3D MapLibre
                createOrientationToggleButton();
                if (nextMode === "3D_FPV" && state.routePoints.length > 0) {
                    const point = state.routePoints[state.currentRouteIndex];
                    const nextPoint = state.routePoints[Math.min(state.currentRouteIndex + 1, state.routePoints.length - 1)];
                    mapCamera.updateFpvCamera(
                        [point.lon, point.lat],
                        [nextPoint.lon, nextPoint.lat],
                        state.isMapFollowingRoute,
                    );
                    mapCamera.startFpvCameraLoop();
                }
            });

            let mapErrorAlertShown = false;
            const reportedMapErrors = new Set();
            state.map.on("error", (e) => {
                const mapError = e?.error;
                const status = e?.error?.status;
                if (!mapErrorAlertShown && (status === 401 || status === 403)) {
                    mapErrorAlertShown = true;
                    showToast(t("toast.mapAuthError"), "error");
                }
                const errorMessage = mapError?.message || String(mapError || "");
                if (errorMessage && !reportedMapErrors.has(errorMessage)) {
                    reportedMapErrors.add(errorMessage);
                    console.warn("MapLibre notificó un recurso no disponible:", errorMessage);
                }
            });
        } catch (err) {
            console.error("Error inicialización MapLibre:", err);
            state.mapViewMode = "3D_AEREO";
            state.mapType = "maplibre";
            btn.textContent = mapCamera.getMapViewLabel(state.mapViewMode);
        }
    }
};

async function handleSessionExport() {
  if (!state.currentSessionId && !state.lastSavedSessionId) return;
  const sId = state.lastSavedSessionId || state.currentSessionId;

  try {
    const session = await DbManager.getSessionById(sId);
    const data = await DbManager.getSensorDataForSession(sId);

    if (session && data.length > 0) {
      const uName = state.currentUser ? state.currentUser.name : "Usuario";
      if (!session.gpxPath) {
        showToast(t("toast.exportManualNoRoute"), "info");
        return;
      }
      if (!GpxManager.exportSession(session, data, uName)) {
        showToast(t("toast.exportNoValidRoute"), "warning");
      }
    } else {
      showToast(t("toast.exportNoTelemetryError"), "error");
    }
  } catch (e) {
    console.error(e);
  }
}
window.handleSessionExport = handleSessionExport;

async function handleSessionFitExport() {
  if (!state.currentSessionId && !state.lastSavedSessionId) return;
  const sessionId = state.lastSavedSessionId || state.currentSessionId;

  try {
    const session = await DbManager.getSessionById(sessionId);
    const data = await DbManager.getSensorDataForSession(sessionId);

    if (!session || data.length === 0) {
      showToast(t("toast.exportNoTelemetryError"), "error");
      return;
    }

    const userName = state.currentUser ? state.currentUser.name : "Usuario";
    if (!GpxManager.exportSessionFit(session, data, userName)) {
      showToast(t("toast.exportFitFailed"), "error");
    }
  } catch (error) {
    console.error("Error exportando FIT de la sesión:", error);
    showToast(t("toast.exportFitFailed"), "error");
  }
}
window.handleSessionFitExport = handleSessionFitExport;

async function handleSessionCsvExport() {
  if (!state.currentSessionId && !state.lastSavedSessionId) return;
  const sessionId = state.lastSavedSessionId || state.currentSessionId;

  try {
    const session = await DbManager.getSessionById(sessionId);
    const data = await DbManager.getSensorDataForSession(sessionId);

    if (!session || data.length === 0) {
      showToast(t("toast.exportNoTelemetryError"), "error");
      return;
    }

    const userName = state.currentUser ? state.currentUser.name : "Usuario";
    if (!GpxManager.exportSessionCsv(session, data, userName)) {
      showToast(t("toast.exportCsvFailed"), "error");
    }
  } catch (error) {
    console.error("Error exportando CSV de la sesión:", error);
    showToast(t("toast.exportCsvFailed"), "error");
  }
}
window.handleSessionCsvExport = handleSessionCsvExport;


// --- HISTORY AND STATISTICS SCREENS --- (migrado a js/core/history.js)
// loadHistoryList, deleteHistorySession, openHistoricalSessionSummary,
// checkPendingSessions, downloadSpecificHistoryCsv, downloadSpecificHistoryFit,
// repeatRouteFromHistory, loadProgressStats, renderTrainingCalendar,
// changeTrainingCalendarMonth, selectTrainingCalendarDate, goToTrainingCalendarToday


window.changeFpvZoom = mapCamera.changeZoom;

// Puentes usados por las acciones configurables de los Zwift Click.
window.rotateMapView = (delta) => mapCamera.rotateView(delta);
window.cycleMapEngineFromZwift = () => {
  const btn = document.getElementById("btn-toggle-3d");
  if (btn && typeof window.toggleMapEngine === "function") {
    void window.toggleMapEngine(btn);
  }
};
window.toggleMapOrientation = () => {
  const btn = document.getElementById("btn-orient-toggle");
  if (btn) {
    // Reutiliza el manejador real (app.js o mapEngine.js) para no duplicar lógica.
    btn.click();
    return;
  }
  state.isMapFollowingRoute = !state.isMapFollowingRoute;
};

function adjustRadioVolume(delta) {
  const current = Number(audioPlayer.getState().volume) || 0;
  audioPlayer.setVolume(Math.max(0, Math.min(1, current + delta)));
}

window.radioTogglePlay = () => audioPlayer.togglePlay();
window.radioToggleMute = () => {
  const current = Number(audioPlayer.getState().volume) || 0;
  if (current > 0) {
    window.__remoteMutedPrevVolume = current;
    audioPlayer.setVolume(0);
  } else {
    const previous = Number(window.__remoteMutedPrevVolume);
    audioPlayer.setVolume(Number.isFinite(previous) && previous > 0 ? previous : 0.8);
  }
};
window.radioNext = () => audioPlayer.stepCurrent(1);
window.radioPrev = () => audioPlayer.stepCurrent(-1);
window.radioVolumeUp = () => adjustRadioVolume(0.05);
window.radioVolumeDown = () => adjustRadioVolume(-0.05);

window.addEventListener("keydown", (event) => {
  if (event.key === "+") {
    mapCamera.changeZoom(1);
  } else if (event.key === "-") {
    mapCamera.changeZoom(-1);
  }
});

