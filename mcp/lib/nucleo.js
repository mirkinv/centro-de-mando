// Conector MCP del Centro de mando de Victor.
// Núcleo compartido por el conector MCP (api/mcp.js) y el chat de la página (api/chat.js).
// Protocolo MCP "Streamable HTTP" sin estado, respuestas JSON. Sin dependencias.
// Variables en Vercel: CLAVE (obligatoria), AGENDA (JSON privado), GEMINI_API_KEY y GEMINI_MODELO (opcionales).
// Este archivo está en un repo PÚBLICO: nunca escribir acá teléfonos, precios, proveedores ni claves.

import { leerPerfil, guardarItem, buscarItem, guardarPerfil, leerMejoras, DESTINOS } from './perfil.js';

const ESTADO_URL = process.env.ESTADO_URL || 'https://raw.githubusercontent.com/mirkinv/centro-de-mando/main/estado.json';
export const PROYECTO = 'https://claude.ai/code/project/chan_01Kb2UDiFJqUoV8iVyqarUJW';
const PAGINA = 'https://mirkinv.github.io/centro-de-mando/';
export const VERSION = '1.4.0';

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


// ---------- Pendientes propios (Vercel Blob privado; token BLOB_READ_WRITE_TOKEN lo pone Vercel) ----------
const ARCHIVO = 'notas/pendientes.json';
const hayNotas = () => !!process.env.BLOB_READ_WRITE_TOKEN;
async function leerNotas() {
  const { get } = await import('@vercel/blob');
  const r = await get(ARCHIVO, { access: 'private', useCache: false }).catch(e => { if (/not.?found/i.test(e?.message || '')) return null; throw e; });
  if (!r || !r.stream) return [];
  const txt = await new Response(r.stream).text();
  try { const a = JSON.parse(txt); return Array.isArray(a) ? a : []; } catch { return []; }
}
async function guardarNotas(lista) {
  const { put } = await import('@vercel/blob');
  await put(ARCHIVO, JSON.stringify(lista, null, 1), { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json' });
}
const hoyAr = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' });
function lineaNota(n, i) {
  const vence = n.para ? (n.para < hoyAr() ? ` · ⚠️ era para el ${n.para}` : ` · para el ${n.para}`) : '';
  return `${i + 1}. ${n.hecho ? '✅' : '📌'} ${n.texto}${n.negocio ? ` [${n.negocio}]` : ''}${vence}${n.hilo ? `\n   ${n.hilo}` : ''}`;
}
async function textoNotas(conHechos = false) {
  if (!hayNotas()) return 'La libreta de pendientes todavía no está conectada (falta el almacenamiento en Vercel).';
  const todas = await leerNotas();
  const l = todas.filter(n => conHechos || !n.hecho);
  if (!l.length) return 'No tenés pendientes anotados.';
  return l.map((n) => lineaNota(n, todas.indexOf(n))).join('\n');
}

// ---------- Herramientas ----------
export const HERRAMIENTAS = [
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
      const centro = l.length
        ? l.map((h, i) => `${i + 1}. ${EMOJI[h.nivel] || '•'} ${h.texto}${h.link ? `\n   ${h.link}` : ''}`).join('\n') + `\n(Estado del ${fechaAr(e.actualizado)})`
        : 'Nada urgente en el Centro de mando.';
      const notas = hayNotas() ? await textoNotas(false).catch(() => 'No pude leer la libreta.') : '';
      return `DEL CENTRO DE MANDO\n${centro}` + (notas ? `\n\nANOTADOS POR VOS\n${notas}` : '');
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
    name: 'anotar_pendiente',
    title: 'Anotar pendiente',
    description: 'Anota un pendiente nuevo en la libreta privada de Victor (algo que tiene que hacer o seguir). Usar cuando diga "anotá", "recordame", "tengo que…".',
    inputSchema: {
      type: 'object',
      properties: {
        texto: { type: 'string', description: 'Qué hay que hacer, corto' },
        negocio: { type: 'string', description: 'App o negocio relacionado (opcional), ej. NOA Equipa, Constructor, Piletas' },
        para: { type: 'string', description: 'Fecha límite AAAA-MM-DD (opcional)' },
        hilo: { type: 'string', description: 'Link al hilo de Claude donde se decide o sigue (opcional, https://claude.ai/...)' }
      },
      required: ['texto']
    },
    async run({ texto, negocio, para, hilo }) {
      if (!hayNotas()) return 'La libreta de pendientes todavía no está conectada (falta el almacenamiento en Vercel).';
      const t = String(texto || '').trim().slice(0, 300);
      if (!t) return 'Decime qué querés anotar.';
      const l = await leerNotas();
      const link = /^https:\/\/claude\.ai\/[^\s]{5,300}$/.test(String(hilo || '').trim()) ? String(hilo).trim() : '';
      // si ya está anotado (mismo texto sin hacer), no lo repite: le suma el link si faltaba
      const ya = l.find(x => !x.hecho && sinTildes(x.texto) === sinTildes(t));
      if (ya) { if (link && !ya.hilo) { ya.hilo = link; await guardarNotas(l); } return `Ya estaba anotado: ${lineaNota(ya, l.indexOf(ya))}`; }
      l.push({ id: Date.now().toString(36), texto: t, negocio: negocio ? String(negocio).slice(0, 60) : '', para: /^\d{4}-\d{2}-\d{2}$/.test(para || '') ? para : '', hilo: link, creado: new Date().toISOString(), hecho: null });
      await guardarNotas(l);
      return `Anotado: ${lineaNota(l[l.length - 1], l.length - 1)}`;
    }
  },
  {
    name: 'mis_pendientes',
    title: 'Mis pendientes anotados',
    description: 'Lista los pendientes que Victor fue anotando en su libreta privada (numerados). Con incluir_hechos=true muestra también los terminados.',
    inputSchema: { type: 'object', properties: { incluir_hechos: { type: 'boolean', description: 'Mostrar también los hechos' } } },
    annotations: { readOnlyHint: true },
    async run({ incluir_hechos } = {}) { return textoNotas(!!incluir_hechos); }
  },
  {
    name: 'marcar_hecho',
    title: 'Marcar pendiente como hecho',
    description: 'Marca como hecho un pendiente de la libreta, por su número (de mis_pendientes) o por una parte del texto.',
    inputSchema: { type: 'object', properties: { cual: { type: 'string', description: 'Número o parte del texto' } }, required: ['cual'] },
    async run({ cual }) {
      if (!hayNotas()) return 'La libreta de pendientes todavía no está conectada.';
      const l = await leerNotas();
      const n = /^\d+$/.test(String(cual).trim()) ? l[Number(cual) - 1] : l.find(x => !x.hecho && sinTildes(x.texto).includes(sinTildes(cual)));
      if (!n) return `No encontré "${cual}" entre tus pendientes.`;
      n.hecho = new Date().toISOString();
      await guardarNotas(l);
      return `Listo, marcado como hecho: ${n.texto}`;
    }
  },
  {
    name: 'usar_habilidad',
    title: 'Usar una habilidad',
    description: 'Trae los pasos de una habilidad del asistente (por su nombre) para seguirlos. Usar antes de hacer algo que coincide con una habilidad de la lista.',
    inputSchema: { type: 'object', properties: { nombre: { type: 'string' } }, required: ['nombre'] },
    annotations: { readOnlyHint: true },
    async run({ nombre }) {
      const l = (await leerPerfil()).filter(x => x.tipo === 'habilidad' && x.activo);
      const h = buscarItem(l, nombre);
      return h ? `HABILIDAD "${h.titulo}" (${h.cuando})\n${h.texto}` : `No hay una habilidad activa llamada "${nombre}". Activas: ${l.map(x => x.titulo).join(', ') || 'ninguna'}.`;
    }
  },
  {
    name: 'ver_conocimiento',
    title: 'Ver conocimiento y habilidades',
    description: 'Lista lo que el asistente sabe (conocimiento) y sus habilidades, con cuáles están activas.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    async run() {
      const l = await leerPerfil();
      const f = x => `${x.activo ? '✅' : '⏸️'} ${x.titulo}${x.tipo === 'habilidad' ? ` — ${x.cuando}` : ''}`;
      return `CONOCIMIENTO\n${l.filter(x => x.tipo === 'saber').map(f).join('\n') || '(nada)'}\n\nHABILIDADES\n${l.filter(x => x.tipo === 'habilidad').map(f).join('\n') || '(ninguna)'}\n\nSe edita en ${PAGINA} → 💬 Asistente → ⚙️.`;
    }
  },
  {
    name: 'aprender',
    title: 'Aprender algo (conocimiento)',
    description: 'Guarda o actualiza algo que el asistente tiene que saber siempre (una decisión, un dato, una regla, un precio). Usar cuando Victor diga "acordate que…", "de ahora en más…", o cuando un hilo de Claude decida algo que los asistentes deben saber. Si ya existe un tema con ese título, lo reemplaza.',
    inputSchema: { type: 'object', properties: { titulo: { type: 'string', description: 'Tema corto, ej. "Nombre de la fábrica de piletas"' }, texto: { type: 'string', description: 'Lo que hay que saber, completo y concreto' }, fuente: { type: 'string', description: 'Quién lo cargó: victor, claude o un hilo (opcional)' } }, required: ['titulo', 'texto'] },
    async run({ titulo, texto, fuente }) {
      if (!hayNotas()) return 'El almacenamiento todavía no está conectado.';
      const { item, nuevo } = await guardarItem({ tipo: 'saber', titulo, texto, fuente: fuente || 'victor' });
      return `${nuevo ? 'Aprendido' : 'Actualizado'}: "${item.titulo}". Lo voy a tener en cuenta en cada respuesta.`;
    }
  },
  {
    name: 'crear_habilidad',
    title: 'Crear o cambiar una habilidad',
    description: 'Crea o reemplaza una habilidad: un procedimiento con nombre, cuándo usarlo y pasos. Usar cuando Victor diga "cada vez que… hacé…" o "enseñale a…".',
    inputSchema: { type: 'object', properties: { nombre: { type: 'string' }, cuando: { type: 'string', description: 'En qué pedidos se usa' }, pasos: { type: 'string', description: 'Pasos numerados' } }, required: ['nombre', 'cuando', 'pasos'] },
    async run({ nombre, cuando, pasos }) {
      if (!hayNotas()) return 'El almacenamiento todavía no está conectado.';
      const { item, nuevo } = await guardarItem({ tipo: 'habilidad', titulo: nombre, cuando, texto: pasos, fuente: 'victor' });
      return `${nuevo ? 'Habilidad nueva' : 'Habilidad actualizada'}: "${item.titulo}".`;
    }
  },
  {
    name: 'activar_o_pausar',
    title: 'Activar o pausar conocimiento o habilidad',
    description: 'Activa o pausa (sin borrar) un tema de conocimiento o una habilidad, por su título.',
    inputSchema: { type: 'object', properties: { titulo: { type: 'string' }, activo: { type: 'boolean' } }, required: ['titulo', 'activo'] },
    async run({ titulo, activo }) {
      if (!hayNotas()) return 'El almacenamiento todavía no está conectado.';
      const l = await leerPerfil(); const x = buscarItem(l, titulo);
      if (!x) return `No encontré "${titulo}".`;
      x.activo = !!activo; x.actualizado = new Date().toISOString(); await guardarPerfil(l);
      return `${x.activo ? 'Activado' : 'Pausado'}: "${x.titulo}".`;
    }
  },
  {
    name: 'ver_general',
    title: 'Ver lo general de todos los asistentes',
    description: 'Lista lo GENERAL: conocimiento y habilidades que Victor setea para todos sus asistentes a la vez (Centro de mando, CRM y Constructor), con a cuáles aplica.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    async run() {
      const l = await leerPerfil('general');
      const f = x => `${x.activo ? '✅' : '⏸️'} [${x.tipo}] ${x.titulo} → ${(x.para || ['todos']).join(', ')}${x.tipo === 'habilidad' ? ` — ${x.cuando}` : ''}`;
      return (l.map(f).join('\n') || '(nada general todavía)') + `\n\nSe edita en ${PAGINA} → 💬 Asistente → ⚙️ → General.`;
    }
  },
  {
    name: 'cambiar_general',
    title: 'Sumar o cambiar algo general (todos los asistentes)',
    description: 'Guarda conocimiento o una habilidad GENERAL que leen todos los asistentes de Victor (o solo los elegidos en "para"). Si ya existe con ese título, lo reemplaza. Usar cuando Victor diga "para todos los asistentes…" o apruebe pasar una mejora de un asistente a los otros.',
    inputSchema: { type: 'object', properties: { tipo: { type: 'string', enum: ['saber', 'habilidad'] }, titulo: { type: 'string' }, cuando: { type: 'string', description: 'Solo habilidades: en qué pedidos se usa' }, texto: { type: 'string' }, para: { type: 'array', items: { type: 'string', enum: ['todos', ...DESTINOS] }, description: 'A qué asistentes aplica (por defecto todos)' }, activo: { type: 'boolean' } }, required: ['tipo', 'titulo', 'texto'] },
    async run({ tipo, titulo, cuando, texto, para, activo }) {
      if (!hayNotas()) return 'El almacenamiento todavía no está conectado.';
      const { item, nuevo } = await guardarItem({ tipo, titulo, cuando, texto, para: para?.length ? para : ['todos'], ...(activo === undefined ? {} : { activo }), fuente: 'victor' }, 'general');
      return `${nuevo ? 'Sumado a lo general' : 'General actualizado'}: "${item.titulo}" → ${item.para.join(', ')}. Lo leen desde la próxima pregunta.`;
    }
  },
  {
    name: 'mejoras_recientes',
    title: 'Mejoras recientes de los asistentes',
    description: 'Lista lo que se sumó, cambió, pausó o dio de baja en el conocimiento y las habilidades de cada asistente (Centro de mando, CRM, Constructor y lo general) en los últimos días. Sirve para la revisión diaria: proponer qué mejora de uno conviene pasar a lo general o a los otros.',
    inputSchema: { type: 'object', properties: { dias: { type: 'number', description: 'Cuántos días mirar (por defecto 1)' } } },
    annotations: { readOnlyHint: true },
    async run({ dias }) {
      const l = await leerMejoras(Math.min(Math.max(Number(dias) || 1, 1), 60));
      if (!l.length) return 'Sin cambios en los asistentes en ese período.';
      return l.map(x => `${x.fecha.slice(0, 10)} · ${x.asistente} · ${x.accion} ${x.tipo} "${x.titulo}"${x.cuando ? ` (cuándo: ${x.cuando})` : ''}${x.quien ? ` · por ${x.quien}` : ''}\n   ${x.texto.replace(/\n/g, ' ')}`).join('\n');
    }
  },
  {
    name: 'consultar_gemini',
    title: 'Segunda opinión de Gemini',
    description: 'Le hace una pregunta a Gemini (Google) y devuelve su respuesta, para tener una segunda opinión de otra IA. Usar solo si Victor lo pide.',
    inputSchema: { type: 'object', properties: { pregunta: { type: 'string' } }, required: ['pregunta'] },
    annotations: { readOnlyHint: true, openWorldHint: true },
    async run({ pregunta }) {
      let j, modelo;
      try {
        ({ j, modelo } = await pedirGemini({
          systemInstruction: { parts: [{ text: 'Respondé en castellano rioplatense, corto y concreto.' }] },
          contents: [{ role: 'user', parts: [{ text: pregunta }] }]
        }));
      } catch (e) { return `${e.message} (${e.detalle || ''})`; }
      const t = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
      return t ? `Gemini (${modelo}) dice:\n${t}` : 'Gemini no devolvió texto.';
    }
  }
];

// ---------- Gemini compartido (chat, Constructor y consultar_gemini) ----------
// Prueba los modelos en orden, empezando por el último que anduvo; si todos fallan, espera y reintenta una vez.
// gemini-flash-latest se cuelga cuando hay mucha demanda: va último y con menos tiempo.
const MODELOS_GEMINI = [process.env.GEMINI_MODELO, 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-flash-latest'].filter(Boolean);
const ESPERA_MS = { 'gemini-flash-latest': 15000 };
let modeloQueAnduvo = '';
const dormir = ms => new Promise(r => setTimeout(r, ms));
export async function pedirGemini(cuerpo, { vueltas = 2, maxMs = 45000 } = {}) {
  const limite = Date.now() + maxMs; // nunca dejar al teléfono esperando más de ~45 s
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('Falta conectar la IA (GEMINI_API_KEY en Vercel).');
  const errores = [];
  for (let v = 0; v < vueltas; v++) {
    if (v) { if (limite - Date.now() < 8000) break; await dormir(2500); }
    const orden = modeloQueAnduvo ? [modeloQueAnduvo, ...MODELOS_GEMINI.filter(m => m !== modeloQueAnduvo)] : MODELOS_GEMINI;
    for (const modelo of orden) {
      const queda = limite - Date.now();
      if (queda < 3000) { v = vueltas; break; }
      let r;
      try {
        r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
          signal: AbortSignal.timeout(Math.min(ESPERA_MS[modelo] || 20000, queda)),
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify(cuerpo)
        });
      } catch { errores.push(`${modelo}: tardó demasiado`); continue; }
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.candidates?.length) { modeloQueAnduvo = modelo; return { j, modelo }; }
      errores.push(`${modelo}: ${r.status} ${j?.error?.status || (r.ok ? 'sin respuesta' : '')}`.trim());
      if (!r.ok && ![404, 408, 429, 500, 502, 503, 504].includes(r.status)) { v = vueltas; break; } // error del pedido: reintentar no sirve
    }
  }
  console.error('Gemini falló:', errores.join(' | '));
  const e = new Error('La IA de Google está saturada en este momento. Probá de nuevo en un minuto.');
  e.detalle = errores.join(' | ');
  throw e;
}

export function claveOk(req) {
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

export async function leerCuerpo(req) {
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body || 'null') : req.body;
  const partes = [];
  for await (const p of req) partes.push(p);
  const s = Buffer.concat(partes).toString('utf8');
  return s ? JSON.parse(s) : null;
}


export function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization, mcp-protocol-version, mcp-session-id, x-clave');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
}
