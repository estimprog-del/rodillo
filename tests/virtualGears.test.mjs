import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_VIRTUAL_GEAR,
  MIN_VIRTUAL_GEAR,
  MAX_VIRTUAL_GEAR,
  clampVirtualGear,
  getVirtualGearRatio,
  calculateVirtualSpeedFactor,
  calculateVirtualResistanceSlope,
} from "../js/modules/virtualGears.js";

test("la marcha neutra no altera la velocidad del rodillo", () => {
  assert.equal(calculateVirtualSpeedFactor(DEFAULT_VIRTUAL_GEAR), 1);
});

test("las marchas más duras aumentan la velocidad y las más suaves la reducen", () => {
  assert.ok(calculateVirtualSpeedFactor(DEFAULT_VIRTUAL_GEAR + 1) > 1);
  assert.ok(calculateVirtualSpeedFactor(DEFAULT_VIRTUAL_GEAR - 1) < 1);
});

test("el factor de velocidad crece de forma monótona con la marcha", () => {
  let previous = 0;
  for (let gear = MIN_VIRTUAL_GEAR; gear <= MAX_VIRTUAL_GEAR; gear += 1) {
    const factor = calculateVirtualSpeedFactor(gear);
    assert.ok(
      factor > previous,
      `La marcha ${gear} debería ser más rápida que la ${gear - 1}`,
    );
    previous = factor;
  }
});

test("clampVirtualGear limita al rango válido", () => {
  assert.equal(clampVirtualGear(-5), MIN_VIRTUAL_GEAR);
  assert.equal(clampVirtualGear(999), MAX_VIRTUAL_GEAR);
  assert.equal(clampVirtualGear(Number.NaN), DEFAULT_VIRTUAL_GEAR);
});

test("cada marcha tiene una relación de desarrollo válida", () => {
  for (let gear = MIN_VIRTUAL_GEAR; gear <= MAX_VIRTUAL_GEAR; gear += 1) {
    assert.ok(getVirtualGearRatio(gear) > 0);
  }
});

test("la marcha neutra mantiene la pendiente original en llano", () => {
  assert.equal(calculateVirtualResistanceSlope(0, DEFAULT_VIRTUAL_GEAR), 0);
});

test("una marcha más dura aumenta la pendiente equivalente en llano", () => {
  assert.ok(
    calculateVirtualResistanceSlope(0, DEFAULT_VIRTUAL_GEAR + 1) >
      calculateVirtualResistanceSlope(0, DEFAULT_VIRTUAL_GEAR),
  );
});

test("la marcha neutra envía la pendiente exacta del terreno a cualquier velocidad", () => {
  for (const speed of [0, 20, 32, 50]) {
    const sent = calculateVirtualResistanceSlope(4, DEFAULT_VIRTUAL_GEAR, {
      flywheelSpeedKph: speed,
      userWeight: 80,
    });
    assert.ok(Math.abs(sent - 4) < 1e-9, `a ${speed} km/h envio ${sent}`);
  }
});

test("la compensación de resistencia crece con la velocidad del volante", () => {
  const gear = DEFAULT_VIRTUAL_GEAR + 5;
  const atRest = calculateVirtualResistanceSlope(0, gear, {
    flywheelSpeedKph: 0,
  });
  const atSpeed = calculateVirtualResistanceSlope(0, gear, {
    flywheelSpeedKph: 30,
  });
  assert.ok(atSpeed > atRest, `a 30 km/h ${atSpeed} deberia superar ${atRest}`);
});
