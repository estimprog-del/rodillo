import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = { matchMedia: () => ({ matches: false }) };

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
  clear: () => store.clear(),
  key: (index) => [...store.keys()][index] ?? null,
  get length() {
    return store.size;
  },
};

const { state, saveStateToLocalStorage, loadStateFromLocalStorage, loadWorkoutLayoutForUser } =
  await import("../js/modules/state.js");

test("rodilloint_state no persiste currentUser", () => {
  state.currentUser = { id: 1, uuid: "A", weight: 120 };
  saveStateToLocalStorage();
  const saved = JSON.parse(store.get("rodilloint_state"));
  assert.equal("currentUser" in saved, false);
});

test("los ajustes por usuario se leen tanto por uuid como por id", () => {
  state.virtualGearSetupByUser = { "1": { chainring: 34, cog: 16 } };
  loadWorkoutLayoutForUser({ id: 1, uuid: "uuid-A" });
  assert.equal(state.virtualGearChainring, 34);
  assert.equal(state.virtualGearCog, 16);

  state.virtualGearSetupByUser = { "uuid-B": { chainring: 50, cog: 11 } };
  loadWorkoutLayoutForUser({ id: 2, uuid: "uuid-B" });
  assert.equal(state.virtualGearChainring, 50);
  assert.equal(state.virtualGearCog, 11);
});

test("un currentUser antiguo guardado en rodilloint_state se ignora al cargar", () => {
  store.set(
    "rodilloint_state",
    JSON.stringify({ currentUser: { id: 1, weight: 75 }, fontScale: 1.2 }),
  );
  state.currentUser = null;
  loadStateFromLocalStorage();
  assert.equal(state.currentUser, null);
  assert.equal(state.fontScale, 1.2);
});
