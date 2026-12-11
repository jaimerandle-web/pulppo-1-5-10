# CLAUDE.md

Guía para Claude Code al trabajar en este repo.

## Qué es

App interna de Pulppo (México) que hospeda **dos proyectos** sobre la misma base de datos
(MongoDB read-only) y el mismo login:

1. **1·5·10** — el programa de exclusivas de venta: pipeline de ofertas/ventas, desempeño por
   propiedad, alertas, métricas del programa y recap mensual para bonos. Es un port a Next.js
   del dashboard original en Streamlit.
2. **Master Brokers** — la herramienta de la inmobiliaria: qué inventario necesita atención,
   funnel de leads, zonas y equipo. `/analisis` es la variante configurable para el KAM (mismo
   motor, `lib/analisis.ts`).

- **Prod**: https://pulppo-inmobiliarias.vercel.app (proyecto `pulppo-1-5-10` en el team de Vercel `pulppo-cx`;
  el dominio viejo `pulppo-1-5-10.vercel.app` hace redirect 308 al nuevo)
- **Repo**: github.com/jaimerandle-web/pulppo-1-5-10

## Mapa de rutas

| Ruta | Proyecto | Notas |
|---|---|---|
| `/` | — | **Menú** de proyectos (`src/app/page.tsx`). No es el dashboard. |
| `/1-5-10` | 1·5·10 | Cartera y programa (era la raíz hasta ago-2026) |
| `/1-5-10/evaluar`, `/1-5-10/campanas` | 1·5·10 | `/evaluar` y `/campanas` redirigen aquí (`next.config.ts`) |
| `/mb`, `/mb/[companyId]` | Master Brokers | **No mover**: el PDF del Overview imprime estas URLs |
| `/analisis` | Master Brokers | Entra desde el índice de `/mb`, no desde el menú |
| `/propiedad`, `/propiedad/[id]` | Master Brokers | Buscador + expediente. SÓLO interno (regalía, comprador) |
| `/ficha/[id]` | **compartida** | La abren 1·5·10 (Cartera) y MB. Tiene links públicos con token → **no mover** |
| `/marketing` | Centro de Marketing | Calendario · Bases · Garantía de renta · Desempeño (`?tab=` entra directo) |
| `/login` | — | Fuera del middleware |

## Stack

Next.js 16 (App Router) · React 19 · TypeScript strict · Tailwind CSS v4 (config en `globals.css` con `@theme`) · Recharts · driver `mongodb`.

## Comandos

```bash
npm run dev     # dev server
npm run build   # build de producción (correr antes de pushear)
npx vercel deploy --prod --yes   # deploy manual a producción
```

## Reglas importantes

1. **Commits SIEMPRE con autor `jaime.randle@pulppo.com` (o email @pulppo.com del colaborador)**.
   Vercel bloquea deploys de commits cuyo autor no matchea un miembro del team. El repo ya tiene
   `git config user.email` seteado; no usar emails personales.
2. **NUNCA commitear `.env`** ni credenciales (Mongo URI, Firebase, etc.). `.gitignore` ya los excluye.
3. Todo el contenido visible al usuario va **en español**.
4. Colores de marca (definidos en `globals.css` y `src/components/ui.tsx`): negro `#212322`,
   amarillo `#F6BE00`, verde mar `#529999`, gris `#B7B7B7`, rojo `#A52003`. Tipografías: Nunito Sans
   (texto) y EB Garamond (títulos). No usar colores arbitrarios de Tailwind.
5. Estilo de código: 4 espacios, single quotes, componentes con `'use client'` solo si usan hooks/browser.

## Arquitectura

```
src/lib/data.ts        Capa de datos Mongo (port de mvp_data.py): fetchRows() = exclusivas vivas
                       con leads/visitas/material; fetchProgram() = programa completo con ventas y bonos.
src/lib/email.ts       Generador de campañas: renderCampaign(id|codigo) llena el template on-brand
                       "Exclusiva de la semana" desde Mongo (port de build_campanas_final.py).
src/lib/sendgrid.ts    Cliente REST v3 de SendGrid (fetch, sin deps). Fase 1: sendTestEmail (Mail Send).
src/lib/digest.ts      Digest "Exclusivas de la semana · <Zona>": renderDigest(zona, codes[]) = un correo
                       con VARIAS propiedades de una zona (reusa renderPropertyCard de email.ts). Cada
                       tarjeta conserva su utm_campaign por propiedad (atribución de leads por propiedad).
src/lib/marketing.ts   Cliente SendGrid Marketing/Single Sends (fetch, sin deps). Fase 2: getOrCreateList,
                       addContacts, createSingleSend (borrador), scheduleSingleSend/unschedule, listSingleSends
                       (paginado) + singleSendStats. Resuelve sender y grupo de baja solos (o por env). email.ts
                       exporta withUnsubFooter() que inyecta el footer de baja obligatorio solo en el envío real.
                       ANTI-DUPLICADO de propiedades (Mongo es read-only → la verdad vive en SendGrid): los
                       códigos de cada digest se guardan en el `name` del Single Send (encodeCodesInName) y se
                       leen de vuelta (claimedPropertyCodes/parseCodesFromName) para no reenviar una propiedad
                       que ya está en un envío (borrador/programado/enviado, ventana 90d). plan/ la excluye y
                       avisa (alreadySent); schedule/ re-renderiza el digest solo con las propiedades frescas.
                       ANTI-DUPLICADO del LISTADO por semana: misma zona = misma lista = mismo público, así que
                       no se programan dos envíos de la misma zona en la misma semana ISO (scheduledZoneWeeks /
                       isoWeekKey / zoneWeekKey, leídos del name del Single Send). plan/ recorre el envío a la
                       siguiente semana libre de esa zona; schedule/ rechaza el duplicado como malla de seguridad.
src/lib/elegibilidad.ts Evaluador 1·5·10: computeEval(id) = datos + renderScorecard() = HTML. % de
                       aceptación (precio 40% = mix ACM·oferta·cierres + calidad 25% + comisión 20% +
                       demanda 15%) sobre gates (venta·residencial·no desarrollo) y material (foto·video·tour).
                       Muestra referencia de precio (mix), velocidad de venta de zona, antigüedad y rebaja.
src/lib/audience.ts    Generador de base en vivo: buildAudience(id) cruza colonia→ciudad→zona + tipo
                       contra la DEMANDA (leads.contact.email; contacts.email está vacío). Cascadeo
                       hasta MIN=300 correos, dedup por email, excluye internos. zona_map.json = mapa
                       ciudad→zona (extraído del trabajo de junio) para el nivel más amplio.
src/lib/analisis.ts    Motor del análisis de inventario, COMPARTIDO por /analisis (KAM) y /mb (Master
                       Brokers): inventario por zona/ticket/tipo, precio×calidad, funnel comercial,
                       desempeño por asesor, comparación de períodos, Top 10, recomendaciones.
                       Las fechas están estandarizadas en DOS ventanas — comparables (mercado) y
                       desempeño (tu operación). Ver ANALISIS.md: es el doc canónico, léelo antes
                       de tocar fechas, atribución de asesores o secciones.
src/lib/mb.ts          Motor de Master Brokers (/mb). Ojo con la tabla "Tus zonas":
                       · `oferta` = MERCADO de la colonia, DEDUPLICADO por firma
                         (colonia+tipo+m²+precio). El MLS repite el mismo inmueble entre
                         portales y agencias: medido ago-2026, ~39% del pool era duplicado
                         (inflación 1.2x–2.3x según colonia). Deduplicar NO excluye a Pulppo:
                         `properties` se recorre PRIMERO para que la copia que sobreviva sea
                         la nuestra, y un anuncio de Pulppo en el MLS sin gemela en el pool se
                         conserva. Limitación aceptada: en zonas de desarrollo varias unidades
                         idénticas comparten firma y se colapsan (para quien vende, un
                         desarrollo es UN competidor). El dedup casi no mueve el $/m² mediano
                         — corrige el CONTEO, no el precio.
                       · `ofertaBruta` = el mismo conteo sin deduplicar (se muestra al lado).
                       · `pulppo` = inventario de TODA la red en esa colonia; con `n` forma
                         "tus props / Pulppo". Es peso dentro de la RED, no del mercado — hay
                         inmobiliarias al 90-100% (NURA, Vive Chic) y al 5% (Andina, HS).
                       · `zonas[].leads` son los de los ÚLTIMOS 90 DÍAS (`leads90Map`), NO los
                         históricos de `MBProp.leads`. Misma ventana que `demanda`. Con el histórico
                         el número premiaba al inventario viejo por llevar más tiempo publicado:
                         medido ago-2026, en 6 de 8 zonas de Andina y de Diamond House cambiaba el
                         orden al aplicar la ventana (Lomas de Chapultepec pasaba de 29.6 leads/prop
                         a 5.2, con 1,050 días de antigüedad mediana). La UI muestra el total y, en
                         chico, leads/prop — atenuado si la zona tiene <8 props (con tan pocas, un
                         lead mueve el promedio).
                       · Las colonias se agrupan por NOMBRE pero se consultan por id, y un
                         nombre puede tener varios ids ("Centro"): se suman todos (`nbidsOf`).
                       · `asesor.whatsapp` = `agents.whatsapp` (booleano; `agents._id` es
                         ObjectId y casa con `properties.agent._id`). Sin WhatsApp vinculado el
                         asesor contesta por fuera y `leads.answeredAt` queda vacío → sus
                         métricas de respuesta salen peores de lo que son. Medido ago-2026
                         (442 asesores con ≥10 leads/90d): los 26 sin vincular abandonan 38.1%
                         vs 6.5%, y entre los marcados por "abandona ≥15%" pesan 3x. La UI lo
                         muestra como AVISO en gris, no como excusa: 82% de las banderas rojas
                         son de asesores que sí lo tienen vinculado. Ante la duda: vinculado.
src/lib/ventanas.ts    Opciones de las ventanas de fecha. Vive aparte de analisis.ts porque los
                       formularios son 'use client' y no pueden importar valores de un módulo que
                       importa mongodb (se lo llevarían al bundle del navegador).
src/lib/centro/        Centro de Marketing (comunicación, /marketing). Es el pegamento que /campanas
                       no tiene: permisos, calendario, vía de entrega y atribución, sobre CUALQUIER
                       audiencia (no sólo exclusivas de venta por email).
                       · tipos.ts     vocabulario: BASE (quién) · TEMA (de qué) · MENSAJE (definición)
                                      · ENVÍO (la fila real). El permiso se guarda por la TERNA
                                      (asesor, tema, DESTINATARIO): un asesor puede dejarnos hablar con
                                      sus propietarios y no con sus clientes. Su respuesta es una sola
                                      decisión (ViaId) que fusiona "¿nos deja?" y "¿desde qué número?":
                                      pulppo | en-mi-nombre | no, más sin-preguntar/pedido que son
                                      estado nuestro. `autoriza()` es el único chequeo válido.
                       · basesMeta.ts catálogo de bases, SIN mongodb: la UI es 'use client' y no puede
                                      importar un módulo que importe mongodb (mismo motivo que ventanas.ts).
                       · bases.ts     las 8 bases leídas en vivo. Trampas resueltas ahí: (1) los tags de
                                      `contacts` NO están normalizados ('Broker' 32,284 vs 'broker' 29,895,
                                      'Propietario' 3,734 vs 'propietario' 2,044) → siempre /i o se pierde
                                      media base; (2) `operation.type` NO existe, venta/renta es
                                      `listing.operation`; (3) sólo 31% de contacts tiene email vs 94% con
                                      teléfono → el canal es WhatsApp. El PROPIETARIO no es un contacto
                                      etiquetado: es `properties.contact` de la renta (97% con teléfono).
                                      La cartera de renta por asesor (rentas · propietarios · buscan
                                      rentar) alimenta el pedido de permiso. Rentas ≠ propietarios y la
                                      brecha es brutal (Aaron Arias: 87 rentas, 6 dueños): son 6
                                      conversaciones, no 87. "Buscan rentar" sale de `searches` con
                                      `status.last` en estados vivos — NO de `cancelledAt`, que miente
                                      (199k "sin cancelar" contra 176k canceladas de verdad).
                       · store.ts     permisos y envíos (Mongo es read-only). DOS backends elegidos solos:
                                      local → .centro/store.json (gitignoreado); Vercel → Blob, si existe
                                      BLOB_READ_WRITE_TOKEN. En Vercel el FS es EFÍMERO: escribir en disco
                                      "funciona" y el dato se pierde al siguiente request, que es peor que
                                      no guardar — por eso sin Blob el store entra en modo lectura y lo
                                      dice (`esEfimero()` → banner en la UI + 503 en los POST). Para
                                      prenderlo: Vercel → Storage → Create → Blob; el token se inyecta solo.
                                      fs/path se importan EN CALIENTE: estáticos hacen que Turbopack trace
                                      el proyecto entero al bundle serverless (warning de NFT).
                                      Acá vive el techo de frecuencia (±14d, cruza TODOS los temas).
src/app/marketing/     La app. El CALENDARIO es el home a propósito: es la única vista donde el anti-spam
                       se ve (una lista de campañas no muestra que 3 mensajes caen sobre la misma persona
                       el mismo martes). API en api/marketing/: bases · permisos · plan · envios.
                       `plan` implementa el flujo de garantía de renta, que son DOS mensajes encadenados
                       por el permiso: paso 1 al asesor que captó la renta, paso 2 al propietario sólo si
                       el asesor autorizó. Lo que no pasa el permiso o el techo sale igual, con motivo.
src/lib/alertasOfertas.ts Alertas de ofertas 1·5·10 al grupo de Google Chat del bot del formulario:
                       oferta ACEPTADA (offer_blocked), CIERRE (closed) y oferta aceptada que se CAYÓ
                       (cancelled con offer_blocked previo). La oferta suelta (offer) NO se avisa. Lo
                       DISPARA el Apps Script del Sheet de Control cada 15 min (Vercel Hobby = 1 cron/día):
                       llama a GET /api/alertas/ofertas (fuera del middleware, Bearer ALERTAS_TOKEN),
                       dedup contra la pestaña "Log ofertas" y manda al webhook. Código del Apps Script
                       versionado en scripts/apps-script/alertas-ofertas.gs.
src/lib/kam.ts         Lookup estático inmobiliaria → KAM (generado del Sheet TARGETS).
src/lib/access.ts      Allowlist cerrado de emails (hardcodeado; env ALLOWED_EMAILS lo pisa si está seteada).
src/lib/firebase.ts    Firebase Auth de Pulppo (config JSON en NEXT_PUBLIC_FIREBASE).
src/middleware.ts      Protege todo: sin cookie cm-user válida → redirect /login (páginas) o 401 (API).
src/app/login/         Login SOLO con Google: auth-code → NEXT_PUBLIC_API_URL/login (backend Pulppo)
                       → Firebase custom token → idToken verificado server-side → cookies cm-user/cm-name.
src/app/api/auth/      POST valida idToken contra accounts:lookup + allowlist; DELETE = logout.
src/app/api/data/      GET → { rows, program } con cache en memoria 10 min (?refresh=1 fuerza).
src/app/page.tsx       MENÚ de proyectos (1·5·10 · Master Brokers). Ojo: la raíz ya NO es el dashboard.
src/app/1-5-10/        Dashboard client-side: filtros (KAM select, inmobiliaria autocomplete, tipo pills)
                       y 2 pestañas. El filtrado es 100% client-side sobre el payload completo.
src/app/mb/            Master Brokers: índice de inmobiliarias (MBIndex) + herramienta por inmobiliaria
                       (MBApp/MBAnalisis). Desde el índice se entra a /analisis.
src/app/1-5-10/evaluar/ Evaluador de elegibilidad 1·5·10: /evaluar (uno o varios códigos → tabla, modo lote
                       vía api/evaluar) y /evaluar/[id] (scorecard imprimible on-brand con % de aceptación,
                       gates, sub-scores, mix de precio y qué mejorar).
src/app/1-5-10/campanas/ Módulo de campañas de email. Fase 1: buscar propiedad → preview en iframe →
                       generar base (audiencia en vivo, CSV) → enviar prueba → solapamiento entre bases.
                       Fase 2 (human-in-the-loop): planear DIGEST POR ZONA → crear borradores en SendGrid
                       → aprobar y programar (nada sale sin aprobación) + estado/métricas. Digest = un
                       correo "Exclusivas de la semana" por zona con varias propiedades → cada persona
                       recibe un solo correo; las zonas casi no se cruzan (dedup entre zonas) y todas
                       pueden salir la misma semana. API: preview (GET; ?id= individual o ?zona=&codes=
                       digest), audience (GET ?format=csv), test (POST, guardrail @pulppo.com), plan (POST
                       codes[]+start → zonas), schedule (POST zones[] → un Single Send digest por zona),
                       approve (POST sends[] programa · DELETE ?id desprograma), sends (GET → estado+métricas).
src/components/        CarteraTab (pipeline, métricas, gráficas, alertas, tabla) · ProgramaTab (métricas
                       del programa, gráficas, recap mensual con CSV) · ui.tsx (Metric, HBar, VBar, Donut,
                       DataTable, money) · inputs.tsx (Select estilizado, Combobox con búsqueda).
```

## Datos (Mongo, DB `pulppo`, usuario read-only)

- **Programa** = toda propiedad con `contract.exclusive.pulppo != null` (100% venta).
- **Viva** = `status.last='published'` · **Vendida** = `status.last='completed'` (diccionario oficial).
- Colecciones: `properties`, `leads` (agrupados por fuente con `classifySource`), `visits` (no
  canceladas), `operations` (se prefiere la más avanzada: closed > paying > contract > offer_blocked > offer).
- **Bono** = 5% de la comisión del lado comprador (base real `buyer.commission.client.value` si existe;
  si no, se estima por `side`: buyer=100%, both/seller=50% de la comisión total).

## Env vars (ver .env.example; valores reales por canal seguro, nunca en el repo)

| Var | Qué es |
|---|---|
| `MONGO_URI` | Mongo read-only, DB pulppo |
| `NEXT_PUBLIC_API_URL` | Backend Pulppo que canjea el code de Google por firebase_token |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | OAuth client de Pulppo |
| `NEXT_PUBLIC_FIREBASE` | Config de Firebase (JSON en una línea) |
| `ALLOWED_EMAILS` | Allowlist coma-separado (opcional; si está seteada pisa la lista hardcodeada) |
| `SENDGRID_API_KEY` | API key de SendGrid (módulo /campanas) |
| `SENDGRID_FROM_EMAIL` | Remitente verificado en el dominio autenticado |
| `SENDGRID_FROM_NAME` | Nombre visible del remitente (default: Pulppo) |
| `SENDGRID_SANDBOX` | `1` = valida sin enviar; vacío = envía de verdad |
| `SENDGRID_SENDER_ID` | (Fase 2, opc.) id del Sender de marketing; si vacío se busca por `SENDGRID_FROM_EMAIL` |
| `SENDGRID_UNSUB_GROUP_ID` | (Fase 2, opc.) id del grupo de baja; si vacío se crea "Exclusivas 1·5·10" |
| `ALERTAS_TOKEN` | Secreto compartido con el Apps Script de alertas de ofertas (mismo valor en Script Properties) |
| `SENDGRID_FOOTER_ADDRESS` | (Fase 2, opc.) dirección física del footer legal (default: Pulppo · CDMX) |

**Fase 2 requiere** que el `SENDGRID_API_KEY` tenga scope de **Marketing Campaigns** y un **Sender verificado**.

## Pendientes conocidos (agosto 2026)

- El auto-deploy por push de Git puede quedar bloqueado si el autor del commit no matchea un miembro
  del team de Vercel; el deploy manual por CLI (`npx vercel deploy --prod --yes`) siempre funciona.
- ~~La mac de Ale no tiene Node~~ **Desactualizado**: sí lo tiene (v22.23.2, verificado sep-2026).
  `npm run build` y `npm run dev` corren en local. Para probar rutas protegidas hay que fabricar la
  cookie de identidad: `cm-user=<email>` + `cm-sig=HMAC-SHA256('user:'+email, AUTH_SECRET ||
  FICHA_SECRET || 'pulppo-1-5-10-auth').slice(0,32)`. El `.env.local` con `MONGO_URI` no está en el
  repo (gitignoreado): la URI read-only vive en `~/pulppo-automation/creds/mongo_uri.txt` (con BOM,
  leerla como utf-8-sig). Para validar lógica de datos aparte sigue sirviendo
  `~/Documents/Pulppo/.venv-mongo/bin/python` + `pymongo`. Ver ANALISIS.md §4.
- `/analisis` tiene controles que aún no afectan el output (referencias ACM y "qué te alcanza",
  audiencia, benchmark vs mejores inmobiliarias). Lista en ANALISIS.md §5.

## Avisos destacados (portales)

Por inmobiliaria: qué inventario califica para un lugar destacado en inmuebles24, qué le falta
al resto, cuánto cuesta su mezcla de hoy y qué hacer con cada aviso.

| Ruta | Qué es |
|---|---|
| `/portales/avisos` | La herramienta. En vivo, dos vistas: **cartera del KAM** e **inmobiliaria**. |
| `/avisos.html`, `/avisos` | Redirigen ahí (sostienen los bookmarks del equipo). El HTML estático se borró. |
| `/mb/{companyId}` → Destacados | La misma data, del lado de la inmobiliaria: marca cuáles quiere destacar. Piloto en Casane. |

**La vista del KAM es el seguimiento del flujo de Destacados**: por cuenta muestra si ya
respondió, cuántos marcó, cuántos lugares tiene mal puestos y cuántos esperan en banca. Se llena
**de una en una** (`?resumen=`) porque cada cuenta cuesta segundos; como se cachea 24 h, se paga
una vez al día.

```
GET /api/avisos?recap=1          → consolidado de la red (SÓLO con lo que ya está en caché)
GET /api/avisos?kam=NOMBRE       → cuentas del KAM + si respondieron (store de selección)
GET /api/avisos?resumen=NOMBRE   → el resumen de una cuenta (reusa el cálculo cacheado)
```

**El recap de la portada no dispara cálculos.** Calcular las ~173 cuentas de un jalón son
minutos y no cabe en el `maxDuration` de 60 s, así que se arma con las cuentas que ya están
cacheadas y dice sobre cuántas está hecho. "Completar la red" las pide de a una; como el caché
dura 24 h, el primero que lo corre en el día lo deja listo para todos.

🔴 **`competencia == 0` NO es una sola cosa.** Auditado el 17-sep-2026 sobre los 348 avisos con
lugar pagado y competencia cero: **47%** estaban en zonas que el MLS no cubre (<5 avisos de
cualquier tipo a 1.5 km) y **42%** tenían comparables cerca pero a **2.2× su precio** de mediana
(extremos de 13×). Se desdobla en tres etiquetas, y `sin datos del mercado` **no entra** al
conteo de "mal puestos": recomendar sobre lo que no se puede evaluar sería inventar.

**Motor:** `src/lib/portales/avisos.ts` + `src/app/api/avisos/route.ts`.

```
GET /api/avisos              → índice de inmobiliarias con su KAM
GET /api/avisos?inmo=NOMBRE  → el análisis completo de esa cuenta
...&refresh=1                → salta el caché
```

**Rendimiento.** El mercado (26,590 avisos del MLS de i24 + 92,000 búsquedas + 9,447
propiedades) se carga **en paralelo**, una vez por instancia, y se cachea 1 h: ~19 s en frío.
Cada inmobiliaria son 2–6 s gracias a una **rejilla espacial de 1.5 km** partida por operación;
sin ella el barrido completo eran 12 s por cuenta. En serie la carga eran 80 s — no paralelizar
rompía el `maxDuration` de 60 s.

**Cuatro cosas que hay que saber antes de tocarlo:**

1. 🔴 **No filtrar el MLS por `publishedAt >= 90 días`.** SPEC_SCORING lo pide y está mal: ese
   filtro deja el mercado en **911 de 26,590** avisos (mata el 96.6%). En `mls`, `publishedAt`
   es la primera publicación, no actividad reciente. `status.last != cancelled` ya basta.
2. 🔴 **`OFFLINE` no es un aviso apagado.** Es un bug conocido de i24: cuando su API key falla,
   la propiedad queda marcada `OFFLINE` aunque **sí** esté publicada, y se cobra como **Simple
   ($15)**. Contarla en $0 subestimaba el gasto de la red en ~**$33,345/mes**. `GRATIS` y
   `GRATIS_COMBO` sí son $0. El costo siempre sale del tipo CRUDO `portals.inmuebles24.type`,
   no del tier del scoring.
3. **`demanda` se deduplica por persona** (`contact._id`) y el fallback por nombre de colonia
   no es opcional: sólo 82% de las búsquedas traen coordenadas, y las que no vienen como
   `[null, null]`, no ausentes.
4. **Sólo el Súper Destacado mueve leads** (1.26× intra-aviso). El Destacado mide 0.97× con
   IC [0.90, 1.04].

**Límite conocido:** el percentil del puntaje se calcula **dentro de la cuenta**, no contra la
red — calcular la red entera en vivo son minutos. Sirve para ordenar el inventario de una
inmobiliaria, no para comparar puntajes entre ellas. Se resuelve cuando el motor de asignación
guarde `demanda` y `competencia` con fecha (ver `PROPUESTA_MOTOR.md` en el repo de análisis).

El doc canónico del criterio es `SPEC_SCORING.md` en
`~/Documents/Pulppo/Análisis de Portales/analisis/optimizacion-avisos/`.

## Acceso de preview (`src/lib/preview.ts`)

Correo → inmobiliarias puntuales que puede ver aunque no sea interno ni su master (y su Marketing oculto).
Lo revisan el middleware, `canAccessCompany` y `puedeVerMarketing`. Hoy: juan.pablo.velazquez@pulppo.com →
Diamond House (es master de «Inmobiliaria Demo»). Sacarlo al terminar el preview.

## /mb → Desempeño (encendido para TODAS las inmobiliarias desde oct-2026; no en la demo)

Port del reporte de Lau (KAM; app Flask «dashboard-inmobiliarias», nunca publicada). Motor
`src/lib/desempenoMb.ts`, API `/api/mb-desempeno?company&desde&hasta[&asesor]` (barrera
`canAccessCompany`), UI `src/app/mb/[companyId]/MBDesempeno.tsx`. Sub-pestañas Comercial y Cierres;
el PDF imprime las dos con las listas abiertas.

- Horario de atención en TODO /portales y /mb: leads de 8 am a 8 pm (8:00–19:59 MX), pedido de Lau oct-2026.
- Definiciones de Lau, tal cual: **leads únicos** (contacto + propiedad), visitas por `startTime`
  (confirmadas + pendientes), **Funnel comercial | Búsquedas** por cambio de etapa de
  `searches.status.history` (NO es la cohorte de /portales, a propósito), cierres del LADO de la
  inmobiliaria con días por etapa del comprador. Mes y trimestre van completos (visitas futuras).
- La fuente de cierres vive en `src/lib/portales/fuenteCierre.ts` (`resolverFuentes`), compartida con
  /portales. Fuente = CANAL; «Broker externo»/«Red Pulppo» van en `comprador`, no son fuente. Sin fuente
  en la operación se busca evidencia y se guarda en `evidencia` con fecha: lead del comprador con su
  inmobiliaria → lead del broker externo (sobre la propiedad, o con la vendedora en 365 d) → búsqueda que
  la vendedora le abrió al broker con fuente («Lonas», «contacto directo») → lead de la propiedad con el
  broker escribiéndole al asesor (WhatsApp/portal) desde 30 d antes de la oferta → lead de la propiedad con el
  teléfono del broker → otra operación del mismo inmueble en la MISMA vuelta de publicación (≤120 d; un depto
  rentado dos veces son dos tratos). Sep-2026 en la red: «Sin registro» 45 → 16;
  lo que queda son brokers dados de alta a mano sin fuente (sólo se arregla al capturar).
- Validado contra el Python de Lau (Andina, sep-2026 y ene–oct 2026): leads, visitas, funnel,
  cierres, comisión y días por etapa IGUALES; sólo cambian etiquetas de fuente («Contacto directo»).

## /mb → UN SOLO CÁLCULO en todas las pestañas (nov-2026)

Overview, Propiedades (filtro de fechas), Sin responder, Desempeño, Marketing, Consultas y Análisis cuentan igual
(`src/lib/mbComun.ts`). DH 30 d: Overview = Consultas = 764 leads / 636 previos / 20 sin responder.
- **Leads** = `leadsUnicos(db, comps, desde, hasta)`: de la inmobiliaria por `company._id` O por propiedad suya
  (cualquier estatus; ~2% de WhatsApp llega sin company), sin «formulario de contacto», primera vez del par
  contacto + propiedad en 400 días. Compañías = `grupoDe` (desempenoMb.ts).
- **Periodos** en días de calendario hora México (`inicioDiaMx`); el anterior = mismo tramo N días antes, cortado a
  la misma hora (`periodoAnterior`). En mb.ts las fechas se recalculan en cada llamada (antes se congelaban).
- **Respondidos / sin responder** sobre TODOS los leads (cualquier hora); **tiempo de 1ª respuesta** sólo con leads de
  8 am a 8 pm (regla mixta, Ale).
- **Visitas** con nombre: «Visitas» = las que ocurrieron en el periodo, una por persona y propiedad; «Visitaron» (Consultas,
  embudo) = de los leads del periodo, cuántos visitaron después.
- **Cierres** = `cierresMb` en todas (Marketing también: comisión cobrada del lado de la inmobiliaria). En Marketing lo EN
  CURSO (contrato, oferta aceptada, oferta) = todas las operaciones vivas sin filtro de fecha (DMA-067 de 2025 se perdía).
- **Ofertas** = sin canceladas (Análisis las contaba).
- /portales NO está migrado (días UTC, leads crudos): pendiente decidir con Ale porque cuadra con los reportes mensuales.
- Ligas a la ficha desde /mb SIEMPRE con `token` (sin él el master broker rebota a /inicio). `/icon.png` va fuera del middleware.
- Marketing: barra «Filtrar todo» (operación, nivel i24, MeLi, tipo, asesor, 1·5·10; Ctrl+Z) que recalcula toda la pestaña en
  el cliente; orden: 1 Qué está publicado · 2 Tus anuncios · 3 Propiedades offline · 4 Desempeño por nivel (con «Cómo viene
  cada nivel») · 5 Cierres. Consultas: canal «Inmuebles24 · Premier» aparte (`canalDeLead`), totales por día/semana/mes,
  filtro «Respuesta», chips de filtros y Ctrl+Z. Colores por portal en `src/lib/portalColores.ts`.
- Exclusivas del Overview: además de «Muy probable», MISMA calle (normalizada) y, si ambos traen número, el mismo número;
  sin calle o >1 km = fuera (`mismaCalleEstricta` en exclusivas.ts).

## /mb → Marketing y Consultas (Diamond House; ABIERTAS a la inmobiliaria el 20-oct-2026)

**Marketing** = transparencia: qué está publicado en cada portal y en qué nivel (i24, MeLi, propiedades.com, Casas y
Terrenos y EasyBroker), «Lo que no se está mostrando y qué hacer» (motivo del portal + quién lo corrige), «Tus
anuncios» (una fila por propiedad con su estado en cada portal), cambios de nivel, L/L y cierres. Lo de Pulppo
(estrellas, exposición vs calidad, rotación, trabadas, proporción ZD, fijados) sólo con `interno` (prop desde page.tsx).
🔴 EasyBroker: hay DOS. `portals.companyEasybroker` = la cuenta PROPIA de la inmobiliaria (DH 290 publicadas, es lo que
ellos ven); `portals.easybroker` = el envío de Pulppo a EasyBroker, hoy desactivado («Make a payment»). En la UI va la
de la inmobiliaria; el expediente muestra las dos.
**Consultas** (`src/lib/consultas.ts` + `/api/mb-consultas?company&desde&hasta` + `MBConsultas.tsx`): reemplaza el
Retool «Reporte de consultas y propiedades». Trae leads del periodo + periodo anterior (mismos filtros) y TODO se
filtra en el cliente (canal, venta/renta, asesor, medio, búsqueda): indicadores, leads por día, por canal, embudo
(etapa de la búsqueda + motivo de descarte, visitó/ofertó), por asesor, por propiedad y la lista con nombre,
teléfono y correo. Dos medidas: «respondidos» (answeredAt, como el Retool y Propiedades; antes se llamó «abierto por el asesor» y a Ale no le convenció —
respondido) y «con conversación visible». Propiedades (sólo DH) suma la columna «Aviso i24» (`MBProp.avisoI24`).

Oct-2026 (2): el scoring de avisos en frío (~100 s) tumbaba Marketing en Vercel («No se pudo calcular»): ahora se espera
25 s y, si no está, la respuesta sale con `scoringPendiente` (caché de 2 min) y lo interno avisa. Nivel «Súper destacado ·
Premier» (cuenta `ANUNCIO_PREMIERE`, dorado) en Marketing, L/L y la columna «Aviso i24» de Propiedades. «Cambios de nivel»
se quitó (Ale: no da to-do). «N fuera de línea» de cada portal lleva a la sección 2 filtrada por ese portal, y en «Tus
anuncios» cada «Fuera de línea» dice el motivo y quién lo corrige. Overview → «Sin responder · últimos 30 días» abre la
lista (`/api/mb-sin-responder`, misma regla que el número, canAccessCompany; todas las inmobiliarias).
«No difundir en portales» = `listing.publishOnPortals: false` (DH 8, red 337): en Marketing sale «No difundida», no «Fuera de
línea», con una sola fila «Todos los portales» en la sección 2. L/L por nivel muestra los avisos de HOY junto al promedio (el
promedio NO excluye avisos sin leads). Consultas: tag del tipo de aviso con el que llegó el lead (`aviso`: i24 `campaign` +
cuenta de `propertyPublishPortals` → Premier/SD/SD ZD/D/D ZD/Simple; MeLi gold_premium/silver) y filtro «Tipo de aviso».

### (historia) /mb → Marketing (Diamond House, antes SÓLO equipo interno)

`src/lib/marketingDh.ts` + `/api/mb-marketing` + `MBMarketing.tsx`. Visibilidad en `src/lib/marketingAcceso.ts`
(`MARKETING_VISIBLE_PARA = 'internos'`; la API responde 403 a masters y a masterExtra como Miriam; el preview de
`lib/preview.ts` sí entra). Secciones:
- Asignación por nivel (i24 con zona demand sumado en su nivel, y el % zona demand sobre venta; MeLi). NO se
  muestran las cuentas de i24 ni «zona forzada», que es la misma marca que zona demand. Ojo: en los datos,
  `ANUNCIO_SIMPLE` trae los destacados y `ANUNCIOS_DEGOHOUSE` casi sólo simples; confirmarlo con portales.
- Cambios de la semana, desde `portals.inmuebles24.history`, ignorando OFFLINE (bug de i24).
- Desempeño por nivel en tarjetas vistas → leads → visitas. Las vistas son `metrics` type 'view', igual que /mb.
- Estrellas y premium sin leads.
- Trabadas (60+ días sin oferta), con el porqué: vistas, precio vs colonia, demanda y competencia.
- Rotación con el scoring de `portals/avisos.ts` (regla: 30–45 leads → Simple). La explicación del scoring va
  en una presentación aparte.
- Top de anuncios venta/renta, al final.
Todas las tablas usan `TablaFiltrable` (buscador, filtros, orden y copiar lo filtrado). SIN costos ni CPL (Ale).
Cambios oct-2026 (Ale): «semana» = ÚLTIMOS 7 DÍAS contra los 7 anteriores (antes lunes–hoy contra semana completa:
un martes todo salía ▼80%). Arriba «La semana en corto» (leads/visitas 7 d, cambios, cierres 90 d y qué hacer). En
«Desempeño por nivel» los niveles de i24 cuentan SÓLO leads de i24 (y visitas de esos compradores) y los de MeLi
sólo de MeLi — antes sumaba todas las fuentes contra vistas de i24 y salían 16–32 leads/100 vistas —, con filtro
Venta / Renta (78 de 89 simples de DH son rentas). «Cierres por fuente» (90 d / año) con `cierresEntre` sobre todas
las compañías con el mismo nombre. Premium se juzga con 2+ semanas en su nivel. Rotación: renta / terreno / comercial
/ sin datos del mercado = «Decisión manual» (el scoring no los evalúa). Trabadas = 90+ días. «Casi nadie la ve» =
vistas i24 < 50% de las del mercado (`performance`), no un umbral fijo. Caché de la API `:v6`.
**L/L (leads sobre listing, así se llama — Ale)** por nivel de i24, `serieLL` en marketingDh.ts: por día (182 d),
avisos PUBLICADOS ese día en el nivel (status.history + portals.inmuebles24.history a mediodía MX, OFFLINE fuera,
incluye vendidas/bajadas) y leads únicos de i24 en el nivel que traía el aviso (`leads.campaign`; vacío → historial).
UI: filtro 7/30/60/90 días/6 meses + gráfica semanal (semanas con <3 avisos promedio no se grafican: 1–2 leads la
disparaban). Cierres: además de closed/paying trae lo EN CURSO del año (oferta, oferta aceptada, contrato) con
`resolverFuentes` (closedAt = hoy) para el filtro de estatus; «revenue esperado» = comission.value. Listas de leads:
`/api/mb-marketing/leads?company&codigo&dias` (misma barrera; lead único = primera vez en 400 d, igual que el conteo).

## Portales → "Leads, funnel y cierres" por inmobiliaria

`/portales` → **Por inmobiliaria**. Filtros: inmobiliaria (o «Todas» = vista general con la tabla
de las 102 en el orden canónico), asesor, venta/renta, periodo (mes · trimestre · YTD · fechas) y
comparación (periodo anterior o año pasado). Motor `src/lib/portales/inmobiliaria.ts`, API
`/api/portales/inmobiliarias` (sólo internos), UI `src/app/portales/InmobiliariasTab.tsx`.

- **Funnel = cohorte estricta** (leads del periodo → lo que hicieron después). Con inmobiliaria
  elegida, la visita/oferta/cierre tiene que ser con ESA inmobiliaria.
- **Cierres = actividad del periodo**, de ambos lados (vendedor/comprador), fuente = `buyer.source`.
  `other` (≈40% de 2026) se atribuye: broker externo / red Pulppo / canal del primer lead del
  comprador («inferida») / «Cartera / sin lead». Dedup por propiedad + comprador (paying + closed).
- **Ofertaron** cuenta también las ofertas que se cayeron (`status.history`), no sólo `status.last`.
- **Descartes**: taxonomía única en `src/lib/portales/descarte.ts` (también la usa «Calidad del
  lead»). Toques antes de descartar = `tasks` del asesor + acciones en `logs`; los WhatsApp del
  asesor NO están en la base.
- **Contacto con el lead**: cada lead cae en UNA de tres (suman 100%): **con conversación** (plática
  real en su `interaction`, o en otra del mismo contacto de −30 a +14 días) · **sin respuesta visible**
  (teléfono válido, no vemos respuesta: el asesor contesta desde su WhatsApp y ese chat no se guarda;
  NO es lead perdido) · **fantasma** (teléfono inválido y sin conversación). Aparte, «llegó sólo el
  clic» (el portal mandó sólo el evento «Vio teléfono»/«Contactó por WhatsApp»/«Es un lead de…»).
  La regla corre EN MONGO (`$regexMatch`). `interactions` NO tiene índice por `lead`: entrar por
  `lead.interaction` (= `_id`). `answeredAt` NO prueba que hubo mensaje.
- **Calidad del lead** (Leads y calidad → «Calidad del lead por fuente»): sin contacto (tel inválido y sin
  correo), fantasma, sólo el clic, sin respuesta visible, descartados, brokers, ráfagas (OTRA persona a ≤2 min
  en la misma propiedad: i24/MeLi entregan en lotes, base normal 12–20%), madrugada (0–5 am), correos con 4+
  dígitos y contactos nuevos (≤1 h antes del lead). Red flags en `senales.ts`; «Posible spam» = 2+ de las
  últimas cuatro disparadas a la vez, en fila propia (no se mezcla con «no responde»).
- **Desplegables de «Para atender»**: cada alerta por fuente (y las de toda la red) se abre con la acción
  sugerida, los asesores (sin respuesta visible, aporte, sin responder 8–8, 1ª respuesta, WhatsApp vinculado)
  y las publicaciones con más leads. Sale de `/api/portales/inmobiliarias?view=detalle` (celdas `fa:`/`fp:`
  sólo con `detalle`), pedido al abrir el primero y cacheado 10 min.
- **Posible spam en una publicación** (`enriquecer` en inmobiliaria.ts): publicaciones con ≥20 leads y ≥2 de
  ×3 vs periodo anterior (o nueva), madrugada ≥12%, correos con dígitos ≥40%, contactos nuevos ≥85%,
  conversa ≤ la mitad que su fuente. Validado: 29-sep–5-oct saca DBS-369, DMB-352, DHY-045 (MeLi).
- **Cierres sin registro** (Funnel y cierres): la lista completa de cierres sin ningún rastro de fuente,
  con inmobiliaria vendedora, asesor y quién trajo al comprador, para que el KAM corrija la fuente.
- Las vistas viejas de la API (`costo`, `periodo`, `calidad`: view.ts, periodo.ts, calidad.ts) y
  `cierresPorCanal` se BORRARON en oct-2026; `/api/portales` sólo sirve pulso, histórico, inversión y deal.
- **«Sin respuesta» por canal** (`canalContacto` en inmobiliaria.ts: medium + mensaje de pcom): el KPI y las
  alertas usan SÓLO WhatsApp/formulario (`pctSinRespuestaWa`, confiable). Teléfono va aparte como «sin contacto
  visible»: la llamada va al celular del asesor y no se registra (i24 oct-2026: 22.6% WA vs 73.3% teléfono).
- **Lista canónica** en `src/lib/portales/ordenInmobiliarias.ts` (copia de `_lista.txt`). Una
  inmobiliaria puede estar partida en varias compañías con el mismo nombre: se suman todas.
- **Resumen → red flags** (`src/lib/portales/senales.ts`, lógica pura que corre en el cliente): por
  fuente contra el periodo comparado (volumen ×1.5/−35% con base ≥100; si sube el volumen Y empeora la
  atención → una sola alerta ALTA) y días raros dentro del periodo contra la mediana diaria de su tipo
  de día (entre semana vs fin de semana; caída ≤25% = integración rota). Umbrales en la ⓘ de la UI.
  La serie sale de `Bloque.porDia` (días en UTC, como los cortes del periodo) y la grafica
  `LeadsPorDia.tsx` (barras apiladas, diario/semanal/mensual, leads o % del total).
- **Un solo cálculo en todo /portales** (oct-2026): «La semana» (`pulse.ts`) e «Histórico»
  (`historico.ts`) clasifican leads con `canalDeLead` (NURA aparte) y los cierres salen de
  `cierresEntre` (inmobiliaria.ts) — verificado: semana 28 sep–4 oct y septiembre cuadran al lead y al
  peso con las pestañas de arriba. `cierresPorCanal` de metrics.ts ya NO se usa para cierres de
  /portales (dejaba ~40% en «otros»). Brokers/descartes/ticket salieron de «La semana».
- Tiempos: una inmobiliaria ~7 s; vista general de un mes ~7 s; general YTD vs año pasado ~2 min
  (cabe en `maxDuration` 300, y se cachea 10 min).

## Buscador de propiedades (`/propiedad`, SÓLO interno)

`src/lib/propiedad.ts` (búsqueda + expediente) · `src/lib/duplicados.ts` (compartido con la ficha) ·
`src/app/propiedad/`. Acceso desde el menú (Master Brokers) y el índice de /mb.

- **Qué acepta**: código Pulppo (`DMA-014`/`dma014`), `_id`, ID de i24 (también avisos ANTERIORES:
  `portals.inmuebles24.history[].idAvisoNavplat`, sin índice → sólo si nada más pegó), MeLi `MLM…`,
  propiedades.com (int), EasyBroker `EB-…`, Casas y Terrenos, Ciencuadras, o la LIGA de cualquiera.
  Un número puede chocar entre portales: con 2+ coincidencias se lista; con una, redirect al expediente.
  Si no es nuestra, se busca en `mls` (`import.id`, `import.url`, `referenceCode`) y dice de quién es.
- **Expediente**: portales (estatus, nivel, costo i24 de lista, errores como la cuenta de EasyBroker
  desactivada), estatus de la propiedad Y de cada operación (incluidas canceladas), funnel con
  «Sin respuesta · WhatsApp» (misma regla que /portales), fuente del cierre con `resolverFuentes`
  (vista de red), lead del comprador (primero sobre esa propiedad, si no con la inmobiliaria que lo
  trajo), duplicados, ortografía y línea de tiempo. En i24 la línea ignora OFFLINE (bug) y deja un
  estado por día (el reordenamiento lo mueve varias veces al día).
- **Duplicados** (`duplicadosDe`): mismo tipo/operación, superficie ±3% (total o techada), recámaras
  iguales si ambas las traen. «Muy probable» = precio ±3% Y misma calle o ≤300 m (la misma colonia
  NO basta: en Polanco hay decenas de depas de 250 m² a $19M). «Posible» = precio ±15% y misma calle
  o ≤150 m. Excluye el rebote de NUESTRO aviso en el MLS (mismo id de portal). También sale en la
  ficha (`/ficha/[id]`, completa y simple) con liga al aviso.
- Comisión de venta tipo 4.64 / 5.80 se marca «parece 4% + IVA capturado».
- Duplicados de Pulppo traen el contrato lado a lado (comisión, exclusiva/opción, documento, mismo
  propietario por contacto o teléfono) — SÓLO en el expediente; la ficha es pública con token y no lo muestra.
- Portales que NO se muestran: Lamudi, Trovit e iCasas/Mitula/Nuroa/Nestoria (presencia cancelada hace ~1 año;
  la llave quedó colgada, 0 leads en 90 d) y Ciencuadras (portal colombiano, prueba de sep-2026 que nunca
  publicó). Doorvel NO guarda código en la propiedad pero manda leads de formulario: sale si la propiedad tiene.
- Línea de tiempo = SÓLO precio y operaciones (Ale). `listing.priceHistory` guarda el precio ANTERIOR a cada
  cambio (con la fecha del cambio); la última entrada va al precio actual. Hay entradas en USD.

## /mb → Resumen: «Exclusivas que alguien más está publicando»

`src/lib/exclusivas.ts` + `/api/mb-exclusivas?company=` (canAccessCompany, caché 1 h; llega después de pintar,
como ortografía). Sale después de «¡Ojo con estas!» SÓLO si la inmobiliaria tiene casos, y la ven también los
masters. Parte de cada exclusiva VIGENTE publicada y busca el mismo inmueble con `duplicadosDe`: sólo «Muy
probable»; del MLS sólo avisos actualizados ≤90 d (40% del MLS de CDMX lleva más sin moverse); fuera la
misma inmobiliaria (otra propiedad suya = cargada dos veces, o su cuenta en otro portal: `esPropia`, por
nombre sin palabras genéricas o por asesor — «H&S Real Estate Polanco» = HS) y fuera desarrollos
(`development.name` o 4+ copias). De la otra inmobiliaria de la red sólo se muestra el NOMBRE, nunca su
contrato ni su comisión. Oct-2026: 70 exclusivas de 673 en la red; sólo 8 firmadas; HS 15 casos (marca el 41%
de su inventario como exclusiva, 0 firmadas).

## /portales → fuente «Inmuebles24 · Premier» y L/L (oct-2026)

- **Premier**: cuenta de i24 `ANUNCIO_PREMIERE` (Diamond House, 130 súper destacados desde el 22-oct-2026). Cada lead
  trae la cuenta del aviso EN EL MOMENTO del lead en `propertyPublishPortals.portals.inmuebles24.company`; `canalDeLead`
  recibe esa cuenta (3er argumento, `cuentaI24DeLead`) y devuelve `i24premier`. Igual que NURA (`i24nura`), sale
  siempre en «Por canal». Su inversión se lee del Sheet si hay una línea «I24 Premier» (alias en inversion.ts).
  Los CIERRES de Premier todavía cuentan como Inmuebles24 (la fuente del cierre no trae la cuenta).
- **L/L** (`src/lib/portales/avisosVivos.ts` + `avisosTipos.ts`; vista APARTE `?view=avisos`, caché 12 h — contar avisos lee 41k historiales y tarda 50–130 s; el bloque sólo trae `leadsTipo`): avisos vivos por día a mediodía MX desde
  `portals.inmuebles24.history` + `status.history`, recortado EN MONGO ($convert/$filter/$reduce; leer el historial
  completo de la red tarda ~70 s, así ~10 s). MeLi, propiedades.com y Casas y Terrenos no tienen historial: foto de
  hoy (marcada *). Leads por tipo = `leads.campaign` (i24 manda su tipo; MeLi gold/gold_premium/silver). L/L se
  lleva a 30 días. Resumen → «Por canal» suma L/L, CPL (inversión ÷ leads) y CPV (inversión ÷ visitas), y la
  sección «L/L por tipo de aviso» con costo de lista (avisos × precio i24 al mes) y CPL por tipo.

- **Para atender**: el spam por publicación va en su propia sección «Posible spam en publicaciones», con la
  inmobiliaria como título y su KAM (`getKam`) para delegar. En periodos de más de 45 días (trimestre, YTD) se
  muestran TENDENCIAS (componente `Tendencias`: leads por día de cada mes por fuente — racha de 2+ meses
  bajando/subiendo, o «viene bajando desde su mejor mes» ≥20%, o «subiendo desde su punto más bajo» ≥25%; y la
  falta de respuesta del asesor subiendo 2+ meses) y las alertas sueltas quedan plegadas.
- **Diseño de alertas** (Ale: «no se leen fácil»): agrupadas por severidad (Urgente / Para revisar, filo izquierdo de color,
  sin etiqueta ALTA/MEDIA por fila), QUIÉN a la izquierda y QUÉ a la derecha con las cifras en negritas (`conCifras`);
  las generales van en UNA fila «Toda la red». El spam por publicación va en columnas por KAM, con el código como título,
  los leads como cifra grande y las señales en chips. L/L por tipo muestra «Avisos hoy» (`tiposI24Hoy`) junto al promedio
  del periodo: Premier arrancó el 22-oct y su promedio de octubre es ~10 aunque hoy tenga 130.
- ⚠️ YTD de toda la red con comparación tarda ~7 min en local (Atlas lejos); en Vercel es más rápido, pero está
  cerca del maxDuration de 300 s.

## /portales → la vista del año (nov-2026): Tablero · Por portal · Por inmobiliaria · Publicación

Ale: «verlo por portal, filtrar por inmobiliaria, el desempeño a través del año y focos rojos reales a primera
vista». Es la portada de /portales; las pestañas de antes quedan abajo en el menú como «Detalle de un periodo».

- **Motor:** `src/lib/portales/anual.ts`. Cada MES es un cubo `canal × inmobiliaria × operación` (leads, en horario,
  <1 h, respondidos, visitaron, ofertaron, cerraron) + sus cierres (`cierresEntre`, con `vendeId`/`compraId`). Se
  guarda con `unstable_cache` (caché de datos de Vercel, compartida entre instancias): mes cerrado 12 h, en curso
  30 min. El navegador pide los 13 meses de 4 en 4 (`/api/portales/anual?view=mes&mes=`); en frío cada mes son
  30–90 s. Inventario publicado por mes (día 15 a mediodía) en `?view=inventario`.
- **MISMO CÁLCULO QUE /mb** (decisión de Ale, 20-nov-2026): leads únicos contacto + propiedad en 400 días, meses en
  hora México, respondidos a cualquier hora, <1 h sólo de 8 a 20, visitaron/ofertaron = Consultas de /mb. Por eso
  esta vista NO cuadra al lead con «Detalle de un periodo» ni con los PDFs mensuales (días UTC, leads crudos).
- **Focos rojos:** `src/lib/portales/focos.ts` (lógica pura, corre en el navegador). Último mes cerrado vs promedio
  de los 3 anteriores, con base mínima (portal 100 leads, inmobiliaria 30); si los leads por propiedad se sostienen
  es «salió inventario» (nota, no foco); visita en el último mes MADURO (cerrado hace 30+ días); ordenados por
  LEADS AFECTADOS. Las inmobiliarias con `seQueda: false` o tier «Baja» en `ordenInmobiliarias.ts` van a notas.
- **Publicación:** `src/lib/portales/publicacion.ts` (`?view=publicacion`, caché 1 h). Cupo = último registro de
  `adassignmentcompanycupos` por compañía y portal (i24: súper destacado/destacado con sus ZD, simple; MeLi:
  oro-meli = Oro Premium, plata-meli = Oro, simple-meli = Plata) contra avisos en línea y con ≥1 lead único en 30 días.
- **Periodo** (mes · trimestre · rango · año): se compara el PROMEDIO MENSUAL del periodo contra los 3 meses previos
  (`promedio`/`sumar`/`Rango` en focos.ts). El cubo v2 trae el estatus de cada cierre y `pipeline` = operaciones VIVAS
  (oferta, oferta aceptada, contrato) por mes de creación, con la fuente de `buyer.source` (sin inferir).
- **Plan contratado** (Publicación): hoja «Calculadora» del Sheet de asignación (`planContratado`): bolsa de i24 en
  pesos para elevados + Premier, precio de lista por nivel, simples contratados, Oro Premium incluidos de MeLi. Usado =
  avisos en línea en NUESTRAS cuentas (ANUNCIO_SIMPLE, ANUNCIOS_DEGOHOUSE, ANUNCIO_PREMIERE) × precio; el Premier va a
  su costo fijo. 🔴 El cupo «super-destacado» de Diamond House (130) ES el Premier: cuenta como súper destacado.
- **MeLi, paquete nuevo** (cerrado 23-nov-2026, vigente DESDE DICIEMBRE): $57,009 al mes CON IVA por 14,000 publicaciones + 1,020
  Oro Premium, SIN 6% (`MELI_PAQUETE` en inversion.ts). Agosto–noviembre = lo que factura MeLi (`MELI_FACTURADO`, con ads). Manda sobre la Calculadora (que sigue con 1,600) y sobre «base + 6%»
  en `dealMes`; «Mi página» y ads se facturan aparte y no están en la inversión.
- **Caídos** se cuentan por aviso (una propiedad caída en 3 portales suma 3), con motivo y quién lo corrige. MeLi
  OFFLINE sin error en una inmobiliaria con cupo 0 = «por regla» (20-nov-2026: 362 de 583).
- **Siguiente:** fase 2 = descargable para portales (top 3 bueno / top 3 riesgos + desglose).

## /portales → Dashboard (25-nov-2026): UN solo tablero con filtros

Ale: «¿por portal y por inmobiliaria o un solo dashboard completo con filtros?» → uno solo. Portada de /portales
(`src/app/portales/Dashboard.tsx`, montado por VistaAnual con la misma barra de filtros y los mismos cubos). Menú:
**Dashboard · Publicación · Asignación**; Tablero / Por portal / Por inmobiliaria y «Detalle de un periodo» quedan abajo como
«Vistas anteriores (se van)» hasta que Ale lo valide.
- **Secciones = áreas de la tabla de KPIs** (Marketing + Success): ¿Cómo vamos en el mes? (ritmo y proyección del mes en curso)
  → KPIs → 1 Volumen · 2 Operacional · 3 Calidad / Funnel · 4 Eficiencia · 5 Cobertura · 6 Anuncios · 7 Focos rojos (AL FINAL,
  Ale: «para que no ensucie»). Cada área: cifra global + tabla con selector **Por canal / Por inmobiliaria**.
- **Todas las fuentes** (Ale): cada canal es su propio chip/serie (`PORTALES` en focos.ts, `pagado` = tiene línea en el Sheet).
  Monopolio (`monopolio`) y TuPortalOnline (`tuportal`) eran «otros» (jun–nov 2026: 453 y 63 leads). Canales sin línea en el
  Sheet salen «sin costo», no «gratis».
- **Cubo v3** (`portales-anual-mes-v3`): la celda suma minutos a la 1ª respuesta (leads de 8–20 respondidos, cada uno topado a
  24 h) → «tiempo medio»; el cierre trae el VALOR de la operación (ticket). Agg suma venta/renta, comisión y valor.
- **Madurez**: tasa de visita en meses cerrados hace 30+ días; lead-to-close (cohorte: cerraron ÷ leads) en meses cerrados hace
  90+ días. Benchmarks: visita 14%, lead→cierre 1.6% venta / 6% renta.
- **Inversión por mes** (`?view=inversion`, `inversionPorMes`): `inversionRango` de cada mes; claves del Sheet → portal con
  `PORTAL_DE_INVERSION`. 🔴 El Sheet es de 2026 y sus tabs son por NOMBRE de mes: antes de 2026 = sin dato (nov-2025 leía el
  tab de nov-2026). Mes en curso prorrateado a días corridos (MeLi no: lo facturado ya va a la fecha). Tabs copiados de otro
  mes (`copiaDe`) se avisan en la tarjeta. ROI = regalía de cierres de portales pagados ÷ inversión.
- **ROA por inmobiliaria** (Eficiencia, por inmobiliaria): regalía de cierres de portales pagados ÷ costo de lista de sus
  avisos de HOY (Publicación: i24 por nivel a precio de la Calculadora, MeLi a costo literal del paquete) × meses. Aproximado.
  Se descartó «ROI por nivel de broker» (élite/pro/estándar): el aviso es de la inmobiliaria, no hay costo por asesor.
- **Cobertura** (`?view=cobertura`, caché 6 h): foto de HOY de las propiedades publicadas de la lista: leads únicos (contacto +
  propiedad) en 30/60/90 d, L/L, % con ≥1 lead y zombies (publicada hace 30+ días sin un lead en 30 d). No depende del canal:
  «por canal» se desglosa por tipo de inmueble. 25-nov-2026: 8,279 publicadas, 40% con lead en 30 d, 4,393 zombies.
- **Anuncios**: avisos en línea hoy por nivel × tier de la lista (TOP/MID/BOTTOM) con % con lead en 30 d (de Publicación).
- Pendiente: % contacto (con conversación) no está en el cubo (vive en Leads y calidad); correo de recapitulación semanal
  (volumen, operación, visita, CPL) y mensual (revenue, ticket, ROI, cobertura) — idea de Ale para la columna «Frecuencia».
- **9-dic-2026 (comentarios de Ale):**
  - **Cubo v6**: por celda, `vis30` (visitó en ≤30 d), `ofe90` (ofertó en ≤90 d), `clo90` (cerró en su VENTANA: venta ≤180 d,
    renta ≤90 d — en venta sólo 44% de los cierres llega en 90 d) y `dias` (leads por día del mes, hora MX); el cierre trae su día
    del mes (índice 8). Funnel = cohorte con VENTANA FIJA (todos los meses se miden igual; lo que no cumple su ventana sale
    «madurando»), tabla «Mes a mes» y «Cerraron a hoy» (sin ventana) al lado. Ale preguntaba «¿por qué sólo los leads de
    octubre?»: la cohorte SÍ cuenta lo que pasa en meses siguientes; se explica en el subtítulo.
  - **Mes en curso al mismo día**: con el mes en curso elegido, leads/cierres/revenue se comparan contra lo que llevaban los 3
    meses previos al mismo día (`hastaDia` en focos.ts); en periodos largos que lo incluyen, el promedio usa sólo meses completos.
  - Volumen Diario / Semanal / Mensual (`PorDiaChart`). TODAS las tablas ordenables (`TablaOrden` en piezas.tsx).
  - **Inversión fijada** (`INVERSION_ACORDADA` en anual.ts) para los meses sin tab o con tab copiado (sep-2026+): i24 $589,440
    + NURA $38,910 + EB $1,990 + CyT $4,917 + Doorvel $708 + Meta $16,282 (placeholder = agosto); MeLi sigue del deal.
  - **¿Por qué no reciben leads?** (`lib/portales/sinLeads.ts`, `?view=sinleads&inmo=`, UI `SinLeads.tsx`): por inmobiliaria, cada
    publicada sin lead en 30 d con UN motivo (no se muestra → recién → cara ≥1.3× colonia → sin demanda → ficha débil → casi nadie
    la ve → sin causa visible) usando el scoring de avisos (`datosDe`). Cobertura v2 trae los zombies por motivo barato (sin
    scoring). Se abre desde Cobertura (Por inmobiliaria), «Destacados sin un lead» y «Uso del cupo» en Publicación.
  - Publicación: «¿Por qué no se usa?» bajo la bolsa de i24, simples y Oro Premium (sin asignar en el tool vs asignado sin
    publicar, por inmobiliaria con su motivo), leyenda de colores del uso del cupo y tooltip por celda.
- **10-dic-2026:** uso del cupo = verde SÓLO al 100% (amarillo 70–99%, rojo < 70%; «(+N)» si hay de más); el dinero sin usar va en
  chiquito. «¿Por qué no reciben leads?» usa UNA regla (`clasificar` en sinLeads.ts) para la red (Cobertura v3) y la inmobiliaria, con el
  mercado del scoring (`getMercado` + `mercadoDeProp`, extraído de `datosDe`): No difundida → Caída en todos → Fuera de i24 → Recién →
  Cara → Sin demanda → Ficha débil → Casi nadie la ve → Sin causa visible. Inversión sep+ = facturas de DRIDCO sin IVA + paquete de
  Degohouse (`I24_ACORDADO` en anual.ts) y Meta = campañas B2C desde su API (`metaGasto.ts`; sin token en Vercel lee
  `metaGasto.json`, se refresca con `node scripts/meta_gasto.mjs`).

## /portales → Asignación (fase 3, nov-2026)

La hoja de Ale para escribir el número de avisos de cada inmobiliaria en vivo, con las mismas columnas que
tools.pulppo.com → Asignación de avisos (ZD SD · SD · ZD D · D · Simple · Oro Premium · Oro · Plata). Sólo internos.
- **Datos** (`lib/portales/asignacion.ts`, API `/api/portales/asignacion`, caché 30 min): modelo, % regalía, regalía /mes y
  excepciones SD/D de la pestaña «Asignación» del Sheet `1EzkDZ…` leída por `export?format=csv&gid=839916250` (🔴 gviz por
  nombre devuelve SÓLO una parte de esa pestaña: adivina encabezados). Encabezados por NOMBRE. Mongo: cupo de hoy
  (`adassignmentcompanycupos`, último por compañía y portal), inventario en venta y ZD (4 alcaldías), en línea por nivel
  (i24 sólo en NUESTRAS cuentas; OFFLINE fuera, igual que Publicación).
- **Reglas** (`lib/portales/asignacionReglas.ts`, pura, corre en el navegador y se mueve en vivo): Equipos Premium 35% SD +
  15% D de la venta, tope 50% de su regalía; Equipos 15% + 10%, tope 40%; Premium al 15% usa el tope de Equipos; si no
  cabe se recorta parejo; excepciones del Sheet mandan; Red/SaaS sólo simples; Diamond aparte (205 SD fijos, 130 = Premier
  con costo fijo fuera de la bolsa). Gasto sin IVA: i24 a precio de lista + MeLi a costo literal ($1 por publicación, +$42.17 por Oro Premium, con IVA).
- **Borrador compartido** (`lib/portales/asignacionStore.ts`): Blob en Vercel (sin Blob = sólo lectura y lo dice), local en
  `.portales/asignacion.json`. Uno solo, gana el último que guarda; historial de quién guardó. Lo no guardado vive en
  localStorage. NO escribe en la herramienta de i24: se descarga CSV en el orden de la herramienta (A–Z ASCII).

## /1-5-10/pauta → «Meta vs CRM» (25-nov-2026)

Para Habi: por campaña B2C y mes, lo que reporta Ads Manager contra lo que llegó al CRM. Motor
`src/lib/pauta/desempeno.ts`, API `/api/pauta/desempeno`, UI `src/app/1-5-10/pauta/MetaVsCrm.tsx` (botón «Meta vs CRM»
junto a los programas).
- **Meta**: con `META_ACCESS_TOKEN` en Vercel va en vivo (caché 1 h); sin él lee `src/lib/pauta/metaFoto.json`, que se
  refresca con `node scripts/meta_snapshot.mjs` (token en `~/pulppo-automation/creds/meta_token.txt`).
  «Resultado» de Meta = clic a WhatsApp (pixel Lead = el CLIC) + formulario instantáneo + conversación iniciada.
- **CRM**: cruce por nombre EXACTO en `leads.campaign` (y el id numérico de may–jul). Personas = contactos únicos por
  campaña y mes MX; visitaron/ofertaron = después del primer lead, cualquier propiedad. «Sin etiqueta» sólo en
  campañas de una propiedad: pulppo.com/WhatsApp sin campaña ni lead de portal sobre ella; posibles, no se suman.
- Ago–nov 2026: Meta 422 resultados vs 91 personas (22%). La brecha grande: formularios instantáneos (Lighting House)
  y conversaciones de WhatsApp directo NO entran al CRM.
