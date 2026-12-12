// Lógica pura de fusión de backups entre dispositivos.
// Los IDs de IndexedDB son autoincrementales y distintos en cada dispositivo,
// así que los IDs remotos se remapean a los locales antes de fusionar datos
// que los referencian (sesiones, rutas, récords y telemetría).

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function updatedAtOf(record) {
  return Number(record?.updatedAt) || 0;
}

// Si la copia remota es más nueva gana; en empate no pisa lo local salvo que
// ambos carezcan de timestamp (datos antiguos sin `updatedAt`).
function shouldTakeRemote(remoteUpdated, localUpdated) {
  if (remoteUpdated > localUpdated) return true;
  if (remoteUpdated === localUpdated) return remoteUpdated === 0;
  return false;
}

/**
 * Decide qué hacer con cada usuario remoto.
 * Identidad: `uuid` si existe; si no, `id` (siempre que no haya uuid en conflicto).
 * Acciones: `keep` (local más nuevo), `update` (mantiene el id local) e
 * `insert` (id remoto ocupado por otro perfil o inexistente).
 */
export function planUserMerge(localUsers, remoteUsers, now = Date.now()) {
  const localById = new Map();
  const localByUuid = new Map();
  for (const user of localUsers || []) {
    if (!user || typeof user !== "object") continue;
    const id = toNumber(user.id);
    if (id !== null) localById.set(id, user);
    if (user.uuid) localByUuid.set(String(user.uuid), user);
  }

  const decisions = [];
  for (const remote of remoteUsers || []) {
    if (!remote || typeof remote !== "object") continue;
    const remoteId = toNumber(remote.id);
    if (remoteId === null) continue;
    const remoteUuid = remote.uuid ? String(remote.uuid) : null;

    let local = remoteUuid ? localByUuid.get(remoteUuid) || null : null;
    if (!local) {
      const byId = localById.get(remoteId) || null;
      const uuidConflict = byId && remoteUuid && byId.uuid && String(byId.uuid) !== remoteUuid;
      if (byId && !uuidConflict) local = byId;
    }

    const remoteUpdated = updatedAtOf(remote);
    if (!local) {
      decisions.push({
        action: "insert",
        remoteId,
        user: { ...remote, updatedAt: remoteUpdated || now },
      });
      continue;
    }

    const localId = toNumber(local.id);
    const localUpdated = updatedAtOf(local);
    if (shouldTakeRemote(remoteUpdated, localUpdated)) {
      decisions.push({
        action: "update",
        remoteId,
        localId,
        user: {
          // Conserva campos locales que el backup no traiga (googleEmail,
          // avatar, idioma…) y deja que los valores remotos explícitos manden.
          ...local,
          ...remote,
          id: localId,
          uuid: local.uuid || remoteUuid || undefined,
          updatedAt: remoteUpdated || now,
        },
      });
    } else {
      decisions.push({ action: "keep", remoteId, localId });
    }
  }
  return decisions;
}

/**
 * Decide qué hacer con cada sesión remota y devuelve el remapeo de usuario.
 * Una sesión local solo se reutiliza si es la misma (misma clave natural
 * usuario+inicio, o mismo id y mismos datos); si el id remoto choca con otra
 * sesión distinta se inserta una nueva.
 */
export function planSessionMerge(localSessions, remoteSessions, userMap = new Map(), now = Date.now()) {
  const localById = new Map();
  const localByKey = new Map();
  for (const session of localSessions || []) {
    if (!session || typeof session !== "object") continue;
    const id = toNumber(session.id);
    if (id !== null) localById.set(id, session);
    const userId = toNumber(session.userId);
    const start = toNumber(session.startTime);
    if (userId !== null && start !== null) localByKey.set(`${userId}:${start}`, session);
  }

  const decisions = [];
  const claimedLocalIds = new Set();
  for (const remote of remoteSessions || []) {
    if (!remote || typeof remote !== "object") continue;
    const remoteId = toNumber(remote.id);
    if (remoteId === null) continue;

    const remoteUserId = toNumber(remote.userId);
    const userId = remoteUserId !== null && userMap.has(remoteUserId)
      ? userMap.get(remoteUserId)
      : remoteUserId;
    const start = toNumber(remote.startTime);
    const merged = { ...remote, userId: userId === null ? 0 : userId };

    let local = null;
    if (userId !== null && start !== null) {
      const candidate = localByKey.get(`${userId}:${start}`) || null;
      if (candidate && !claimedLocalIds.has(toNumber(candidate.id))) local = candidate;
    }
    if (!local) {
      const byId = localById.get(remoteId) || null;
      if (
        byId &&
        !claimedLocalIds.has(remoteId) &&
        Number(byId.userId) === Number(merged.userId) &&
        Number(byId.startTime) === Number(merged.startTime)
      ) {
        local = byId;
      }
    }

    const remoteUpdated = updatedAtOf(remote);
    if (!local) {
      decisions.push({
        action: "insert",
        remoteId,
        session: { ...merged, updatedAt: remoteUpdated || now },
      });
      continue;
    }

    const localId = toNumber(local.id);
    claimedLocalIds.add(localId);
    const localUpdated = updatedAtOf(local);
    if (shouldTakeRemote(remoteUpdated, localUpdated)) {
      decisions.push({
        action: "update",
        remoteId,
        localId,
        session: {
          ...merged,
          id: localId,
          // No perder el uuid local si el backup es antiguo y no lo trae.
          userUuid: merged.userUuid || local.userUuid || null,
          updatedAt: remoteUpdated || now,
        },
      });
    } else {
      decisions.push({ action: "keep", remoteId, localId });
    }
  }
  return decisions;
}

function routeKey(route) {
  const userId = toNumber(route?.userId);
  if (userId === null) return null;
  const created = toNumber(route?.createdAt);
  if (created !== null) return `${userId}:${created}`;
  const fileName = route?.fileName ? String(route.fileName) : "";
  return fileName ? `${userId}:${fileName}` : null;
}

/** Igual que las sesiones, pero para rutas guardadas (sin datos que las referencien). */
export function planSavedRouteMerge(localRoutes, remoteRoutes, userMap = new Map(), now = Date.now()) {
  const localById = new Map();
  const localByKey = new Map();
  for (const route of localRoutes || []) {
    if (!route || typeof route !== "object") continue;
    const id = toNumber(route.id);
    if (id !== null) localById.set(id, route);
    const key = routeKey(route);
    if (key) localByKey.set(key, route);
  }

  const decisions = [];
  const claimedLocalIds = new Set();
  for (const remote of remoteRoutes || []) {
    if (!remote || typeof remote !== "object") continue;
    const remoteId = toNumber(remote.id);
    if (remoteId === null) continue;

    const remoteUserId = toNumber(remote.userId);
    const userId = remoteUserId !== null && userMap.has(remoteUserId)
      ? userMap.get(remoteUserId)
      : remoteUserId;
    const merged = { ...remote, userId: userId === null ? 0 : userId };

    let local = null;
    const key = routeKey(merged);
    if (key) {
      const candidate = localByKey.get(key) || null;
      if (candidate && !claimedLocalIds.has(toNumber(candidate.id))) local = candidate;
    }
    if (!local) {
      const byId = localById.get(remoteId) || null;
      if (
        byId &&
        !claimedLocalIds.has(remoteId) &&
        Number(byId.userId) === Number(merged.userId) &&
        (Number(byId.createdAt) === Number(merged.createdAt) || byId.fileName === merged.fileName)
      ) {
        local = byId;
      }
    }

    const remoteUpdated = updatedAtOf(remote);
    if (!local) {
      decisions.push({
        action: "insert",
        remoteId,
        route: { ...merged, updatedAt: remoteUpdated || now },
      });
      continue;
    }

    const localId = toNumber(local.id);
    claimedLocalIds.add(localId);
    const localUpdated = updatedAtOf(local);
    if (shouldTakeRemote(remoteUpdated, localUpdated)) {
      decisions.push({
        action: "update",
        remoteId,
        localId,
        route: { ...merged, id: localId, updatedAt: remoteUpdated || now },
      });
    } else {
      decisions.push({ action: "keep", remoteId, localId });
    }
  }
  return decisions;
}

function recordKey(record) {
  const userId = toNumber(record?.userId);
  if (userId === null) return null;
  return [
    userId,
    record?.type || "",
    Number(record?.date) || 0,
    Number(record?.value) || 0,
  ].join(":");
}

/**
 * Devuelve los récords remotos que aún no existen localmente (ya remapeados).
 * Los récords son inmutables, así que siempre se insertan con id nuevo.
 */
export function planRecordMerge(localRecords, remoteRecords, userMap = new Map()) {
  const existingKeys = new Set();
  for (const record of localRecords || []) {
    const key = recordKey(record);
    if (key) existingKeys.add(key);
  }

  const inserts = [];
  for (const remote of remoteRecords || []) {
    if (!remote || typeof remote !== "object") continue;
    const remoteUserId = toNumber(remote.userId);
    if (remoteUserId === null) continue;
    const userId = userMap.has(remoteUserId) ? userMap.get(remoteUserId) : remoteUserId;
    const record = { ...remote, userId };
    const key = recordKey(record);
    if (key && existingKeys.has(key)) continue;
    if (key) existingKeys.add(key);
    const { id, ...recordWithoutId } = record;
    inserts.push(recordWithoutId);
  }
  return inserts;
}

/**
 * Remapea la telemetría a las sesiones locales y descarta puntos duplicados.
 * Los puntos de sesiones que no estén en el backup se descartan para no
 * adjuntarlos a una sesión local que podría ser de otro perfil.
 */
export function planSensorDataMerge(remotePoints, sessionMap, existingKeys) {
  const keys = existingKeys instanceof Set ? existingKeys : new Set();
  const inserts = [];
  for (const remote of remotePoints || []) {
    if (!remote || typeof remote !== "object") continue;
    const remoteSessionId = toNumber(remote.sessionId);
    if (remoteSessionId === null || !sessionMap.has(remoteSessionId)) continue;
    const sessionId = sessionMap.get(remoteSessionId);
    const timestamp = Number(remote.timestamp);
    if (!Number.isFinite(timestamp)) continue;
    const key = `${sessionId}:${timestamp}`;
    if (keys.has(key)) continue;
    keys.add(key);
    inserts.push({ ...remote, sessionId });
  }
  return inserts;
}
