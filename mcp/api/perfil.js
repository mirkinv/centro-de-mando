// Editor de conocimiento y habilidades del asistente del Centro de mando (lo usa la página).
// GET  /<CLAVE>/perfil                         → { items }
// POST /<CLAVE>/perfil { accion: 'guardar', item } | { accion: 'borrar', id }  → { items }
// Con ?cual=general (o /<CLAVE>/general) edita lo GENERAL: lo que leen los tres asistentes.
import { claveOk, leerCuerpo, cors } from '../lib/nucleo.js';
import { leerPerfil, guardarItem, borrarItem, LIMITES } from '../lib/perfil.js';

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  const json = (code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(obj)); };
  if (!claveOk(req)) return json(401, { error: 'Clave incorrecta' });
  const cual = new URL(req.url, 'http://x').searchParams.get('cual') === 'general' ? 'general' : 'centro';
  try {
    if (req.method === 'GET') return json(200, { items: await leerPerfil(cual), limites: LIMITES, cual });
    if (req.method !== 'POST') return json(405, { error: 'Usar GET o POST' });
    const c = await leerCuerpo(req);
    if (c?.accion === 'guardar') { const r = await guardarItem({ ...c.item, fuente: c.item?.fuente || 'victor' }, cual); return json(200, { items: r.lista }); }
    if (c?.accion === 'borrar') return json(200, { items: await borrarItem(String(c.id || ''), cual) });
    return json(400, { error: 'Acción desconocida' });
  } catch (e) { return json(400, { error: e.message }); }
}
