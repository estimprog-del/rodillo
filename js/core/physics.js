/**
 * physics.js - Motor de cálculos físicos y métricas ciclistas (TSS, NP, IF, kJ, Velocidad Virtual).
 * Módulo puro: funciones matemáticas deterministas sin dependencias directas del DOM.
 */

/**
 * Calcula la potencia normalizada (NP) según el algoritmo estándar de Coggan:
 * 1. Media móvil de 30 segundos.
 * 2. Elevar los valores a la 4ª potencia.
 * 3. Calcular la media de esos valores elevados.
 * 4. Extraer la raíz cuarta del promedio.
 *
 * @param {number[]} values - Historial de valores de potencia segundo a segundo.
 * @returns {number} Potencia normalizada en vatios.
 */
export function calculateNormalizedPowerFromValues(values) {
  if (!Array.isArray(values) || values.length === 0) return 0.0;
  if (values.length < 30) {
    return values.reduce((a, b) => a + b, 0) / values.length || 0.0;
  }

  // 1. Medias móviles de 30 segundos elevadas a la 4ª potencia
  let windowSum = 0;
  for (let i = 0; i < 30; i++) {
    windowSum += values[i] || 0;
  }

  let rollingSum4 = Math.pow(windowSum / 30.0, 4.0);
  let count = 1;

  for (let i = 30; i < values.length; i++) {
    windowSum += (values[i] || 0) - (values[i - 30] || 0);
    const avg = windowSum / 30.0;
    rollingSum4 += Math.pow(avg, 4.0);
    count++;
  }

  // 2. Media de las cuartas potencias y raíz cuarta
  const avgPowers4 = rollingSum4 / count;
  const np = Math.pow(avgPowers4, 0.25);
  return Number.isFinite(np) ? np : 0.0;
}

/**
 * Calcula el Factor de Intensidad (IF) respecto al FTP del ciclista.
 *
 * @param {number} np - Potencia normalizada en vatios.
 * @param {number} ftp - Umbral de potencia funcional (FTP) en vatios.
 * @returns {number} Factor de intensidad (ej. 0.85).
 */
export function calculateIntensityFactor(np, ftp) {
  const safeFtp = Number(ftp);
  const safeNp = Number(np);
  if (!Number.isFinite(safeFtp) || safeFtp <= 0 || !Number.isFinite(safeNp) || safeNp <= 0) {
    return 0.0;
  }
  return parseFloat((safeNp / safeFtp).toFixed(2));
}

/**
 * Calcula el Training Stress Score (TSS).
 * TSS = (segundos * NP * IF) / (FTP * 3600) * 100 = (segundos * NP * IF) / (FTP * 36)
 *
 * @param {number} elapsedSeconds - Segundos transcurridos de ejercicio.
 * @param {number} np - Potencia normalizada.
 * @param {number} intensityFactor - Factor de intensidad (IF).
 * @param {number} ftp - FTP del usuario.
 * @returns {number} TSS redondeado.
 */
export function calculateTSS(elapsedSeconds, np, intensityFactor, ftp) {
  const safeFtp = Number(ftp);
  if (!Number.isFinite(safeFtp) || safeFtp <= 0) return 0;
  const safeSec = Number(elapsedSeconds) || 0;
  const safeNp = Number(np) || 0;
  const safeIf = Number(intensityFactor) || 0;
  const tss = (safeSec * safeNp * safeIf) / (safeFtp * 36);
  return Number.isFinite(tss) ? Math.round(tss) : 0;
}

/**
 * Calcula el trabajo mecánico total acumulado en Kilojulios (kJ).
 * 1 W = 1 J/s -> 1 kJ = 1000 J
 *
 * @param {number} currentWatts - Potencia instantánea en vatios.
 * @param {number} seconds - Duración del paso en segundos (por defecto 1s).
 * @returns {number} Kilojulios generados en ese intervalo.
 */
export function calculateKilojoulesStep(currentWatts, seconds = 1) {
  const w = Number(currentWatts);
  if (!Number.isFinite(w) || w <= 0) return 0;
  return (w * seconds) / 1000.0;
}

/**
 * Calcula la velocidad virtual (km/h) a partir de la potencia (W) y la pendiente (%).
 * Emplea el método numérico de Newton-Raphson resolviendo el equilibrio aerodinámico,
 * gravitatorio y de rodadura de una bicicleta de carretera estándar.
 *
 * @param {number} power - Potencia en vatios.
 * @param {number} slope - Pendiente en porcentaje (ej. 5 para 5%).
 * @param {number} [userWeight=75.0] - Peso del ciclista en kg.
 * @returns {number} Velocidad virtual estimada en km/h.
 */
export function calculateVirtualSpeed(power, slope, userWeight = 75.0) {
  if (!Number.isFinite(power) || power <= 0) return 0.0;

  const bikeWeight = 10.0; // kg
  const totalMass = (Number(userWeight) || 75.0) + bikeWeight;
  const g = 9.81; // m/s^2

  // Coeficientes estándar de carretera
  const Crr = 0.005; // Resistencia de rodadura (asfalto bueno)
  const CdA = 0.32;  // Área frontal x coeficiente de arrastre aerodinámico
  const rho = 1.225; // Densidad del aire a nivel del mar (kg/m^3)

  const slopeDecimal = (Number(slope) || 0.0) / 100.0;

  let v = 5.0; // Estimación inicial: 18 km/h (5 m/s)
  const tolerance = 0.01;
  const maxIterations = 20;

  for (let i = 0; i < maxIterations; i++) {
    const rollingGravityFactor =
      totalMass * g * Math.max(-0.08, slopeDecimal + Crr);

    const f_v =
      0.5 * CdA * rho * Math.pow(v, 3) + rollingGravityFactor * v - power;
    const f_prime_v = 1.5 * CdA * rho * Math.pow(v, 2) + rollingGravityFactor;

    if (Math.abs(f_prime_v) < 0.0001) break;

    const next_v = v - f_v / f_prime_v;
    if (Math.abs(next_v - v) < tolerance) {
      v = next_v;
      break;
    }
    v = next_v;
  }

  // Límites seguros entre 0 y 80 km/h (22.2 m/s)
  const speedMps = Math.max(0.0, Math.min(22.2, v));
  const speedKph = speedMps * 3.6;
  return Number.isFinite(speedKph) ? speedKph : 0.0;
}

/**
 * Calcula la velocidad terminal (km/h) en un descenso por gravedad (freewheeling).
 * Resuelve el equilibrio aerodinámico + rodadura + gravedad con potencia = 0.
 * Devuelve 0 si la pendiente no es descendente o no hay fuerza neta a favor.
 *
 * @param {number} slope - Pendiente en porcentaje (negativo en descenso).
 * @param {number} [userWeight=75.0] - Peso del ciclista en kg.
 * @returns {number} Velocidad terminal estimada en km/h.
 */
export function calculateDescentTerminalSpeed(slope, userWeight = 75.0) {
  const slopeDecimal = (Number(slope) || 0.0) / 100.0;
  if (!Number.isFinite(slopeDecimal) || slopeDecimal >= 0) return 0.0;

  const bikeWeight = 10.0;
  const totalMass = (Number(userWeight) || 75.0) + bikeWeight;
  const g = 9.81;
  const Crr = 0.005;
  const CdA = 0.32;
  const rho = 1.225;

  // Fuerza neta a favor (por unidad de masa) = -g*(slopeDecimal + Crr)
  // Equilibrio: 0.5*CdA*rho*v^2 = -totalMass*g*(slopeDecimal + Crr)
  const netGravityFactor = -(slopeDecimal + Crr); // positivo en descenso
  if (netGravityFactor <= 0) return 0.0;

  const vSquared = (totalMass * g * netGravityFactor) / (0.5 * CdA * rho);
  if (!Number.isFinite(vSquared) || vSquared <= 0) return 0.0;
  const speedMps = Math.sqrt(vSquared);
  // Tope de seguridad: 80 km/h (22.2 m/s)
  const speedKph = Math.min(22.2, speedMps) * 3.6;
  return Number.isFinite(speedKph) ? parseFloat(speedKph.toFixed(1)) : 0.0;
}

// Potencia (W) a partir de la cual el pedaleo en descenso cuenta al 100%:
// por debajo, la velocidad se aproxima al freewheeling puro.
const DESCENT_POWER_FULL_W = 150;

/**
 * Calcula la velocidad (km/h) combinando la fisica de pedal (potencia + pendiente real)
 * y el frenado por gravedad (freewheeling) en descensos.
 *
 * - Descenso (slope < descentThreshold) con potencia activa: parte de la velocidad
 *   terminal por gravedad y añade la contribucion del pedaleo segun la potencia
 *   (ponderada hasta DESCENT_POWER_FULL_W), evitando que la velocidad se dispare
 *   con apenas esfuerzo.
 * - Descenso (slope < descentThreshold) sin potencia: delega en calculateDescentTerminalSpeed
 *   con suavizado (factor 0.35).
 * - Plano/subida (slope >= descentThreshold): resuelve P = v * (fGravity + fRolling + drag)
 *   con Newton-Raphson (8 iteraciones), aplicando desaceleracion por inercia si powerWatts = 0
 *   y partiendo de la velocidad actual para evitar saltos bruscos de 0 a 40 km/h.
 *
 * @param {Object} params - Configuracion de la simulacion de velocidad.
 * @param {number} params.powerWatts - Potencia en vatios.
 * @param {number} params.realSlopePercent - Pendiente real del terreno en % (negativa en descenso).
 * @param {number} [params.userWeight=75.0] - Peso del ciclista en kg.
 * @param {number} [params.currentSpeedKph=0] - Velocidad actual para suavizado/coasting.
 * @param {number} [params.dtSeconds=1.0] - Paso de integracion en segundos.
 * @param {number} [params.descentThreshold=-3] - Pendiente umbral para considerar descenso.
 * @returns {number} Velocidad calculada en km/h.
 */
export function calculatePhysicsSpeedKph({
  powerWatts,
  realSlopePercent,
  userWeight = 75.0,
  currentSpeedKph = 0,
  dtSeconds = 1.0,
  descentThreshold = -3,
} = {}) {
  const power = Number.isFinite(Number(powerWatts)) ? Number(powerWatts) : 0;
  const slopePercent = Number.isFinite(Number(realSlopePercent))
    ? Number(realSlopePercent)
    : 0;
  const userW = Number.isFinite(Number(userWeight)) ? Number(userWeight) : 75.0;
  const threshold = Number.isFinite(Number(descentThreshold))
    ? Number(descentThreshold)
    : -3;
  const dt = Number.isFinite(Number(dtSeconds)) && Number(dtSeconds) > 0
    ? Number(dtSeconds)
    : 1.0;

  const bikeWeight = 10.0;
  const totalMass = userW + bikeWeight;
  const g = 9.81;
  const Crr = 0.005;
  const CdA = 0.32;
  const rho = 1.225;
  const maxSpeedMps = 22.2;
  const slopeDecimal = slopePercent / 100;

  const isDescent = slopePercent < threshold;
  const currentSpeedMps = (Number(currentSpeedKph) || 0) / 3.6;

  const rollingGravityFactor =
    totalMass * g * Math.max(-0.08, slopeDecimal + Crr);

  const solveEquilibrium = (pWatts) => {
    // Newton-Raphson con salvaguarda de biseccion:
    // P = 0.5*CdA*rho*v^3 + rollingGravityFactor*v
    // En descenso rollingGravityFactor es negativo y Newton puede divergir a
    // valores negativos desde velocidades bajas; la biseccion garantiza convergencia.
    const dragK = 0.5 * CdA * rho;
    const f = (v) => dragK * Math.pow(v, 3) + rollingGravityFactor * v - pWatts;
    let lo = 0;
    let hi = maxSpeedMps;
    let v = currentSpeedMps > 0.5 ? Math.min(currentSpeedMps, hi) : 0.5;
    for (let i = 0; i < 8; i++) {
      const fv = f(v);
      const fpv = 3 * dragK * Math.pow(v, 2) + rollingGravityFactor;
      if (fv > 0) hi = v;
      else lo = v;
      let nextV = fpv > 0.0001 ? v - fv / fpv : (lo + hi) / 2;
      if (!Number.isFinite(nextV) || nextV < lo || nextV > hi) {
        nextV = (lo + hi) / 2;
      }
      if (Math.abs(nextV - v) < 0.01) {
        v = nextV;
        break;
      }
      v = nextV;
    }
    return Math.max(0, Math.min(maxSpeedMps, v));
  };

  const toKph = (vMps) => {
    const speedKph = Math.min(maxSpeedMps, vMps) * 3.6;
    return Number.isFinite(speedKph) ? speedKph : 0.0;
  };

  // Suavizado de aceleracion: converge al equilibrio sin saltos bruscos de 0 a 40 km/h.
  const blendToEquilibrium = (vEquilibriumMps) => {
    const blend = Math.min(1, 0.6 * dt);
    return currentSpeedMps + (vEquilibriumMps - currentSpeedMps) * blend;
  };

  if (isDescent) {
    const terminalKph = calculateDescentTerminalSpeed(slopePercent, userW);
    const terminalMps = terminalKph > 0 ? terminalKph / 3.6 : 0;
    if (power <= 0) {
      // Freewheeling: converger hacia la velocidad terminal con suavizado (0.35)
      const smoothedMps =
        currentSpeedMps + (terminalMps - currentSpeedMps) * 0.35;
      return toKph(Math.max(0, Math.min(maxSpeedMps, smoothedMps)));
    }
    // Pedaleando en descenso: la gravedad marca la base (freewheeling) y la
    // potencia del ciclista solo añade velocidad a partir de un esfuerzo real.
    // Con poca potencia la velocidad se queda pegada a la terminal.
    const equilibriumMps = solveEquilibrium(power);
    const powerWeight = Math.min(1, power / DESCENT_POWER_FULL_W);
    const targetMps =
      terminalMps + (equilibriumMps - terminalMps) * powerWeight;
    return toKph(blendToEquilibrium(targetMps));
  }

  if (power <= 0) {
    // Coast / inercia: la resistencia (aerodinamica + rodadura + gravedad) frena,
    // salvo en pendientes suaves donde la gravedad aun puede empujar.
    const vMps = currentSpeedMps > 0 ? currentSpeedMps : 0;
    const dragForce =
      (0.5 * CdA * rho * Math.pow(vMps, 3)) / (vMps > 0 ? vMps : 1);
    const resistanceForce = dragForce + rollingGravityFactor; // N opuestos al avance
    const accelMps2 = -resistanceForce / totalMass; // + = acelera
    const vNextMps = Math.max(
      0,
      Math.min(maxSpeedMps, vMps + accelMps2 * dt),
    );
    return toKph(vNextMps);
  }

  // Plano/subida: Newton-Raphson (8 iteraciones) desde la velocidad actual
  return toKph(blendToEquilibrium(solveEquilibrium(power)));
}

/**
 * Determina la zona de potencia estándar de Coggan (Z1 a Z6) a partir de los vatios y el FTP.
 *
 * @param {number} watts - Potencia actual.
 * @param {number} ftp - FTP del ciclista.
 * @returns {{ zone: number, name: string, color: string }} Zona de potencia.
 */
export function getPowerZone(watts, ftp) {
  const safeFtp = Number(ftp) || 200;
  const pct = (Number(watts) || 0) / safeFtp;

  if (pct < 0.55) return { zone: 1, name: "Z1 Recuperación Activa", color: "#9ca3af" };
  if (pct < 0.76) return { zone: 2, name: "Z2 Resistencia", color: "#3b82f6" };
  if (pct < 0.91) return { zone: 3, name: "Z3 Tempo", color: "#10b981" };
  if (pct < 1.06) return { zone: 4, name: "Z4 Umbral", color: "#f59e0b" };
  if (pct < 1.21) return { zone: 5, name: "Z5 VO2 Máx", color: "#f97316" };
  if (pct < 1.51) return { zone: 6, name: "Z6 Capacidad Anaeróbica", color: "#ef4444" };
  return { zone: 7, name: "Z7 Potencia Neuromuscular", color: "#a855f7" };
}
