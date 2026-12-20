// Lo general que Victor setea para todos sus asistentes + registro de mejoras de cada uno.
// Lo usan el CRM y el Constructor desde sus servidores/apps, con la sesión del usuario de esa app:
//   GET  /api/general?app=crm|constructor           → { texto }  (reglas generales que le tocan)
//   POST /api/general { app, accion: 'mejora', cambio: 'nuevo'|'cambio'|'baja'|'pausa'|'activa', item }  → { ok }
// Constructor: solo el admin del sistema (Victor). CRM: solo los emails de la variable GENERAL_EMAILS de Vercel
// (separados por coma; sin la variable, nadie del CRM). El servidor del CRM manda su clave pública en x-sb-apikey.
import { leerCuerpo, cors } from '../lib/nucleo.js';
import { generalPara, registrarMejora } from '../lib/perfil.js';
import { usuarioPermitido } from './constructor.js';

const CRM_URL = 'https://fvorhbgaatgbxlanyavo.supabase.co';

async function usuarioCrm(token, apikey) {
  if (!token || !apikey) return null;
  const r = await fetch(`${CRM_URL}/auth/v1/user`, { headers: { apikey, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null;
  const u = await r.json().catch(() => null);
  return u && typeof u.id === 'string' ? u : null;
}

// Lo general es de Victor: del CRM solo pasan los emails habilitados en Vercel (nunca escritos en este repo público).
export function crmHabilitado(email) {
  const lista = String(process.env.GENERAL_EMAILS || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean);
  return !!email && lista.includes(String(email).trim().toLowerCase());
}

export default async function handler(req, res) {
  cors(res);
  res.setHeader('access-control-allow-headers', 'content-type, authorization, x-sb-apikey');
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  const json = (code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(obj)); };
  const url = new URL(req.url, 'http://x');
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  let c = {};
  if (req.method === 'POST') { try { c = (await leerCuerpo(req)) || {}; } catch { return json(400, { error: 'Pedido inválido' }); } }
  else if (req.method !== 'GET') return json(405, { error: 'Usar GET o POST' });
  const app = String(c.app || url.searchParams.get('app') || '');
  let quien = '';
  try {
    if (app === 'constructor') { const p = await usuarioPermitido(token); if (!p.ok) return json(p.status || 401, { error: p.error }); quien = 'admin'; }
    else if (app === 'crm') { const u = await usuarioCrm(token, String(req.headers['x-sb-apikey'] || '')); if (!u) return json(401, { error: 'Sesión inválida' }); if (!crmHabilitado(u.email)) return json(403, { error: 'Lo general del asistente es solo de Victor.' }); quien = String(u.email || u.id); }
    else return json(400, { error: 'Falta app' });
  } catch { return json(502, { error: 'No pude verificar el usuario.' }); }
  try {
    if (req.method === 'GET') return json(200, { texto: await generalPara(app) });
    if (c.accion !== 'mejora' || !c.item) return json(400, { error: 'Acción desconocida' });
    await registrarMejora({ asistente: app, quien, accion: String(c.cambio || 'cambio'), ...c.item });
    return json(200, { ok: true });
  } catch (e) { return json(502, { error: e.message }); }
}
