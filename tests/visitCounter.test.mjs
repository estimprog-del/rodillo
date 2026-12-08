import test from "node:test";
import assert from "node:assert/strict";

import { decideCounterAction } from "../js/modules/visitCounter.js";

test("sin perfil activo el contador suma en cada carga", () => {
  assert.equal(decideCounterAction({ hasUser: false }), "hit");
  assert.equal(decideCounterAction({ hasUser: false, countedInSession: true }), "hit");
});

test("con perfil activo solo suma la primera carga de la sesión", () => {
  assert.equal(decideCounterAction({ hasUser: true, countedInSession: false }), "hit");
  assert.equal(decideCounterAction({ hasUser: true, countedInSession: true }), "get");
});
