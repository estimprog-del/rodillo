/* state.js - Gestión del estado de la aplicación */

import {
  DEFAULT_VIRTUAL_GEAR,
  clampVirtualGear,
} from "./virtualGears.js";

export const state = {
  currentUser: null,
  currentSessionId: null,
  lastSavedSessionId: null,
  summaryReturnScreen: "dashboard",
  connectionsReturnScreen: "dashboard",
  helpReturnScreen: "dashboard",
  currentMode: "ROUTE", // 'ROUTE' | 'MANUAL' | 'TRADITIONAL' | 'WORKOUT'
  currentWorkout: null,
  isMapFollowingRoute: false,
  telemetryBuffer: [],

  isSessionActive: false,
  isPaused: false,
  isAutoPaused: false,
  sessionStartTime: 0,
  elapsedSeconds: 0,
  timerInterval: null,

  currentPower: 0,
  powerBuffer: [],
  power3s: 0,
  currentHr: 0,
  currentCadence: 0,
  currentSpeed: 0.0,
  currentSlope: 0.0,
  targetSlope: 0.0,
  lastSlopeRampTime: 0,
  totalDistance: 0.0,
  totalAscent: 0.0,
  calories: 0,
  kilojoules: 0,

  powerHistory: [],
  hrHistory: [],
  speedHistory: [],
  elevationHistory: [],
  lastSpeedUpdateTime: 0,
  lastWheelRevolutionTime: 0,
  lastMovementTime: 0,

  timeInPowerZones: [0, 0, 0, 0, 0, 0],

  routePoints: [],
  routeElevations: [],
  routeDistances: [],
  routeTotalAscent: 0,
  routeAscentProfile: [],
  currentRouteIndex: 0,
  routeLoadedFromHistory: false,
  routeSelectedFromLibrary: false,
  routeSegmentOffsetKm: 0,
  routeOriginalTotalKm: null,
  routeWarmupEnabled: false,
  routeWarmupDurationSeconds: 300,
  routeWarmupActive: false,
  routeWarmupRemainingSeconds: 0,
  routeWarmupDistanceKm: 0,
  routeCooldownEnabled: false,
  routeCooldownDurationSeconds: 300,
  routeCooldownActive: false,
  routeCooldownRemainingSeconds: 0,
  routeCooldownStarted: false,
  routeName: "",
  ghostPoints: [],
  map: null,
  clockInterval: null,
  realismFactor: 1.0,
  mapType: 'maplibre',
  mapViewMode: '3D_AEREO',
  mapInitialOrientation: 'NORTE',
  fpvZoomLevel: 20,
  fpvZoomByUser: {},
  workoutLayout: 'auto',
  workoutPriorityMetric: "heartRate",
  workoutLayouts: {},
  workoutPanels: { virtual: true, progress: true, elevation: true, upcoming: true, remote: true, routeOverview: true },
  workoutPanelsByUser: {},
  fullscreenPreference: false,
  fullscreenByUser: {},
  fullscreenFilePickerActive: false,
  fontScale: 1.0,
  sensorSmoothing: 3000,
  powerZones: [55, 75, 88, 95, 106],
  countdownDuration: 3,
  startOnMovement: false,
  sessionSafetyNoticeEnabled: true,
  ghostEnabled: true,
  manualMode: 'SLOPE',
  targetWatts: 150,
  virtualGear: DEFAULT_VIRTUAL_GEAR,
  virtualGearByUser: {},
  virtualGearsEnabled: true,
  initialVirtualGear: DEFAULT_VIRTUAL_GEAR,
  virtualGearChainring: null,
  virtualGearCog: null,
  virtualGearSetupByUser: {},
  routeOptionsByUser: {},
  virtualGearControl: { x: null, y: null, minimized: false },
  virtualSlopeMin: -15,
  virtualSlopeMax: 20,
  descentSimThreshold: -3,
  realRouteSlope: 0.0, // Pendiente real del terreno (sin ajuste de marcha virtual)
  manualBaseSlope: 0.0, // Pendiente base manual (modo MANUAL) antes de ajustes de marcha
  autoBackupOnSessionEnd: true,
  googleAutoSync: true,
  zwiftClickMapping: null,
  zwiftClickMappingByUser: {},
  favoriteRoutes: [],
};

export function saveStateToLocalStorage() {
  const userKey = state.currentUser?.uuid || state.currentUser?.id;
  if (userKey) {
    state.workoutLayouts[userKey] = state.workoutLayout;
    state.workoutPanelsByUser[userKey] = state.workoutPanels;
    state.fullscreenByUser[userKey] = state.fullscreenPreference;
    state.fpvZoomByUser[userKey] = state.fpvZoomLevel;
  }

  // `currentUser` no se persiste aquí: el perfil activo vive en IndexedDB y se
  // resuelve con `rodilloint_userId` (evita dos fuentes de verdad del peso/FTP).
  const persistableState = {
    currentMode: state.currentMode,
    realismFactor: state.realismFactor,
    mapType: state.mapType,
    mapViewMode: state.mapViewMode,
    mapInitialOrientation: state.mapInitialOrientation,
    fpvZoomLevel: state.fpvZoomLevel,
    fpvZoomByUser: state.fpvZoomByUser,
    workoutLayout: state.workoutLayout,
    workoutPriorityMetric: state.workoutPriorityMetric,
    workoutLayouts: state.workoutLayouts,
    workoutPanelsByUser: state.workoutPanelsByUser,
    fullscreenByUser: state.fullscreenByUser,
    fontScale: state.fontScale,
    sensorSmoothing: state.sensorSmoothing,
    powerZones: state.powerZones,
    countdownDuration: state.countdownDuration,
    startOnMovement: state.startOnMovement,
    sessionSafetyNoticeEnabled: state.sessionSafetyNoticeEnabled,
    ghostEnabled: state.ghostEnabled,
    manualMode: state.manualMode,
    targetWatts: state.targetWatts,
    virtualGearByUser: state.virtualGearByUser,
    virtualGearsEnabled: state.virtualGearsEnabled,
    initialVirtualGear: state.initialVirtualGear,
    virtualGearChainring: state.virtualGearChainring,
    virtualGearCog: state.virtualGearCog,
    virtualGearSetupByUser: state.virtualGearSetupByUser,
    routeOptionsByUser: state.routeOptionsByUser,
    virtualGearControl: state.virtualGearControl,
    virtualSlopeMin: state.virtualSlopeMin,
    virtualSlopeMax: state.virtualSlopeMax,
    descentSimThreshold: state.descentSimThreshold,
    realRouteSlope: state.realRouteSlope,
    manualBaseSlope: state.manualBaseSlope,
    autoBackupOnSessionEnd: state.autoBackupOnSessionEnd,
    googleAutoSync: state.googleAutoSync,
    zwiftClickMapping: state.zwiftClickMapping,
    zwiftClickMappingByUser: state.zwiftClickMappingByUser,
    favoriteRoutes: state.favoriteRoutes,
    routeWarmupEnabled: state.routeWarmupEnabled,
    routeCooldownEnabled: state.routeCooldownEnabled,
  };
  localStorage.setItem("rodilloint_state", JSON.stringify(persistableState));
  try { window.dispatchEvent(new CustomEvent("rodilloint:data-changed")); } catch (e) {}
}

export function loadStateFromLocalStorage() {
  const saved = localStorage.getItem("rodilloint_state");
  if (saved) {
    let parsed;
    try {
      parsed = JSON.parse(saved);
    } catch (error) {
      console.error("Estado local corrupto, se ignora:", error);
      localStorage.removeItem("rodilloint_state");
      return;
    }
    if (!parsed || typeof parsed !== "object") {
      localStorage.removeItem("rodilloint_state");
      return;
    }
    // Compatibilidad: los estados antiguos podían incluir `currentUser`;
    // se ignora a propósito y se resuelve desde IndexedDB al arrancar.
    state.currentMode = parsed.currentMode;
    state.realismFactor = parsed.realismFactor || 1.0;
    state.mapType = parsed.mapType || 'maplibre';
    state.mapViewMode = ['2D', '3D_AEREO', '3D_FPV'].includes(parsed.mapViewMode)
      ? parsed.mapViewMode
      : state.mapType === 'leaflet' ? '2D' : '3D_AEREO';
    state.mapInitialOrientation = ['NORTE', 'RUTA'].includes(parsed.mapInitialOrientation)
      ? parsed.mapInitialOrientation
      : 'NORTE';
    state.fpvZoomByUser = parsed.fpvZoomByUser || {};
    const savedFpvZoom = Number(parsed.fpvZoomLevel);
    state.fpvZoomLevel = Number.isFinite(savedFpvZoom)
      ? Math.max(12, Math.min(24, savedFpvZoom))
      : 20;
    state.workoutLayout = parsed.workoutLayout || 'auto';
    state.workoutPriorityMetric = ["cadence", "heartRate"].includes(
      parsed.workoutPriorityMetric,
    )
      ? parsed.workoutPriorityMetric
      : "heartRate";
    state.workoutLayouts = parsed.workoutLayouts || {};
    state.workoutPanelsByUser = parsed.workoutPanelsByUser || {};
    state.fullscreenByUser = parsed.fullscreenByUser || {};
    const userKey = state.currentUser?.uuid || state.currentUser?.id;
    if (userKey && Number.isFinite(Number(state.fpvZoomByUser[userKey]))) {
      state.fpvZoomLevel = Math.max(
        12,
        Math.min(24, Number(state.fpvZoomByUser[userKey])),
      );
    }
    if (userKey && state.workoutLayouts[userKey]) {
      state.workoutLayout = state.workoutLayouts[userKey];
    }
    if (userKey && state.workoutPanelsByUser[userKey]) {
      state.workoutPanels = {
        ...state.workoutPanels,
        ...state.workoutPanelsByUser[userKey],
      };
    }
    state.fullscreenPreference = userKey
      ? state.fullscreenByUser[userKey] === true
      : false;
    state.fontScale = parsed.fontScale || 1.0;
    state.sensorSmoothing = parsed.sensorSmoothing || 3000;
    const defaultPowerZones = [55, 75, 88, 95, 106];
    state.powerZones = Array.isArray(parsed.powerZones) &&
      parsed.powerZones.length === defaultPowerZones.length &&
      parsed.powerZones.every((value) => Number.isFinite(Number(value)))
      ? parsed.powerZones.map(Number)
      : defaultPowerZones;
    state.countdownDuration = parsed.countdownDuration || 3;
    state.startOnMovement = parsed.startOnMovement !== undefined ? parsed.startOnMovement : false;
    state.sessionSafetyNoticeEnabled = parsed.sessionSafetyNoticeEnabled !== false;
    state.ghostEnabled = parsed.ghostEnabled !== false;
    state.manualMode = parsed.manualMode || 'SLOPE';
    state.targetWatts = parsed.targetWatts || 150;
    state.virtualGearByUser = parsed.virtualGearByUser || {};
    state.virtualGearsEnabled = parsed.virtualGearsEnabled !== false;
    state.initialVirtualGear = Number.isFinite(Number(parsed.initialVirtualGear))
      ? clampVirtualGear(parsed.initialVirtualGear)
      : DEFAULT_VIRTUAL_GEAR;
    const chainring = Number(parsed.virtualGearChainring);
    const cog = Number(parsed.virtualGearCog);
    state.virtualGearChainring = Number.isFinite(chainring) && chainring >= 20 && chainring <= 60 ? Math.round(chainring) : null;
    state.virtualGearCog = Number.isFinite(cog) && cog >= 10 && cog <= 24 ? Math.round(cog) : null;
    state.virtualGearSetupByUser =
      parsed.virtualGearSetupByUser && typeof parsed.virtualGearSetupByUser === "object"
        ? parsed.virtualGearSetupByUser
        : {};
    state.routeOptionsByUser =
      parsed.routeOptionsByUser && typeof parsed.routeOptionsByUser === "object"
        ? parsed.routeOptionsByUser
        : {};
    const savedControl = parsed.virtualGearControl;
    if (savedControl && typeof savedControl === "object") {
      state.virtualGearControl = {
        x: Number.isFinite(Number(savedControl.x)) ? Number(savedControl.x) : null,
        y: Number.isFinite(Number(savedControl.y)) ? Number(savedControl.y) : null,
        minimized: savedControl.minimized === true,
      };
    } else {
      state.virtualGearControl = { x: null, y: null, minimized: false };
    }
    state.virtualGear = userKey && state.virtualGearByUser[userKey]
      ? clampVirtualGear(state.virtualGearByUser[userKey])
      : DEFAULT_VIRTUAL_GEAR;
    state.virtualSlopeMin = Number.isFinite(Number(parsed.virtualSlopeMin))
      ? Math.max(-15, Math.min(20, Number(parsed.virtualSlopeMin)))
      : -15;
    state.virtualSlopeMax = Number.isFinite(Number(parsed.virtualSlopeMax))
      ? Math.max(-15, Math.min(20, Number(parsed.virtualSlopeMax)))
      : 20;
    state.descentSimThreshold = Number.isFinite(Number(parsed.descentSimThreshold))
      ? Math.max(-15, Math.min(-1, Number(parsed.descentSimThreshold)))
      : -3;
    state.realRouteSlope = Number.isFinite(Number(parsed.realRouteSlope))
      ? Number(parsed.realRouteSlope)
      : 0;
    state.manualBaseSlope = Number.isFinite(Number(parsed.manualBaseSlope))
      ? Number(parsed.manualBaseSlope)
      : 0;
    state.autoBackupOnSessionEnd = parsed.autoBackupOnSessionEnd !== false;
    state.googleAutoSync = parsed.googleAutoSync !== false;
    state.zwiftClickMapping = parsed.zwiftClickMapping || null;
    state.zwiftClickMappingByUser =
      parsed.zwiftClickMappingByUser && typeof parsed.zwiftClickMappingByUser === "object"
        ? parsed.zwiftClickMappingByUser
        : {};
    state.favoriteRoutes = Array.isArray(parsed.favoriteRoutes)
      ? parsed.favoriteRoutes.filter((route) => typeof route === "string")
      : [];
    state.routeWarmupEnabled = parsed.routeWarmupEnabled === true;
    state.routeCooldownEnabled = parsed.routeCooldownEnabled === true;
    if (state.virtualSlopeMin >= state.virtualSlopeMax) {
      state.virtualSlopeMin = -15;
      state.virtualSlopeMax = 20;
    }
  }
}

// Lee un ajuste guardado por usuario aceptando la clave uuid o el id numérico
// (los backups antiguos podían guardar con id y los nuevos con uuid).
function getPerUserValue(map, user) {
  if (!map || !user) return undefined;
  if (user.uuid !== undefined && user.uuid !== null && map[user.uuid] !== undefined) {
    return map[user.uuid];
  }
  return map[user.id];
}

export function loadWorkoutLayoutForUser(user) {
  const userKey = user?.uuid || user?.id;
  const savedFpvZoom = Number(getPerUserValue(state.fpvZoomByUser, user));
  state.fpvZoomLevel = Number.isFinite(savedFpvZoom)
    ? Math.max(12, Math.min(24, savedFpvZoom))
    : 20;
  state.workoutLayout = getPerUserValue(state.workoutLayouts, user) || "auto";
  const isMobilePortrait = window.matchMedia(
    "(max-width: 768px) and (orientation: portrait)",
  ).matches;
  const defaultPanels = isMobilePortrait
    ? {
        virtual: true,
        progress: true,
        elevation: false,
        upcoming: false,
        remote: true,
        routeOverview: true,
      }
    : {
        virtual: true,
        progress: true,
        elevation: true,
        upcoming: true,
        remote: true,
        routeOverview: true,
      };
  state.workoutPanels = {
    ...defaultPanels,
    ...(getPerUserValue(state.workoutPanelsByUser, user) || {}),
  };
  state.fullscreenPreference = getPerUserValue(state.fullscreenByUser, user) === true;
  const savedVirtualGear = getPerUserValue(state.virtualGearByUser, user);
  state.virtualGear = savedVirtualGear
    ? clampVirtualGear(savedVirtualGear)
    : DEFAULT_VIRTUAL_GEAR;

  // Plato/piñón y opciones de ruta (calentamiento/enfriamiento) por perfil.
  // La primera vez se heredan los valores globales antiguos para no perderlos.
  let migratedPerUserSettings = false;
  const gearSetupByUser = state.virtualGearSetupByUser || {};
  if (
    userKey &&
    getPerUserValue(gearSetupByUser, user) === undefined &&
    Object.keys(gearSetupByUser).length === 0 &&
    (state.virtualGearChainring || state.virtualGearCog)
  ) {
    gearSetupByUser[userKey] = {
      chainring: state.virtualGearChainring,
      cog: state.virtualGearCog,
    };
    migratedPerUserSettings = true;
  }
  const gearSetup = getPerUserValue(gearSetupByUser, user);
  state.virtualGearChainring = Number.isFinite(Number(gearSetup?.chainring))
    ? Math.round(Number(gearSetup.chainring))
    : null;
  state.virtualGearCog = Number.isFinite(Number(gearSetup?.cog))
    ? Math.round(Number(gearSetup.cog))
    : null;

  const routeOptionsByUser = state.routeOptionsByUser || {};
  if (
    userKey &&
    getPerUserValue(routeOptionsByUser, user) === undefined &&
    Object.keys(routeOptionsByUser).length === 0 &&
    (state.routeWarmupEnabled || state.routeCooldownEnabled)
  ) {
    routeOptionsByUser[userKey] = {
      warmup: state.routeWarmupEnabled === true,
      cooldown: state.routeCooldownEnabled === true,
    };
    migratedPerUserSettings = true;
  }
  const routeOptions = getPerUserValue(routeOptionsByUser, user);
  state.routeWarmupEnabled = routeOptions?.warmup === true;
  state.routeCooldownEnabled = routeOptions?.cooldown === true;
  if (migratedPerUserSettings) saveStateToLocalStorage();

  // Mapeo de los Zwift Click por perfil. Si es el primer usuario y existe un
  // mapeo antiguo (plano, sin LEFT/RIGHT), se hereda para no perder la config.
  const mappingByUser = state.zwiftClickMappingByUser || {};
  if (userKey) {
    if (
      getPerUserValue(mappingByUser, user) === undefined &&
      Object.keys(mappingByUser).length === 0 &&
      state.zwiftClickMapping &&
      !state.zwiftClickMapping.LEFT &&
      !state.zwiftClickMapping.RIGHT
    ) {
      mappingByUser[userKey] = state.zwiftClickMapping;
      state.zwiftClickMappingByUser = mappingByUser;
      saveStateToLocalStorage();
    }
    state.zwiftClickMapping = getPerUserValue(mappingByUser, user) || null;
  } else {
    state.zwiftClickMapping = null;
  }
}

/** Guarda el plato/piñón actuales en el perfil activo (sin persistir aún). */
export function rememberVirtualGearSetup() {
  const userKey = state.currentUser?.uuid || state.currentUser?.id;
  if (!userKey) return;
  state.virtualGearSetupByUser[userKey] = {
    chainring: state.virtualGearChainring,
    cog: state.virtualGearCog,
  };
}

/** Guarda calentamiento/enfriamiento de ruta en el perfil activo (sin persistir aún). */
export function rememberRouteOptions() {
  const userKey = state.currentUser?.uuid || state.currentUser?.id;
  if (!userKey) return;
  state.routeOptionsByUser[userKey] = {
    warmup: state.routeWarmupEnabled === true,
    cooldown: state.routeCooldownEnabled === true,
  };
}
