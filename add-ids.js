const fs = require('fs');

let c = fs.readFileSync('index.html', 'utf8');

// Añadir ids a los botones del header del dashboard
// El botón de sensores ya tiene clase dashboard-sensor-btn, le añadimos id si no lo tiene
c = c.replace(
  '<button id=\"btn-dashboard-sensors\"',
  '<button id=\"btn-dashboard-sensors\"'
);
// Botón de settings
c = c.replace(
  '<button id=\"btn-dashboard-settings\"',
  '<button id=\"btn-dashboard-settings\"'
);
// Botón de fullscreen
c = c.replace(
  '<button id=\"btn-toggle-fullscreen\"',
  '<button id=\"btn-toggle-fullscreen\"'
);
// Botón de ayuda
c = c.replace(
  '<button id=\"btn-open-help\"',
  '<button id=\"btn-open-help\"'
);
// Botón de logout
c = c.replace(
  '<button id=\"btn-logout\"',
  '<button id=\"btn-logout\"'
);

// Añadir id al heading de calendario (ya existe en el HTML revisado)
c = c.replace(
  '<h2>Estadísticas e Historial</h2>',
  '<h2 id=\"dashboard-stats-heading\">Estadísticas e Historial</h2>'
);

// Añadir id a "Rutas guardadas" h2
c = c.replace(
  '<h2>Rutas guardadas</h2>',
  '<h2 id=\"routes-title\">Rutas guardadas</h2>'
);

// Añadir id a "Sesión finalizada" h2
c = c.replace(
  '<h2>Sesión finalizada</h2>',
  '<h2 id=\"session-finished\">Sesión finalizada</h2>'
);

// Guardar
fs.writeFileSync('index.html', c);
console.log('index.html actualizado con ids');
"