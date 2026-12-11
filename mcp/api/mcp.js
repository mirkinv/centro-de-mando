// Conector MCP del Centro de mando de Victor.
// Protocolo MCP "Streamable HTTP" sin estado, respuestas JSON. Sin dependencias.
// Variables en Vercel: CLAVE (obligatoria), AGENDA (JSON privado), GEMINI_API_KEY y GEMINI_MODELO (opcionales).
// Este archivo está en un repo PÚBLICO: nunca escribir acá teléfonos, precios, proveedores ni claves.

const ESTADO_URL = process.env.ESTADO_URL || 'https://raw.githubusercontent.com/mirkinv/centro-de-mando/main/estado.json';
const PROYECTO = 'https://claude.ai/code/project/chan_01Kb2UDiFJqUoV8iVyqarUJW';
const PAGINA = 'https://mirkinv.github.io/centro-de-mando/';
const VERSION = '1.0.0';
const PROTOCOLOS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const EMOJI = { verde: '🟢', amarillo: '🟡', rojo: '🔴' };
const sinTildes = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const linkHilo = id => `${PROYECTO}?thread=${id}`;

async function leerEstado() {
  const r = await fetch(`${ESTADO_URL}?t=${Date.now()}`, { headers: { 'cache-control': 'no-cache' } });
  if (!r.ok) throw new Error(`No pude leer el estado (${r.status})`);
  return r.json();
}

function leerAgenda() {
  try {
    const a = JSON.parse(process.env.AGENDA || '[]');
    return Array.isArray(a) ? a : [];
  } catch { return []; }
}

// Teléfono argentino → formato wa.me (549 + área + número)
function telWa(tel) {
  let t = String(tel || '').replace(/\D/g, '');
  if (t.startsWith('549')) return t;
  if (t.startsWith('54')) t = t.slice(2);
  if (t.startsWith('0')) t = t.slice(1);
  // Con 15 (12 dígitos, ej. 381 15 5551234) se saca el 15; con 10 dígitos ya está bien.
  if (t.length === 12) t = t.replace(/^(\d{2,4})15(\d{6,8})$/, '$1$2');
  return '549' + t;
}
const linkWa = (tel, texto) => `https://wa.me/${telWa(tel)}${texto ? '?text=' + encodeURIComponent(texto) : ''}`;

const fechaAr = iso => {
  try { return new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' }); }
  catch { return iso; }
};
const diasDesde = f => f ? Math.floor((Date.now() - new Date(f + 'T12:00:00-03:00')) / 864e5) : null;

function lineaItem(x) {
  const d = diasDesde(x.ultimo);
  return `${EMOJI[x.estado] || '⚪'} ${x.nombre}: ${x.detalle || ''}` +
    (d != null ? ` (último movimiento hace ${d} día${d === 1 ? '' : 's'})` : '') +
    (x.vence ? ` · vence ${x.vence}` : '') + (x.link ? `\n   ${x.link}` : '');
}

function buscar(lista, nombre) {
  const q = sinTildes(nombre);
  return (lista || []).filter(x => sinTildes(x.nombre).includes(q) || q.includes(sinTildes(x.nombre)));
}

// ---------- Herramientas ----------
const HERRAMIENTAS = [
  {
    name: 'estado_general',
    title: 'Estado general',
    description: 'Resumen del Centro de mando de Victor: pendientes de hoy, estado de cada app y negocio, y cuándo se actualizó. Usar cuando pregunte "¿cómo va todo?" o "¿qué hay?".',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    async run() {
      const e = await leerEstado();
      const hoy = (e.hoy || []).map(h => `${EMOJI[h.nivel] || '•'} ${h.texto}${h.link ? `\n   ${h.link}` : ''}`).join('\n') || 'Nada urgente.';
      return [
        `Centro de mando (actualizado el ${fechaAr(e.actualizado)})`,
        e.frase ? `"${e.frase}"` : '',
        `\nPARA HOY\n${hoy}`,
        `\nAPPS\n${(e.apps || []).map(lineaItem).join('\n')}`,
        `\nNEGOCIOS\n${(e.negocios || []).map(lineaItem).join('\n')}`,
        `\nPágina: ${PAGINA}`
      ].filter(Boolean).join('\n');
    }
  },
  {
    name: 'pendientes_hoy',
    title: 'Pendientes de hoy',
    description: 'Lista de lo que Victor tiene que hacer hoy, de más urgente (rojo) a menos, con el link directo de cada cosa.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    async run() {
      const e = await leerEstado();
      const orden = { rojo: 0, amarillo: 1, verde: 2 };
      const l = [...(e.hoy || [])].sort((a, b) => (orden[a.nivel] ?? 3) - (orden[b.nivel] ?? 3));
      if (!l.length) return 'Hoy no hay pendientes anotados.';
      return l.map((h, i) => `${i + 1}. ${EMOJI[h.nivel] || '•'} ${h.texto}${h.link ? `\n   ${h.link}` : ''}`).join('\n') +
        `\n\n(Estado del ${fechaAr(e.actualizado)})`;
    }
  },
  {
    name: 'ver_app_o_negocio',
    title: 'Ver una app o negocio',
    description: 'Detalle de una app (Control Constructor, CRM vendedor, Inmex, ERP Obras, Agro Pulso…) o un negocio (NOA Equipa, Piletas, KAMPUS…): estado, último movimiento, hilos de trabajo y accesos con links.',
    inputSchema: { type: 'object', properties: { nombre: { type: 'string', description: 'Nombre o parte del nombre, ej. "constructor" o "noa"' } }, required: ['nombre'] },
    annotations: { readOnlyHint: true },
    async run({ nombre }) {
      const e = await leerEstado();
      const res = [...buscar(e.apps, nombre), ...buscar(e.negocios, nombre), ...buscar(e.oportunidades, nombre)];
      if (!res.length) {
        const todos = [...(e.apps || []), ...(e.negocios || [])].map(x => x.nombre).join(', ');
        return `No encontré "${nombre}". Hay: ${todos}.`;
      }
      return res.map(x => {
        const hilos = (x.hilos || []).map(([t, id]) => `   • ${t}: ${linkHilo(id)}`).join('\n');
        const acc = (x.accesos || []).map(([t, u]) => `   • ${t}: ${u}`).join('\n');
        return lineaItem(x) + (hilos ? `\n  Hilos:\n${hilos}` : '') + (acc ? `\n  Accesos:\n${acc}` : '');
      }).join('\n\n');
    }
  },
  {
    name: 'hilos_y_accesos',
    title: 'Hilos y accesos',
    description: 'Links directos a los hilos abiertos del proyecto de Claude y a las páginas útiles (mapa, catálogos, tableros). Opcionalmente filtra por una palabra.',
    inputSchema: { type: 'object', properties: { buscar: { type: 'string', description: 'Palabra para filtrar (opcional)' } } },
    annotations: { readOnlyHint: true },
    async run({ buscar: q } = {}) {
      const e = await leerEstado();
      const f = sinTildes(q || '');
      const ok = t => !f || sinTildes(t).includes(f);
      const hilos = (e.hilos_abiertos || []).filter(([t]) => ok(t)).map(([t, id]) => `• ${t}: ${linkHilo(id)}`);
      const acc = (e.accesos || []).filter(([t]) => ok(t)).map(([t, u]) => `• ${t}: ${u}`);
      const out = [];
      if (hilos.length) out.push(`HILOS ABIERTOS\n${hilos.join('\n')}`);
      if (acc.length) out.push(`ACCESOS\n${acc.join('\n')}`);
      out.push(`Chat del proyecto: ${PROYECTO}`);
      return out.join('\n\n');
    }
  },
  {
    name: 'buscar_contacto',
    title: 'Buscar contacto',
    description: 'Busca en la agenda privada de Victor (NOA Equipa, Piletas, etc.) y devuelve el número y el link de WhatsApp. Sin nombre, lista toda la agenda.',
    inputSchema: { type: 'object', properties: { nombre: { type: 'string', description: 'Nombre o parte (opcional)' } } },
    annotations: { readOnlyHint: true },
    async run({ nombre } = {}) {
      const ag = leerAgenda();
      if (!ag.length) return 'La agenda está vacía: falta cargar la variable AGENDA en Vercel.';
      const q = sinTildes(nombre || '');
      const res = ag.filter(c => !q || sinTildes(`${c.nombre} ${c.nota || ''}`).includes(q));
      if (!res.length) return `No encontré "${nombre}". Hay: ${ag.map(c => c.nombre).join(', ')}.`;
      return res.map(c => `• ${c.nombre}: ${c.tel}${c.nota ? ` (${c.nota})` : ''}\n  WhatsApp: ${linkWa(c.tel)}`).join('\n');
    }
  },
  {
    name: 'link_whatsapp',
    title: 'Armar link de WhatsApp',
    description: 'Arma un link de WhatsApp con el mensaje ya cargado, para que Victor solo toque Enviar. El destino puede ser un número o un nombre de la agenda.',
    inputSchema: {
      type: 'object',
      properties: {
        para: { type: 'string', description: 'Número (ej. 3815551234) o nombre de la agenda' },
        texto: { type: 'string', description: 'Mensaje a enviar' }
      },
      required: ['para', 'texto']
    },
    annotations: { readOnlyHint: true },
    async run({ para, texto }) {
      let tel = para;
      if (!/\d{6,}/.test(String(para).replace(/\D/g, ''))) {
        const q = sinTildes(para);
        const c = leerAgenda().find(x => sinTildes(`${x.nombre} ${x.nota || ''}`).includes(q));
        if (!c) return `No tengo a "${para}" en la agenda. Pasame el número.`;
        tel = c.tel;
      }
      return `Tocá para enviar:\n${linkWa(tel, texto)}`;
    }
  },
  {
    name: 'consultar_gemini',
    title: 'Segunda opinión de Gemini',
    description: 'Le hace una pregunta a Gemini (Google) y devuelve su respuesta, para tener una segunda opinión de otra IA. Usar solo si Victor lo pide.',
    inputSchema: { type: 'object', properties: { pregunta: { type: 'string' } }, required: ['pregunta'] },
    annotations: { readOnlyHint: true, openWorldHint: true },
    async run({ pregunta }) {
      const key = process.env.GEMINI_API_KEY;
      if (!key) return 'Gemini no está conectado: falta la variable GEMINI_API_KEY en Vercel.';
      const modelo = process.env.GEMINI_MODELO || 'gemini-2.5-flash';
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: 'Respondé en castellano rioplatense, corto y concreto.' }] },
          contents: [{ role: 'user', parts: [{ text: pregunta }] }]
        })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return `Gemini respondió con error (${r.status}): ${j?.error?.message || 'sin detalle'}`;
      const t = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
      return t ? `Gemini (${modelo}) dice:\n${t}` : 'Gemini no devolvió texto.';
    }
  }
];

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
          'Para estado y pendientes usá estado_general o pendientes_hoy; para mensajes, link_whatsapp. Nunca mandes mensajes: solo armá el link para que Victor toque Enviar.'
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

function claveOk(req) {
  const CLAVE = process.env.CLAVE;
  if (!CLAVE || CLAVE.length < 16) return false;
  const url = new URL(req.url, 'http://x');
  const dada = url.searchParams.get('clave') || req.query?.clave ||
    (req.headers.authorization || '').replace(/^Bearer\s+/i, '') ||
    req.headers['x-clave'] || '';
  if (dada.length !== CLAVE.length) return false;
  let d = 0;
  for (let i = 0; i < CLAVE.length; i++) d |= dada.charCodeAt(i) ^ CLAVE.charCodeAt(i);
  return d === 0;
}

async function leerCuerpo(req) {
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body || 'null') : req.body;
  const partes = [];
  for await (const p of req) partes.push(p);
  const s = Buffer.concat(partes).toString('utf8');
  return s ? JSON.parse(s) : null;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization, mcp-protocol-version, mcp-session-id, x-clave');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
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
