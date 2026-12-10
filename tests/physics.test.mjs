import test from "node:test";
import assert from "node:assert/strict";

import {
  calculatePhysicsSpeedKph,
  calculateDescentTerminalSpeed,
} from "../js/core/physics.js";

test("200 W en llano da una velocidad plausible (28-36 km/h)", () => {
  const speed = calculatePhysicsSpeedKph({
    powerWatts: 200,
    realSlopePercent: 0,
    currentSpeedKph: 30,
  });
  assert.ok(speed > 28 && speed < 36, `velocidad inesperada: ${speed}`);
});

test("sin potencia en subida la velocidad decae desde la actual", () => {
  const speed = calculatePhysicsSpeedKph({
    powerWatts: 0,
    realSlopePercent: 5,
    currentSpeedKph: 25,
  });
  assert.ok(speed < 25, `deberia decelerar, dio ${speed}`);
  assert.ok(speed >= 0);
});

test("mas pendiente reduce la velocidad a igual potencia", () => {
  const flat = calculatePhysicsSpeedKph({
    powerWatts: 200,
    realSlopePercent: 0,
    currentSpeedKph: 30,
  });
  const climb = calculatePhysicsSpeedKph({
    powerWatts: 200,
    realSlopePercent: 6,
    currentSpeedKph: 30,
  });
  assert.ok(climb < flat, `subida ${climb} deberia ser menor que llano ${flat}`);
});

test("en descenso sin potencia converge hacia la velocidad terminal", () => {
  const terminal = calculateDescentTerminalSpeed(-6, 75);
  const speed = calculatePhysicsSpeedKph({
    powerWatts: 0,
    realSlopePercent: -6,
    currentSpeedKph: 10,
  });
  assert.ok(speed > 10, `deberia acelerar, dio ${speed}`);
  assert.ok(speed <= terminal + 0.01, `no deberia superar la terminal ${terminal}, dio ${speed}`);
});

test("pedalear en descenso desde velocidad baja no se queda en 0", () => {
  // Regresion: Newton divergia a negativo al inicio de rutas que empiezan en bajada.
  const speed = calculatePhysicsSpeedKph({
    powerWatts: 180,
    realSlopePercent: -6,
    currentSpeedKph: 0,
  });
  assert.ok(speed > 5, `deberia avanzar, dio ${speed}`);
});

test("con poca potencia en descenso la velocidad se queda junto al freewheeling", () => {
  const terminal = calculateDescentTerminalSpeed(-3.5, 75);
  const speed = calculatePhysicsSpeedKph({
    powerWatts: 20,
    realSlopePercent: -3.5,
    currentSpeedKph: terminal,
    userWeight: 75,
  });
  assert.ok(
    Math.abs(speed - terminal) < 1,
    `${speed} deberia estar cerca de la terminal ${terminal}`,
  );
});

test("pedalear en descenso supera la velocidad terminal", () => {
  const terminal = calculateDescentTerminalSpeed(-6, 75);
  const speed = calculatePhysicsSpeedKph({
    powerWatts: 300,
    realSlopePercent: -6,
    currentSpeedKph: terminal,
  });
  assert.ok(speed > terminal, `pedaleando deberia ir por encima de ${terminal}, dio ${speed}`);
});

test("nunca devuelve valores negativos ni no finitos", () => {
  for (const power of [0, -50, 100, 1500]) {
    for (const slope of [-15, -3, 0, 4, 20]) {
      const speed = calculatePhysicsSpeedKph({
        powerWatts: power,
        realSlopePercent: slope,
        currentSpeedKph: 20,
      });
      assert.ok(Number.isFinite(speed) && speed >= 0, `P=${power} S=${slope} -> ${speed}`);
    }
  }
});
