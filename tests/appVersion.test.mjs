import test from "node:test";
import assert from "node:assert/strict";

import { extractMainAssetUrl } from "../js/utils/appVersion.js";

const base = "https://estimprog.github.io/rodillo/index.html";

test("extrae el bundle principal con ruta absoluta", () => {
  const html = '<script type="module" crossorigin src="/rodillo/assets/index-BI0U5ZAp.js"></script>';
  assert.equal(
    extractMainAssetUrl(html, base),
    "https://estimprog.github.io/rodillo/assets/index-BI0U5ZAp.js",
  );
});

test("resuelve rutas relativas contra index.html", () => {
  const html = '<script type="module" src="assets/index-abc123.js"></script>';
  assert.equal(
    extractMainAssetUrl(html, base),
    "https://estimprog.github.io/rodillo/assets/index-abc123.js",
  );
});

test("reconoce el script aunque src vaya antes que type", () => {
  const html = '<script crossorigin src="assets/index-xyz.js"></script>';
  assert.equal(
    extractMainAssetUrl(html, base),
    "https://estimprog.github.io/rodillo/assets/index-xyz.js",
  );
});

test("devuelve null si no hay bundle o la entrada no es texto", () => {
  assert.equal(extractMainAssetUrl("<html><body>hola</body></html>", base), null);
  assert.equal(extractMainAssetUrl(null, base), null);
});
