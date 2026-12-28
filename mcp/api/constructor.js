// Asistente dentro del Control Constructor (1.33.0).
// POST /api/constructor  Authorization: Bearer <sesión de Supabase del Constructor>
//   { empresa, empresaId, datos, guia, mensajes: [{ rol: 'yo'|'asistente', texto }] }  →  { texto, usadas, tope }
// - La clave de Gemini queda acá (Vercel), nunca en el teléfono.
// - Desde el 20/12 (Constructor 1.37.0): responde a empresas Premium (o en prueba) con tope de preguntas por día.
//   Antes de llamar a Gemini se llama a usar_asistente(empresaId) en la base con la sesión del usuario: revisa
//   membresía, plan y tope, y anota la pregunta. El admin del sistema (Victor) no tiene tope.
// - Los datos los arma la app con lo que ese usuario ya puede ver (RLS por empresa): no se lee la base desde acá.
import { leerCuerpo, cors, pedirGemini } from '../lib/nucleo.js';
import { textoPerfilEnviado, generalPara } from '../lib/perfil.js';

const SB_URL = 'https://tgyleckvjeqpndhhjksq.supabase.co';
const SB_KEY = 'sb_publishable_UXMhInXTsm9TCI_xgIpbZw_BBF_Krfj'; // clave pública (la misma que usa la app)
const MAX_DATOS = 60000;
const MAX_GUIA = 16000; // partes del manual que corresponden a la pregunta (Constructor 1.40.1)

export async function usuarioPermitido(token) {
  if (!token) return { ok: false, error: 'Entrá de nuevo a la app.' };
  const h = { apikey: SB_KEY, authorization: `Bearer ${token}` };
  const u = await fetch(`${SB_URL}/auth/v1/user`, { headers: h, signal: AbortSignal.timeout(8000) });
  if (!u.ok) return { ok: false, error: 'Tu sesión venció: entrá de nuevo a la app.' };
  const r = await fetch(`${SB_URL}/rest/v1/rpc/es_admin_sistema`, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(8000) });
  const adm = r.ok ? await r.json().catch(() => false) : false;
  if (adm !== true) return { ok: false, status: 403, error: 'El asistente todavía no está habilitado para tu empresa.' };
  return { ok: true };
}

const RPC_MSG = {
  sesion: [401, 'Tu sesión venció: entrá de nuevo a la app.'],
  empresa: [403, 'No sos parte de esta empresa.'],
  plan: [403, 'El asistente viene con el plan Premium. Lo podés sumar desde Más → Tu plan.'],
};
// Revisa sesión + plan + tope en la base y anota la pregunta (función usar_asistente, migración 044).
export async function permisoEmpresa(token, empresaId) {
  if (!token) return { ok: false, status: 401, error: 'Entrá de nuevo a la app.' };
  if (!/^[0-9a-f-]{36}$/i.test(String(empresaId || ''))) return usuarioPermitido(token); // app vieja: solo admin
  const r = await fetch(`${SB_URL}/rest/v1/rpc/usar_asistente`, {
    method: 'POST', headers: { apikey: SB_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ p_empresa: empresaId }), signal: AbortSignal.timeout(8000),
  });
  if (r.status === 401) return { ok: false, status: 401, error: RPC_MSG.sesion[1] };
  if (!r.ok) return { ok: false, status: 502, error: 'No pude revisar tu plan. Probá de nuevo.' };
  const j = await r.json().catch(() => null);
  if (j?.ok) return { ok: true, usadas: j.usadas, tope: j.tope };
  if (j?.motivo === 'tope') return { ok: false, status: 429, error: `Tu empresa ya hizo las ${j.tope} preguntas de hoy. Mañana seguimos.`, usadas: j.usadas, tope: j.tope };
  const [st, msg] = RPC_MSG[j?.motivo] || [403, 'El asistente no está habilitado para tu empresa.'];
  return { ok: false, status: st, error: msg, motivo: j?.motivo };
}

export function instrucciones(empresa, datos, perfil = '', guia = '') {
  const hoy = new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'long', day: 'numeric', month: 'numeric', year: 'numeric' });
  return `Sos el asistente de la app Control Constructor para la empresa "${empresa}". Hoy es ${hoy}.
Reglas:
- Empezá cada respuesta con la fecha corta (ej. "11/12 ·").
- Castellano rioplatense, corto, concreto y ordenado por urgencia. Usá viñetas cortas.
- Respondé SOLO con los DATOS DE LA EMPRESA${guia ? ' y la GUÍA DE LA APP' : ''} de abajo; nunca inventes nombres, montos ni fechas.
- Contestá primero lo que te preguntaron, con los datos concretos (qué, cuánto, cuándo, quién). Buscá en todas las secciones antes de decir que algo no está.
- Si algo no está, decilo en una línea, mostrá lo más parecido que sí tengas y explicá cómo verlo o cargarlo. No contestes solo "no lo tengo".
- Nunca digas que no hay movimientos, asistencias o gastos cargados solo porque no ves la sección en los datos: decí que no la recibiste.
${guia ? `- Si preguntan por los últimos movimientos, listá hasta 10 de "Últimos movimientos cargados" (fecha, qué, importe si está y obra). Si preguntan solo por asistencias, gastos, etc., listá solo esos.
- Si la GUÍA trae la lista INFORMES y la pregunta es sobre movimientos, asistencias, gastos, avances, planilla diaria, cobros o pagos, contestá corto y cerrá con el botón del informe, exactamente así: [Ver el informe: TÍTULO](informe:CODIGO:PERIODO). Usá solo códigos de esa lista.
` : `- Esta app está desactualizada: no te manda los movimientos ni la guía. Si preguntan por últimos movimientos, asistencias o gastos, o cómo se hace algo, pediles que cierren y vuelvan a abrir la app (en la compu, Ctrl + F5) y pregunten de nuevo.
`}- Si en los datos no hay importes es porque este usuario no ve la plata: no hables de plata.
- Para que alguien haga algo, armá un link de WhatsApp con el texto cargado: https://wa.me/NUMERO?text=TEXTO (NUMERO = el "whatsapp" de los datos, TEXTO con %20 en lugar de espacios). Nunca digas que lo mandaste vos.
- No podés cargar, cambiar ni borrar nada en la app: decí en qué pantalla hacerlo (Inicio, Obras, Cargar, Nómina, Más).${guia ? `
- Si preguntan cómo se hace algo, o hay que ir a una pantalla, da los pasos numerados y cortos según la GUÍA DE LA APP, con los nombres exactos de los botones; no inventes botones ni pantallas. Cerrá con un solo link a esa parte del manual, exactamente así: [Ver la guía: TÍTULO](guia:CODIGO), con un código del índice.
- La guía explica cómo funciona la app; no la uses como datos de la empresa.` : ''}
- Los montos son en pesos argentinos salvo que diga US$.${perfil}

${guia ? `GUÍA DE LA APP (manual):\n${guia}\n\n` : ''}DATOS DE LA EMPRESA (armados por la app al momento de la pregunta):
${datos}`;
}

async function llamarGemini(sistema, contents) {
  const { j } = await pedirGemini({ systemInstruction: { parts: [{ text: sistema }] }, contents, generationConfig: { temperature: 0.3 } });
  return (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  const json = (code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(obj)); };
  if (req.method !== 'POST') return json(405, { error: 'Usar POST' });
  if (!process.env.GEMINI_API_KEY) return json(503, { error: 'Falta conectar la IA.' });
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  let c;
  try { c = await leerCuerpo(req); } catch { return json(400, { error: 'Pedido inválido' }); }
  const contents = (c?.mensajes || []).slice(-12)
    .filter(m => m && typeof m.texto === 'string' && m.texto.trim())
    .map(m => ({ role: m.rol === 'asistente' ? 'model' : 'user', parts: [{ text: m.texto.slice(0, 3000) }] }));
  if (!contents.length || contents[contents.length - 1].role !== 'user') return json(400, { error: 'Falta tu pregunta' });
  // la pregunta se cuenta recién acá (ya sabemos que es válida)
  let p;
  try {
    p = await permisoEmpresa(token, c?.empresaId);
    if (!p.ok) return json(p.status || 401, { error: p.error, motivo: p.motivo, usadas: p.usadas, tope: p.tope });
  } catch { return json(502, { error: 'No pude verificar tu usuario. Probá de nuevo.' }); }
  try {
    const texto = await llamarGemini(instrucciones(String(c.empresa || 'tu empresa').slice(0, 120), String(c.datos || '(sin datos)').slice(0, MAX_DATOS), (await generalPara('constructor')) + textoPerfilEnviado(c.perfil), String(c.guia || '').slice(0, MAX_GUIA)), contents);
    return json(200, { texto: texto || 'No me salió una respuesta, probá preguntar de otra forma.', usadas: p.usadas ?? null, tope: p.tope ?? null });
  } catch (e) { return json(502, { error: e.message }); }
}
