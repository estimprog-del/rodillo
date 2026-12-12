import test from "node:test";
import assert from "node:assert/strict";

import {
  planUserMerge,
  planSessionMerge,
  planSavedRouteMerge,
  planRecordMerge,
  planSensorDataMerge,
} from "../js/utils/backupMerge.js";

test("el mismo uuid con otro id se fusiona en el perfil local", () => {
  const decisions = planUserMerge(
    [{ id: 3, uuid: "A", weight: 120, updatedAt: 100 }],
    [{ id: 1, uuid: "A", weight: 75, updatedAt: 50 }],
  );
  assert.deepEqual(decisions, [{ action: "keep", remoteId: 1, localId: 3 }]);
});

test("si la copia remota es más nueva se actualiza el perfil local sin cambiar su id", () => {
  const [decision] = planUserMerge(
    [{ id: 3, uuid: "A", weight: 120, updatedAt: 100 }],
    [{ id: 1, uuid: "A", weight: 75, updatedAt: 200 }],
  );
  assert.equal(decision.action, "update");
  assert.equal(decision.localId, 3);
  assert.equal(decision.user.id, 3);
  assert.equal(decision.user.weight, 75);
});

test("al actualizar un usuario se conservan campos locales que el backup no trae", () => {
  const [decision] = planUserMerge(
    [{ id: 3, uuid: "A", googleEmail: "a@b.c", weight: 120, updatedAt: 100 }],
    [{ id: 1, uuid: "A", weight: 75, updatedAt: 200 }],
  );
  assert.equal(decision.action, "update");
  assert.equal(decision.user.googleEmail, "a@b.c");
  assert.equal(decision.user.weight, 75);
});

test("un campo remoto explícito (aunque sea null) sí reemplaza al local", () => {
  const [decision] = planUserMerge(
    [{ id: 3, uuid: "A", googleEmail: "a@b.c", updatedAt: 100 }],
    [{ id: 1, uuid: "A", googleEmail: null, updatedAt: 200 }],
  );
  assert.equal(decision.action, "update");
  assert.equal(decision.user.googleEmail, null);
});

test("un id remoto ocupado por otro uuid no pisa el perfil local", () => {
  const [decision] = planUserMerge(
    [{ id: 1, uuid: "B", updatedAt: 100 }],
    [{ id: 1, uuid: "A", updatedAt: 200 }],
  );
  assert.equal(decision.action, "insert");
  assert.equal(decision.remoteId, 1);
});

test("sin uuid se mantiene el emparejamiento por id", () => {
  const [decision] = planUserMerge(
    [{ id: 1, updatedAt: 100 }],
    [{ id: 1, updatedAt: 200 }],
  );
  assert.equal(decision.action, "update");
  assert.equal(decision.localId, 1);
});

test("las sesiones siguen al usuario remapeado y conservan el id local", () => {
  const userMap = new Map([[1, 3]]);
  const decisions = planSessionMerge(
    [{ id: 10, userId: 3, startTime: 1000, updatedAt: 100 }],
    [{ id: 5, userId: 1, startTime: 1000, updatedAt: 50 }],
    userMap,
  );
  assert.deepEqual(decisions, [{ action: "keep", remoteId: 5, localId: 10 }]);
});

test("al actualizar una sesión no se pierde su userUuid local", () => {
  const [decision] = planSessionMerge(
    [{ id: 10, userId: 3, userUuid: "A", startTime: 1000, updatedAt: 100 }],
    [{ id: 5, userId: 1, startTime: 1000, updatedAt: 200 }],
    new Map([[1, 3]]),
  );
  assert.equal(decision.action, "update");
  assert.equal(decision.session.userUuid, "A");
});

test("una sesión con id en conflicto se inserta con el usuario remapeado", () => {
  const userMap = new Map([[1, 3]]);
  const [decision] = planSessionMerge(
    [{ id: 5, userId: 2, startTime: 1000, updatedAt: 100 }],
    [{ id: 5, userId: 1, startTime: 2000, updatedAt: 200 }],
    userMap,
  );
  assert.equal(decision.action, "insert");
  assert.equal(decision.session.userId, 3);
});

test("la telemetría se remapea a la sesión local y se deduplica", () => {
  const sessionMap = new Map([[5, 10]]);
  const existingKeys = new Set(["10:100"]);
  const inserts = planSensorDataMerge(
    [
      { sessionId: 5, timestamp: 100 },
      { sessionId: 5, timestamp: 200 },
      { sessionId: 9, timestamp: 300 },
    ],
    sessionMap,
    existingKeys,
  );
  assert.deepEqual(
    inserts.map((point) => [point.sessionId, point.timestamp]),
    [[10, 200]],
  );
});

test("las rutas guardadas se remapean por usuario", () => {
  const userMap = new Map([[1, 3]]);
  const decisions = planSavedRouteMerge(
    [{ id: 7, userId: 3, fileName: "ruta.gpx", createdAt: 100, updatedAt: 100 }],
    [{ id: 2, userId: 1, fileName: "ruta.gpx", createdAt: 100, updatedAt: 50 }],
    userMap,
  );
  assert.deepEqual(decisions, [{ action: "keep", remoteId: 2, localId: 7 }]);
});

test("los récords se remapean y no se duplican", () => {
  const userMap = new Map([[1, 3]]);
  const inserts = planRecordMerge(
    [{ id: 1, userId: 3, type: "power", value: 300, date: 100 }],
    [
      { id: 9, userId: 1, type: "power", value: 300, date: 100 },
      { id: 10, userId: 1, type: "power", value: 350, date: 200 },
    ],
    userMap,
  );
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].userId, 3);
  assert.equal(inserts[0].value, 350);
  assert.equal(inserts[0].id, undefined);
});
