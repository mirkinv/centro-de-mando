# Centro de mando

Página diaria de Victor: estado de apps y negocios, alertas, inactividad y accesos.
- `index.html` lee `estado.json`. Claude actualiza `estado.json` cada mañana (informe de las 8:13).
- Es pública: NUNCA poner precios, proveedores, clientes, teléfonos ni claves. Solo estados y links (los links piden login).
- `mcp/`: conector MCP (asistente) para usar el Centro de mando desde Claude u otras IA. Ver `mcp/README.md`.
- Botón 💬 Asistente en `index.html`: chat que habla con `mcp/api/chat.js` en Vercel. La clave nunca va en la página: llega por `#clave=` y queda en el teléfono.
