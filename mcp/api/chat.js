// Chat de la página del Centro de mando: Gemini (gratis) + las mismas herramientas del conector MCP.
// POST /<CLAVE>/chat  { mensajes: [{ rol: 'yo'|'asistente', texto }] }  →  { texto, herramientas }
import { HERRAMIENTAS, claveOk, leerCuerpo, cors } from '../lib/nucleo.js';

const MODELOS = [process.env.GEMINI_MODELO, 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-flash-latest'].filter(Boolean);
const MAX_VUELTAS = 5;

// Gemini no necesita "consultar_gemini" (ya es Gemini)
const USABLES = HERRAMIENTAS.filter(h => h.name !== 'consultar_gemini');
const DECLARACIONES = USABLES.map(h => {
  const props = h.inputSchema?.properties || {};
  const d = { name: h.name, description: h.description };
  if (Object.keys(props).length) {
    d.parameters = { type: 'object', properties: props };
    if (h.inputSchema.required?.length) d.parameters.required = h.inputSchema.required;
  }
  return d;
});

function instrucciones() {
  const hoy = new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'long', day: 'numeric', month: 'numeric', year: 'numeric' });
  return `Sos el asistente del Centro de mando de Victor (Tucumán, Argentina). Hoy es ${hoy}.
Reglas:
- Empezá cada respuesta con la fecha corta (ej. "11/12 ·").
- Castellano rioplatense, corto y concreto, sin pasos técnicos.
- Para saber cómo están las apps, negocios, pendientes, hilos o contactos usá SIEMPRE las herramientas; no inventes datos.
- Cuando menciones una página, hilo o contacto, poné el link directo que te dan las herramientas.
- Para mandar un mensaje a alguien, armá el link de WhatsApp con link_whatsapp; nunca digas que lo enviaste vos.
- Si te piden programar, cambiar una app o algo que no podés hacer, decí que lo pida en el chat del proyecto de Claude: https://claude.ai/code/project/chan_01Kb2UDiFJqUoV8iVyqarUJW`;
}

async function llamarGemini(contents) {
  const key = process.env.GEMINI_API_KEY;
  let ultimoError = '';
  for (const modelo of MODELOS) {
    let r;
    try {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
      signal: AbortSignal.timeout(25000), // si un modelo se cuelga, pasa al siguiente
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: instrucciones() }] },
        contents,
        tools: [{ functionDeclarations: DECLARACIONES }],
        generationConfig: { temperature: 0.4 }
      })
      });
    } catch (e) { ultimoError = `${modelo}: no respondió a tiempo`; continue; }
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    ultimoError = `${r.status}: ${j?.error?.message || 'sin detalle'}`;
    if (![404, 429, 500, 503].includes(r.status)) break; // prueba otro modelo si este no existe o está saturado
  }
  throw new Error(`Gemini respondió con error (${ultimoError})`);
}

export async function conversar(mensajes) {
  const contents = (mensajes || []).slice(-12)
    .filter(m => m && typeof m.texto === 'string' && m.texto.trim())
    .map(m => ({ role: m.rol === 'asistente' ? 'model' : 'user', parts: [{ text: m.texto.slice(0, 4000) }] }));
  if (!contents.length || contents[contents.length - 1].role !== 'user') throw new Error('Falta tu pregunta');
  const usadas = [];
  for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
    const j = await llamarGemini(contents);
    const cand = j.candidates?.[0];
    const partes = cand?.content?.parts || [];
    const llamadas = partes.filter(p => p.functionCall);
    if (!llamadas.length) {
      const texto = partes.map(p => p.text || '').join('').trim();
      return { texto: texto || 'No me salió una respuesta, probá preguntar de otra forma.', herramientas: usadas };
    }
    contents.push({ role: 'model', parts: partes });
    const respuestas = [];
    for (const p of llamadas) {
      const { name, args, id } = p.functionCall;
      const h = USABLES.find(t => t.name === name);
      let salida;
      try { salida = h ? await h.run(args || {}) : `No existe la herramienta ${name}`; }
      catch (e) { salida = `No pude: ${e.message}`; }
      usadas.push(name);
      respuestas.push({ functionResponse: { ...(id ? { id } : {}), name, response: { resultado: salida } } });
    }
    contents.push({ role: 'user', parts: respuestas });
  }
  return { texto: 'Me enredé buscando datos. Probá con una pregunta más corta.', herramientas: usadas };
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  const json = (code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(obj)); };
  if (!claveOk(req)) return json(401, { error: 'Clave incorrecta' });
  if (req.method !== 'POST') return json(405, { error: 'Usar POST' });
  if (!process.env.GEMINI_API_KEY) return json(503, { error: 'Falta conectar Gemini (variable GEMINI_API_KEY en Vercel).' });
  let cuerpo;
  try { cuerpo = await leerCuerpo(req); } catch { return json(400, { error: 'Pedido inválido' }); }
  try { return json(200, await conversar(cuerpo?.mensajes)); }
  catch (e) { return json(502, { error: e.message }); }
}
