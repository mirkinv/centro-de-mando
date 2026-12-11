// Asistente dentro del Control Constructor (1.33.0).
// POST /api/constructor  Authorization: Bearer <sesión de Supabase del Constructor>
//   { empresa, datos, mensajes: [{ rol: 'yo'|'asistente', texto }] }  →  { texto }
// - La clave de Gemini queda acá (Vercel), nunca en el teléfono.
// - Solo responde a un usuario con sesión válida del Constructor; por ahora solo al admin del sistema (Victor).
// - Los datos los arma la app con lo que ese usuario ya puede ver (RLS por empresa): no se lee la base desde acá.
import { leerCuerpo, cors } from '../lib/nucleo.js';

const SB_URL = 'https://tgyleckvjeqpndhhjksq.supabase.co';
const SB_KEY = 'sb_publishable_UXMhInXTsm9TCI_xgIpbZw_BBF_Krfj'; // clave pública (la misma que usa la app)
const MODELOS = [process.env.GEMINI_MODELO, 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-flash-latest'].filter(Boolean);
const MAX_DATOS = 60000;

async function usuarioPermitido(token) {
  if (!token) return { ok: false, error: 'Entrá de nuevo a la app.' };
  const h = { apikey: SB_KEY, authorization: `Bearer ${token}` };
  const u = await fetch(`${SB_URL}/auth/v1/user`, { headers: h, signal: AbortSignal.timeout(8000) });
  if (!u.ok) return { ok: false, error: 'Tu sesión venció: entrá de nuevo a la app.' };
  const r = await fetch(`${SB_URL}/rest/v1/rpc/es_admin_sistema`, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(8000) });
  const adm = r.ok ? await r.json().catch(() => false) : false;
  if (adm !== true) return { ok: false, status: 403, error: 'El asistente todavía no está habilitado para tu empresa.' };
  return { ok: true };
}

function instrucciones(empresa, datos) {
  const hoy = new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'long', day: 'numeric', month: 'numeric', year: 'numeric' });
  return `Sos el asistente de la app Control Constructor para la empresa "${empresa}". Hoy es ${hoy}.
Reglas:
- Empezá cada respuesta con la fecha corta (ej. "11/12 ·").
- Castellano rioplatense, corto, concreto y ordenado por urgencia. Usá viñetas cortas.
- Respondé SOLO con los DATOS DE LA EMPRESA de abajo. Si algo no está, decí que no lo tenés cargado; nunca inventes nombres, montos ni fechas.
- Si en los datos no hay importes es porque este usuario no ve la plata: no hables de plata.
- Para que alguien haga algo, armá un link de WhatsApp con el texto cargado: https://wa.me/NUMERO?text=TEXTO (NUMERO = el "whatsapp" de los datos, TEXTO con %20 en lugar de espacios). Nunca digas que lo mandaste vos.
- No podés cargar, cambiar ni borrar nada en la app: decí en qué pantalla hacerlo (Inicio, Obras, Cargar, Nómina, Más).
- Los montos son en pesos argentinos salvo que diga US$.

DATOS DE LA EMPRESA (armados por la app al momento de la pregunta):
${datos}`;
}

async function llamarGemini(sistema, contents) {
  let ultimoError = '';
  for (const modelo of MODELOS) {
    let r;
    try {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
        signal: AbortSignal.timeout(25000),
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: sistema }] }, contents, generationConfig: { temperature: 0.3 } })
      });
    } catch { ultimoError = `${modelo}: no respondió a tiempo`; continue; }
    const j = await r.json().catch(() => ({}));
    if (r.ok) return (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
    ultimoError = `${r.status}: ${j?.error?.message || 'sin detalle'}`;
    if (![404, 429, 500, 503].includes(r.status)) break;
  }
  throw new Error(`La IA no respondió (${ultimoError}). Probá de nuevo en un rato.`);
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  const json = (code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(obj)); };
  if (req.method !== 'POST') return json(405, { error: 'Usar POST' });
  if (!process.env.GEMINI_API_KEY) return json(503, { error: 'Falta conectar la IA.' });
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  try {
    const p = await usuarioPermitido(token);
    if (!p.ok) return json(p.status || 401, { error: p.error });
  } catch { return json(502, { error: 'No pude verificar tu usuario. Probá de nuevo.' }); }
  let c;
  try { c = await leerCuerpo(req); } catch { return json(400, { error: 'Pedido inválido' }); }
  const contents = (c?.mensajes || []).slice(-12)
    .filter(m => m && typeof m.texto === 'string' && m.texto.trim())
    .map(m => ({ role: m.rol === 'asistente' ? 'model' : 'user', parts: [{ text: m.texto.slice(0, 3000) }] }));
  if (!contents.length || contents[contents.length - 1].role !== 'user') return json(400, { error: 'Falta tu pregunta' });
  try {
    const texto = await llamarGemini(instrucciones(String(c.empresa || 'tu empresa').slice(0, 120), String(c.datos || '(sin datos)').slice(0, MAX_DATOS)), contents);
    return json(200, { texto: texto || 'No me salió una respuesta, probá preguntar de otra forma.' });
  } catch (e) { return json(502, { error: e.message }); }
}
