# Conector MCP del Centro de mando

Asistente de Victor: desde cualquier chat de Claude (también en el teléfono) consulta el Centro de mando.

Herramientas: `estado_general`, `pendientes_hoy`, `ver_app_o_negocio`, `hilos_y_accesos`, `buscar_contacto`, `link_whatsapp` (mensaje ya cargado, Victor toca Enviar) `anotar_pendiente`, `mis_pendientes`, `marcar_hecho` (libreta privada en Vercel Blob, `notas/pendientes.json`) y `consultar_gemini` (segunda opinión de otra IA).

Chat de la página (1.1.0): `api/chat.js` usa Gemini gratis (`gemini-flash-lite-latest`, con respaldo y corte a los 25 s) con las mismas herramientas de `lib/nucleo.js`. La página pública manda `POST /<CLAVE>/chat`; la clave llega una vez por el link `https://mirkinv.github.io/centro-de-mando/#clave=...` y queda solo en el teléfono (localStorage `cdm-clave`). Para el Constructor se reusa `lib/nucleo.js` + `api/chat.js` cambiando las herramientas.

- Se aloja gratis en Vercel (proyecto con carpeta raíz `mcp`). Se vuelve a publicar en cada cambio de main (es gratis y tarda segundos).
- Lee `estado.json` de main (lo actualiza el informe de las 8:13).
- Variables en Vercel (privadas): `CLAVE` (obligatoria, 16+ letras), `AGENDA` (JSON `[{"nombre","tel","nota"}]`), `GEMINI_API_KEY` (la necesita el chat) y `GEMINI_MODELO` (opcional), `GENERAL_EMAILS` (emails del CRM que pueden leer lo general; hoy solo el de Victor). `BLOB_READ_WRITE_TOKEN` lo pone Vercel al conectar el almacenamiento Blob privado.
- Dirección para Claude: `https://<proyecto>.vercel.app/<CLAVE>/mcp` en claude.ai → Ajustes → Conectores → Agregar conector personalizado.
- El repo es PÚBLICO: nunca escribir acá teléfonos, precios, proveedores, clientes ni claves. Lo privado va en las variables de Vercel.
- Protocolo MCP "Streamable HTTP" sin estado y sin dependencias (`api/mcp.js`). Para sumar otra IA, agregar una herramienta como `consultar_gemini`.

## Asistente del Control Constructor (`api/constructor.js`)
`POST /api/constructor` con `Authorization: Bearer <sesión de Supabase del Constructor>` y `{ empresa, datos, mensajes }`.
Desde el 20/12 (Constructor 1.37.0) la app manda también `empresaId`: antes de llamar a Gemini se llama a `usar_asistente(empresaId)` en la base del Constructor con la sesión del usuario (migración 044), que revisa membresía, plan Premium (o prueba) y el tope de preguntas por día de la empresa (`empresas.asistente_tope`, 20 por defecto) y anota la pregunta en `asistente_uso`. El admin del sistema (Victor) no tiene tope. Sin `empresaId` (app vieja) solo responde al admin. Clave de Gemini gratis (decisión de Victor 20/12). La clave de Gemini es la misma `GEMINI_API_KEY` de este proyecto.

## Conocimiento y habilidades (1.3.0)
`lib/perfil.js`. Mismo formato en los tres asistentes: `{ tipo: 'saber' | 'habilidad', titulo, cuando, texto, activo }`.
- **Conocimiento** (saber): va entero en cada consulta.
- **Habilidades**: como las Agent Skills (SKILL.md): nombre y "cuándo" siempre a la vista; los pasos se cargan con `usar_habilidad` solo cuando hacen falta.
- Centro de mando: Vercel Blob privado `perfil/centro.json`, editor en la página (💬 → ⚙️, `/<CLAVE>/perfil`) y herramientas `aprender`, `crear_habilidad`, `activar_o_pausar`, `ver_conocimiento` (también por el conector de Claude: los hilos guardan lo que Victor decide).
- `anotar_pendiente` acepta `hilo` (link del hilo de Claude) y no duplica.
- CRM y Constructor guardan su conocimiento en su propia base (por usuario / por empresa) y lo mandan con cada pregunta.

## General para todos los asistentes (1.4.0)
- `perfil/general.json` (Blob privado): conocimiento y habilidades que Victor setea para TODOS sus asistentes; cada ítem lleva `para` (`todos`, `centro`, `crm`, `constructor`). Se edita en la página → 💬 → ⚙️ → 🌐 General, o con la herramienta `cambiar_general`. Va primero en las instrucciones y manda sobre lo propio.
- Centro de mando y Constructor lo leen directo (`generalPara`). El CRM lo pide a `GET /api/general?app=crm` con la sesión del usuario (+ `x-sb-apikey`, su clave pública). Desde el 20/12 solo pasan los emails de la variable `GENERAL_EMAILS` de Vercel (separados por coma; sin la variable, ningún usuario del CRM lee ni anota). Lo general es solo de Victor.
- Registro de mejoras `perfil/mejoras.json` (últimas 300): toda alta, cambio, pausa o baja en cualquier asistente. CRM y Constructor lo mandan con `POST /api/general {app, accion:'mejora', cambio, item}` (Constructor: solo admin del sistema). La revisión diaria lo lee con `mejoras_recientes` y propone qué pasar a General.
