import test from "node:test";
import assert from "node:assert/strict";

// db.js expone DbManager en `window` al cargarse; en Node no existe.
globalThis.window = globalThis;
const { getRestorableLocalStorageEntries } = await import("../js/db.js");

const stateWithUser = (weight, extra = {}) => JSON.stringify({
  currentUser: { id: 1, name: "Ciclista", weight, updatedAt: 1000 },
  fontScale: 1,
  ...extra,
});

test("no restaura el puntero de usuario ni la sesión activa del backup", () => {
  const entries = getRestorableLocalStorageEntries({
    rodilloint_userId: "7",
    rodilloint_active_session: '{"sessionId":3}',
    rodilloint_fontSize: "1.2",
  });
  assert.equal(entries.rodilloint_userId, undefined);
  assert.equal(entries.rodilloint_active_session, undefined);
  assert.equal(entries.rodilloint_fontSize, "1.2");
});

test("un backup antiguo no pisa el currentUser local (peso 120 frente a 75)", () => {
  const localState = stateWithUser(120);
  const entries = getRestorableLocalStorageEntries(
    { rodilloint_state: stateWithUser(75, { fontScale: 1.5 }) },
    localState,
  );
  const merged = JSON.parse(entries.rodilloint_state);
  assert.equal(merged.currentUser.weight, 120);
  // El resto de ajustes del backup sí se restauran.
  assert.equal(merged.fontScale, 1.5);
});

test("sin currentUser local no se restaura el currentUser del backup", () => {
  const entries = getRestorableLocalStorageEntries(
    { rodilloint_state: stateWithUser(75) },
    JSON.stringify({ fontScale: 1 }),
  );
  const merged = JSON.parse(entries.rodilloint_state);
  assert.equal("currentUser" in merged, false);
});

test("migra ajustes por usuario a la clave local equivalente sin pisar los existentes", () => {
  const remoteState = JSON.stringify({
    virtualGearSetupByUser: { remoto: { chainring: 34, cog: 16 } },
    fpvZoomByUser: { "7": 18 },
  });
  const localState = JSON.stringify({
    virtualGearSetupByUser: { local: { chainring: 50, cog: 11 } },
  });
  const aliases = new Map([
    ["remoto", "local"],
    ["7", "local"],
  ]);
  const entries = getRestorableLocalStorageEntries(
    { rodilloint_state: remoteState },
    localState,
    aliases,
  );
  const merged = JSON.parse(entries.rodilloint_state);
  // El ajuste local existente no se pisa…
  assert.equal(merged.virtualGearSetupByUser.local.chainring, 50);
  // …pero se rellenan los que faltaban bajo la clave local.
  assert.equal(merged.fpvZoomByUser.local, 18);
});

test("ignora rodilloint_state corrupto, claves ajenas y valores no string", () => {
  const entries = getRestorableLocalStorageEntries({
    rodilloint_state: "no-json",
    otra_clave: "x",
    rodilloint_debug: 1,
    rodilloint_realism: "0.8",
  });
  assert.equal(entries.rodilloint_state, undefined);
  assert.equal(entries.otra_clave, undefined);
  assert.equal(entries.rodilloint_debug, undefined);
  assert.equal(entries.rodilloint_realism, "0.8");
});
