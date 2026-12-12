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

test("en descenso la velocidad cambia de forma inercial, sin saltos", () => {
  const current = 55;
  const speed = calculatePhysicsSpeedKph({
    powerWatts: 100,
    realSlopePercent: -5,
    currentSpeedKph: current,
    userWeight: 75,
  });
  assert.ok(
    Math.abs(speed - current) < 2,
    `un tick de 1 s no deberia cambiar ${current} km/h en mas de 2 km/h, dio ${speed}`,
  );
});

test("un cambio brusco de pendiente en descenso no dispara la velocidad", () => {
  const current = 45;
  const speed = calculatePhysicsSpeedKph({
    powerWatts: 100,
    realSlopePercent: -8,
    currentSpeedKph: current,
    userWeight: 75,
  });
  assert.ok(
    speed - current < 6,
    `la inercia deberia limitar el salto, ${current} -> ${speed}`,
  );
});

test("una bajada suave con pico de potencia no salta la velocidad", () => {
  // Antes solo se integraba con inercia por debajo del umbral de descenso (-3%);
  // en la banda -2..-3% un pico de potencia movia la velocidad 10-16 km/h en 1 s.
  const current = 30.7;
  const speed = calculatePhysicsSpeedKph({
    powerWatts: 362,
    realSlopePercent: -2.72,
    currentSpeedKph: current,
    userWeight: 120,
  });
  assert.ok(
    speed - current < 3,
    `la inercia deberia limitar el salto en -2.7%, ${current} -> ${speed}`,
  );
});

test("en descenso el equilibrio no depende de la velocidad de partida", () => {
  const params = {
    powerWatts: 120,
    realSlopePercent: -5,
    userWeight: 75,
    dtSeconds: 1,
  };
  let low = 20;
  let high = 70;
  for (let i = 0; i < 120; i++) {
    low = calculatePhysicsSpeedKph({ ...params, currentSpeedKph: low });
    high = calculatePhysicsSpeedKph({ ...params, currentSpeedKph: high });
  }
  assert.ok(
    Math.abs(low - high) < 0.5,
    `deberian converger al mismo equilibrio, ${low} vs ${high}`,
  );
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
