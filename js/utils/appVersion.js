/**
 * Extrae la URL del bundle principal de un index.html de producción.
 * Sirve para detectar despliegues nuevos comparándola con el asset que está
 * ejecutando la app. Devuelve null si no hay un script reconocible.
 */
export function extractMainAssetUrl(html, baseUrl = "https://example.com/") {
  if (typeof html !== "string") return null;
  const match = html.match(/<script[^>]+type="module"[^>]+src="([^"]+)"[^>]*>/i)
    || html.match(/<script[^>]+src="([^"]*assets\/index-[^"]+\.js)"[^>]*>/i);
  if (!match) return null;
  try {
    return new URL(match[1], baseUrl).href;
  } catch (e) {
    return null;
  }
}
