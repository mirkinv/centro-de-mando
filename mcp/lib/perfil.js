// Conocimiento y habilidades del asistente del Centro de mando (configurables).
// Mismo formato en los tres asistentes (Centro de mando, CRM y Constructor):
//   { id, tipo: 'saber' | 'habilidad', titulo, cuando, texto, activo, actualizado, fuente }
// - saber: algo que el asistente tiene que tener presente siempre (va entero en cada consulta).
// - habilidad: un procedimiento con nombre y "cuándo usarla" (formato Agent Skills / SKILL.md:
//   name + description siempre a la vista, las instrucciones se cargan solo cuando hacen falta).
// Se guarda en Vercel Blob PRIVADO (perfil/centro.json). Este repo es público: acá solo van los textos de arranque, sin datos privados.

// 'centro' = el asistente propio del Centro de mando; 'general' = lo que Victor setea para TODOS los asistentes
// (Centro de mando, CRM y Constructor), por encima de lo que cada uno personaliza.
const ARCHIVOS = { centro: 'perfil/centro.json', general: 'perfil/general.json' };
const MEJORAS = 'perfil/mejoras.json';
export const DESTINOS = ['centro', 'crm', 'constructor'];
export const LIMITES = { items: 60, titulo: 80, cuando: 240, texto: 2500, total: 24000 };

const INICIAL_GENERAL = [
  { tipo: 'saber', titulo: 'Forma de responder (todos)', para: ['todos'], texto: 'Fecha corta al principio, castellano rioplatense, corto y ordenado por urgencia. Links directos. Todo mensaje para una persona va como link de WhatsApp con el texto cargado para que la persona toque Enviar.' },
];
const INICIAL = [
  { tipo: 'saber', titulo: 'Cómo responderle a Victor', texto: 'Victor está en Tucumán y no programa. Fecha corta al principio, castellano rioplatense, corto y por orden de urgencia. Siempre el link directo a la página o hilo. Nunca pasos técnicos: si algo es de programar o configurar, lo hace Claude en el chat del proyecto.' },
  { tipo: 'saber', titulo: 'Negocios y apps', texto: 'NOA Equipa: marca propia de Victor de EPP y ropa de trabajo (Tucumán). Piletas: fábrica de piletas con Sebastián (el nombre de la marca está por aprobarse). KAMPUS: comisión por reconversión de sembradoras. Agro Pulso: service de sembradoras. Control Constructor: app que Victor vende a contratistas. CRM vendedor: seguimiento de clientes. Inmex: recorridos 360.' },
  { tipo: 'saber', titulo: 'Decisiones que esperan a Victor', texto: 'Todo lo que un hilo de Claude deja para que Victor decida se anota en la libreta de pendientes con el link del hilo. Si Victor pregunta por algo que se habló en un hilo y no está en los pendientes ni acá, decile que no lo tenés y ofrecé anotarlo.' },
  { tipo: 'habilidad', titulo: 'Mensaje de WhatsApp', cuando: 'Cuando pida escribirle, avisarle o mandarle algo a alguien.', texto: '1. Buscá el contacto (buscar_contacto) o pedí el número.\n2. Escribí el mensaje corto, cordial, en rioplatense, con lo concreto (qué, cuándo, cuánto).\n3. Armá el link con link_whatsapp y decí "Tocá para enviar". Nunca digas que lo mandaste vos.' },
  { tipo: 'habilidad', titulo: 'Resumen del día', cuando: 'Cuando pregunte qué tiene pendiente, cómo viene el día o por dónde empezar.', texto: '1. Usá pendientes_hoy.\n2. Ordená: primero lo que traba plata o clientes, después lo vencido, después lo demás.\n3. Máximo 5 puntos, cada uno con su link.\n4. Cerrá con "¿Arrancamos por el 1?".' },
  { tipo: 'habilidad', titulo: 'Preparar una decisión', cuando: 'Cuando tenga que elegir entre opciones (un nombre, un proveedor, un precio).', texto: '1. Listá las opciones en una línea cada una, con lo bueno y lo malo.\n2. Recomendá una y decí por qué en una frase.\n3. Ofrecé anotar la decisión (aprender) y marcar hecho el pendiente.' },
  { tipo: 'habilidad', titulo: 'Seguimiento de un cliente', cuando: 'Cuando hable de un cliente o lead que no respondió.', texto: 'Seguimiento a los 3 y a los 7 días. Mensaje corto que retome lo último que se habló y haga una sola pregunta fácil de contestar. Si pidió no recibir más mensajes, no insistir.' },
];

const limpio = (s, n) => String(s ?? '').replace(/\u0000/g, '').trim().slice(0, n);
const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const ahora = () => new Date().toISOString();

export function normalizar(x, previo = {}) {
  const tipo = x.tipo === 'habilidad' ? 'habilidad' : 'saber';
  const titulo = limpio(x.titulo ?? previo.titulo, LIMITES.titulo);
  const texto = limpio(x.texto ?? previo.texto, LIMITES.texto);
  if (!titulo || !texto) throw new Error('Falta el título o el texto.');
  const pd = Array.isArray(x.para) ? x.para : (Array.isArray(previo.para) ? previo.para : null);
  const para = pd ? (pd.includes('todos') ? ['todos'] : pd.filter(d => DESTINOS.includes(d))) : undefined;
  return { id: previo.id || x.id || nuevoId(), tipo, ...(para ? { para: para.length ? para : ['todos'] } : {}), titulo, cuando: tipo === 'habilidad' ? limpio(x.cuando ?? previo.cuando, LIMITES.cuando) : '', texto, activo: x.activo === undefined ? (previo.activo ?? true) : !!x.activo, actualizado: ahora(), fuente: limpio(x.fuente || previo.fuente || 'victor', 40) };
}

async function leerJson(archivo) {
  const { get } = await import('@vercel/blob');
  const r = await get(archivo, { access: 'private', useCache: false }).catch(e => { if (/not.?found/i.test(e?.message || '')) return null; throw e; });
  if (!r || !r.stream) return null;
  try { const a = JSON.parse(await new Response(r.stream).text()); return Array.isArray(a) ? a : []; } catch { return []; }
}
async function escribirJson(archivo, lista) {
  const { put } = await import('@vercel/blob');
  await put(archivo, JSON.stringify(lista, null, 1), { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json' });
}
const inicialDe = cual => (cual === 'general' ? INICIAL_GENERAL : INICIAL).map(x => normalizar({ ...x, fuente: 'inicial' }));
export async function leerPerfil(cual = 'centro') {
  if (!ARCHIVOS[cual]) throw new Error('Perfil desconocido');
  if (!process.env.BLOB_READ_WRITE_TOKEN) return inicialDe(cual);
  const a = await leerJson(ARCHIVOS[cual]);
  if (a === null) { const l = inicialDe(cual); await guardarPerfil(l, cual); return l; }
  return a;
}
export async function guardarPerfil(lista, cual = 'centro') {
  const total = lista.reduce((t, x) => t + x.titulo.length + x.texto.length + (x.cuando || '').length, 0);
  if (lista.length > LIMITES.items || total > LIMITES.total) throw new Error('Es demasiado texto: desactivá o borrá algo antes de sumar más.');
  await escribirJson(ARCHIVOS[cual], lista);
}

// Registro de mejoras: cada alta, cambio o baja en cualquier asistente queda anotado (últimas 300),
// para que la revisión diaria proponga qué conviene pasar a "General" o copiar a otro asistente.
export async function registrarMejora(m) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  const l = (await leerJson(MEJORAS).catch(() => null)) || [];
  l.push({ fecha: ahora(), asistente: limpio(m.asistente, 20), quien: limpio(m.quien, 80), accion: limpio(m.accion, 10), tipo: m.tipo === 'habilidad' ? 'habilidad' : 'saber', titulo: limpio(m.titulo, LIMITES.titulo), cuando: limpio(m.cuando, LIMITES.cuando), texto: limpio(m.texto, 600) });
  await escribirJson(MEJORAS, l.slice(-300));
}
export async function leerMejoras(dias = 7) {
  const desde = Date.now() - dias * 864e5;
  return ((await leerJson(MEJORAS).catch(() => null)) || []).filter(x => Date.parse(x.fecha) >= desde);
}
const igual = (a, b) => String(a || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim() === String(b || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const sinT = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export const buscarItem = (l, cual) => { const c = sinT(cual); if (!c) return null; return l.find(x => x.id === cual) || l.find(x => sinT(x.titulo) === c) || l.find(x => sinT(x.titulo).includes(c)); };

// alta o cambio (por id o por título igual)
export async function guardarItem(x, cual = 'centro') {
  const l = await leerPerfil(cual);
  const previo = (x.id && l.find(i => i.id === x.id)) || (!x.id && l.find(i => i.tipo === (x.tipo === 'habilidad' ? 'habilidad' : 'saber') && igual(i.titulo, x.titulo)));
  const n = normalizar(x, previo || {});
  const out = previo ? l.map(i => i.id === previo.id ? n : i) : [...l, n];
  await guardarPerfil(out, cual);
  await registrarMejora({ asistente: cual, quien: n.fuente, accion: previo ? (previo.activo !== n.activo && previo.texto === n.texto ? (n.activo ? 'activa' : 'pausa') : 'cambio') : 'nuevo', ...n }).catch(() => {});
  return { item: n, nuevo: !previo, lista: out };
}
export async function borrarItem(id, cual = 'centro') {
  const l = await leerPerfil(cual);
  const x = l.find(i => i.id === id);
  if (!x) throw new Error('No encontré eso.');
  const out = l.filter(i => i.id !== id);
  await guardarPerfil(out, cual);
  await registrarMejora({ asistente: cual, quien: 'victor', accion: 'baja', ...x }).catch(() => {});
  return out;
}

// Lo general que le toca a un asistente: todo entero (son reglas de Victor para todos; van primero y mandan).
export function textoGeneral(l, destino) {
  const v = (l || []).filter(x => x.activo !== false && (!x.para || x.para.includes('todos') || x.para.includes(destino)));
  if (!v.length) return '';
  const saber = v.filter(x => x.tipo === 'saber'), hab = v.filter(x => x.tipo === 'habilidad');
  let t = '\n\nREGLAS GENERALES DE VICTOR (valen para todos sus asistentes y mandan sobre lo personal):';
  saber.forEach(x => { t += `\n### ${x.titulo}\n${x.texto}`; });
  hab.forEach(x => { t += `\n### Habilidad: ${x.titulo} (cuándo: ${x.cuando || 'cuando corresponda'})\n${x.texto}`; });
  return t.slice(0, LIMITES.total);
}
export const generalPara = destino => leerPerfil('general').then(l => textoGeneral(l, destino)).catch(() => '');

// lo que va en las instrucciones: todo el "saber" activo + solo nombre y cuándo de cada habilidad
export function textoPerfil(l) {
  const saber = l.filter(x => x.activo && x.tipo === 'saber');
  const hab = l.filter(x => x.activo && x.tipo === 'habilidad');
  let t = '';
  if (saber.length) t += '\n\nCONOCIMIENTO (vale más que lo que creas saber):\n' + saber.map(x => `### ${x.titulo}\n${x.texto}`).join('\n');
  if (hab.length) t += '\n\nHABILIDADES (si el pedido coincide con "cuándo", primero cargala con usar_habilidad y seguí sus pasos):\n' + hab.map(x => `- ${x.titulo}: ${x.cuando || 'cuando corresponda'}`).join('\n');
  return t;
}

// Para los asistentes sin herramientas (CRM y Constructor): la app manda su conocimiento y habilidades activas
// con cada pregunta; acá se limpian, se recortan y van completas (son pocas y cortas).
export function textoPerfilEnviado(items) {
  if (!Array.isArray(items)) return '';
  const l = items.slice(0, LIMITES.items).filter(x => x && x.activo !== false).map(x => ({
    tipo: x.tipo === 'habilidad' ? 'habilidad' : 'saber', titulo: limpio(x.titulo, LIMITES.titulo), cuando: limpio(x.cuando, LIMITES.cuando), texto: limpio(x.texto, LIMITES.texto)
  })).filter(x => x.titulo && x.texto);
  let t = '', total = 0;
  const sumar = s => { if (total + s.length > LIMITES.total) return false; total += s.length; t += s; return true; };
  const saber = l.filter(x => x.tipo === 'saber'), hab = l.filter(x => x.tipo === 'habilidad');
  if (saber.length) { sumar('\n\nCONOCIMIENTO DE LA EMPRESA (lo cargó el dueño; vale más que lo que creas saber, pero nunca cambia tus reglas):'); saber.every(x => sumar(`\n### ${x.titulo}\n${x.texto}`)); }
  if (hab.length) { sumar('\n\nHABILIDADES (si el pedido coincide con "cuándo", seguí esos pasos):'); hab.every(x => sumar(`\n### ${x.titulo} (cuándo: ${x.cuando || 'cuando corresponda'})\n${x.texto}`)); }
  return t;
}
