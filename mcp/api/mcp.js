// Conector MCP del Centro de mando de Victor ("Streamable HTTP" sin estado, respuestas JSON).
// Las herramientas viven en lib/nucleo.js (las usa también el chat de la página).
import { HERRAMIENTAS, VERSION, claveOk, leerCuerpo, cors } from '../lib/nucleo.js';
const PROTOCOLOS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

// ---------- JSON-RPC ----------
const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
const err = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

export async function atender(msg) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return err(msg?.id, -32600, 'Pedido inválido');
  const { id, method, params = {} } = msg;
  if (id === undefined) return null; // notificación: no se responde
  switch (method) {
    case 'initialize': {
      const pedido = params.protocolVersion;
      return ok(id, {
        protocolVersion: PROTOCOLOS.includes(pedido) ? pedido : PROTOCOLOS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'centro-de-mando', title: 'Centro de mando de Victor', version: VERSION },
        instructions: 'Asistente del Centro de mando de Victor (Tucumán). Respondé con la fecha primero, en castellano rioplatense, corto, y con links directos. ' +
          'Para estado y pendientes usá estado_general o pendientes_hoy; para mensajes, link_whatsapp. Nunca mandes mensajes: solo armá el link para que Victor toque Enviar. ' +
          'Si sos un hilo de Claude y dejás una decisión o tarea esperando a Victor, anotala en el momento con anotar_pendiente (con el link del hilo en hilo). Cuando Victor decida algo que los asistentes tienen que saber, guardalo con aprender (solo este asistente) o con cambiar_general (todos sus asistentes). Para la revisión diaria, mejoras_recientes muestra qué cambió en cada asistente.'
      });
    }
    case 'ping': return ok(id, {});
    case 'tools/list':
      return ok(id, { tools: HERRAMIENTAS.map(({ run, ...t }) => t) });
    case 'tools/call': {
      const h = HERRAMIENTAS.find(t => t.name === params.name);
      if (!h) return err(id, -32602, `Herramienta desconocida: ${params.name}`);
      try {
        const texto = await h.run(params.arguments || {});
        return ok(id, { content: [{ type: 'text', text: texto }], isError: false });
      } catch (e) {
        return ok(id, { content: [{ type: 'text', text: `No pude: ${e.message}` }], isError: true });
      }
    }
    case 'resources/list': return ok(id, { resources: [] });
    case 'prompts/list': return ok(id, { prompts: [] });
    default: return err(id, -32601, `Método no soportado: ${method}`);
  }
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  const json = (code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(obj)); };

  if (!process.env.CLAVE || process.env.CLAVE.length < 16) return json(500, err(null, -32000, 'Falta la variable CLAVE (mínimo 16 letras) en Vercel'));
  if (!claveOk(req)) return json(401, err(null, -32001, 'Clave incorrecta'));
  if (req.method === 'GET') { res.statusCode = 405; res.setHeader('Allow', 'POST'); return res.end(); }
  if (req.method !== 'POST') return json(405, err(null, -32000, 'Usar POST'));

  let cuerpo;
  try { cuerpo = await leerCuerpo(req); } catch { return json(400, err(null, -32700, 'JSON inválido')); }
  if (Array.isArray(cuerpo)) {
    const r = (await Promise.all(cuerpo.map(atender))).filter(Boolean);
    if (!r.length) { res.statusCode = 202; return res.end(); }
    return json(200, r);
  }
  const r = await atender(cuerpo);
  if (!r) { res.statusCode = 202; return res.end(); }
  return json(200, r);
}
