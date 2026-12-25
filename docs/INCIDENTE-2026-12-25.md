# Incidente y mejoras — 25 de diciembre de 2026

Registro completo de los problemas detectados en producción (`api.guild-exilium.com` y `www.guild-exilium.com`), las correcciones aplicadas y las mejoras pendientes recomendadas.

---

## 1. Resumen ejecutivo

- **Error en Discord (`500 global_unhandled` / `Cannot read properties of undefined (reading 'get')`):** **RESUELTO.** El fix del PR #2 (`22c0134`) ya existía en `main`, pero el Worker en producción nunca se había desplegado porque `wrangler deploy` fallaba por exceder el límite gratuito de 5 cron triggers por cuenta (`code: 10072`). Se consolidaron los 4 crons en 1 solo (`* * * * *`) con minutos escalonados y se desplegó el Worker.
- **Deploy automático de Cloudflare Pages (`HTTP 403`):** **RESUELTO.** Se creó el token `Exilium Pages Deploy` con permiso `Account → Cloudflare Pages → Edit` y se guardó como secreto `CLOUDFLARE_PAGES_API_TOKEN` en GitHub Actions. El frontend ya se publica desde `main`.
- **Política de privacidad (`deploy/privacy.html`):** **RESUELTO.** Actualizado propietario/responsable a **Pandazum**, correo de contacto a **`exiliumguild2025@gmail.com`** y fecha de última actualización a **25 de diciembre de 2026**.

---

## 2. Problemas detectados y causa raíz

| Problema | Causa raíz | Impacto |
|---|---|---|
| Alertas en Discord: `Error en global_unhandled` — `Cannot read properties of undefined (reading 'get')` (HTTP 500) | Producción seguía ejecutando un Worker anterior al commit `22c0134` (PR #2, 26-sep-2026), donde `GET /media/*` llamaba a `env.EXILIUM_MEDIA.get(key)` sin comprobar si el binding R2 existe. Las alertas en Discord tampoco incluían los campos `Path` ni `Método` añadidos en `22c0134`. | Cada petición a `/media/*` devolvía `500` y enviaba alerta a Discord `#errores`. |
| `Deploy Exilium Worker` fallaba en todos los intentos (`36257562999`, `36257720493`, `36257813565`) | 1) Inicialmente `wrangler.toml` incluía `[[r2_buckets]]` sin R2 activado en la cuenta (`code: 10042`).<br>2) Luego `workers_dev = true` requería permisos de subdominio (`code: 10000`).<br>3) Finalmente, al tener **4 cron triggers** (`*/5 * * * *`, `*/30 * * * *`, `0 */6 * * *`, `* * * * *`), se superaba el límite de **5 cron triggers por cuenta** en Workers Free (`code: 10072`). | El código de `main` no llegaba a producción. |
| `Deploy Exilium Frontend (Pages)` fallaba con `HTTP 403` (`42624745406`, `42692383436`, `51791850380`) | El secreto de CI (`CLOUDFLARE_PAGES_API_TOKEN` / fallback `CLOUDFLARE_API_TOKEN`) no tenía el permiso `Account → Cloudflare Pages → Edit` sobre el proyecto `exilium-battlepass`. | Los cambios en `deploy/` no se publicaban en `www.guild-exilium.com`. |
| URLs rotas en `config:hall_of_fame` (KV) | `GET /api/hall-of-fame` sigue devolviendo dos URLs antiguas bajo `exilium-blizzard.mitzumitzukyhs.workers.dev/media/...`, mientras que `workers_dev = false` desactivó ese host (`404 error code: 1042`). | Los videos/imágenes del Salón de la Fama no cargan hasta activar R2 o migrar las URLs. |
| `Smoke test production` falla con `403` en GitHub Actions | Tanto en el workflow del Worker como en el de Pages, las peticiones `curl` desde los runners de GitHub Actions reciben `HTTP 403` de la protección de Cloudflare (WAF/Bot Fight Mode), aunque las URLs responden `200`/`302`/`503` desde clientes normales. | Ambos workflows aparecen en rojo al final aunque el deploy haya tenido éxito. |
| Datos de contacto desactualizados en `deploy/privacy.html` | Secciones 1, 8 y 13 mantenían el propietario y correo anteriores. | Información legal/contacto desactualizada. |

---

## 3. Cambios realizados

### Commit `7818a06` — Consolidación de crons y tests del Worker
- **`wrangler.toml`:** reemplazados los 4 cron triggers por uno solo (`crons = ["* * * * *"]`) para no superar el límite de 5 crons de Workers Free.
- **`worker/index.js` (`scheduled()`):** despacho unificado desde `* * * * *` con minutos UTC escalonados para evitar colisiones de subrequests:
  - **Casino (`tickStateMachine`):** cada minuto.
  - **Blizzard (`syncAllPlayers`):** cada 5 minutos (`minute % 5 === 0`).
  - **Guild ranking (`buildGuildRanking`):** cada 30 minutos (`minute % 30 === 2`, con la lectura de `cache:guild-ranking:partial` movida dentro del `try/catch`).
  - **Noticias (`runNewsCron`):** cada 6 horas (`minute === 4 && hour % 6 === 0`, ahora dentro de `ctx.waitUntil` y `try/catch` registrando en `cron_news`).
  - Mantiene compatibilidad si se invoca con expresiones cron legacy (`*/5 * * * *`, `*/30 * * * *`, `0 */6 * * *`).
- **`tests/worker-cron-media.test.js`:** 6 tests nuevos que validan:
  - `GET /media/*` devuelve `503` claro sin llamar a `logError` (sin alertas a Discord) cuando falta `EXILIUM_MEDIA`.
  - El despachador `scheduled()` ejecuta cada tarea en su minuto UTC exacto sin juntar tareas pesadas.
  - Captura de errores en `cron_news` y `cron_guild_ranking`.

### Commit `5850a77` — Política de privacidad
- **`deploy/privacy.html`:** actualizado en las secciones **1**, **8** y **13**:
  - Propietario / Responsable: `Pandazum`
  - Correo de contacto: `exiliumguild2025@gmail.com`
  - Última actualización: `25 de diciembre de 2026` (encabezado y pie de página).
- Verificado sin referencias restantes a los datos anteriores.

### Secretos de CI actualizados (sin valores sensibles en el repo)
- Cloudflare API Token creado: **`Exilium Pages Deploy`** (`Sin caducidad`, alcance de cuenta completa, permiso **`Cloudflare Pages: Editar`**).
- Guardado en GitHub Actions Secrets como **`CLOUDFLARE_PAGES_API_TOKEN`**.

---

## 4. Verificación en producción

- **Tests automatizados:** `npx --yes vitest@3.1.1 run` → **5 archivos, 101/101 tests pasando**.
- **Deploy Worker (`Deploy Exilium Worker`, run `51790738500`):**
  - `Deploy Worker only`: **✓**
  - Version ID desplegado: `f86c3705-0225-47f8-b397-3da339e60716`
  - Triggers activos: `api.guild-exilium.com (custom domain)` y `schedule: * * * * *`
  - Comprobaciones en vivo:
    - `GET https://api.guild-exilium.com/media/diag-check` → **`503`** (antes `500 global_unhandled`; sin spam a Discord).
    - `/api/health` → `200`, `/api/rbg/catalog` → `200`, `/api/rbg/roster` → `200`, `/api/news` → `200`, `/api/hall-of-fame` → `200`, `/api/casino/auth/discord?redirect=...` → `302`.
- **Deploy Frontend (`Deploy Exilium Frontend (Pages)`, run `51795519917`):**
  - `Validate Cloudflare credentials`: **✓**
  - `Deploy Pages`: **✓** (`exilium-battlepass`, rama `main`).
  - Comprobaciones en vivo:
    - `https://www.guild-exilium.com/` → `200`
    - `https://www.guild-exilium.com/privacy` → `200` (`Pandazum`, `25 de diciembre de 2026`, y correo ofuscado por Cloudflare Email Protection que decodifica exactamente a `exiliumguild2025@gmail.com`).
    - `https://www.guild-exilium.com/sala-pandacoins-standalone` → `200` (ruleta 3D `three.min.js` presente, sin `workers.dev`).
    - `https://www.guild-exilium.com/liga-rbg` → `200`.

> **Nota de prueba diagnóstica:** antes del fix se hizo un único `GET https://api.guild-exilium.com/media/diag-check` (~`2026-12-25T12:45:27Z`) para confirmar que producción seguía devolviendo `500`.

---

## 5. Futuras mejoras recomendadas

### Prioridad alta (P1)
1. **Restaurar media del Salón de la Fama (`config:hall_of_fame`):**
   - Hoy existen dos URLs antiguas que devuelven `404 (1042)`:
     - `https://exilium-blizzard.mitzumitzukyhs.workers.dev/media/1778264541950_panda.mp4`
     - `https://exilium-blizzard.mitzumitzukyhs.workers.dev/media/1786366592487_09b5a0e7-4269-4188-95b1-c58d0b79cc74.webp`
   - **Opción A (recomendada si subirás videos desde Admin):** activar **R2** en Cloudflare Dashboard, crear bucket `exilium-media`, descomentar `[[r2_buckets]]` en `wrangler.toml`, redeploy del Worker y actualizar esas URLs en KV/Admin a `https://api.guild-exilium.com/media/...`.
   - **Opción B (sin activar R2):** subir esos archivos como assets estáticos en `deploy/assets/` (o YouTube/CDN externo) y actualizar `config:hall_of_fame`.
2. **Arreglar los smoke tests en GitHub Actions (`HTTP 403`):**
   - Ambos workflows (`deploy-worker.yml` y `deploy-pages.yml`) terminan en rojo en el paso `Smoke test production` porque Cloudflare bloquea `curl` desde los runners de GitHub Actions.
   - **Mejora:** crear una regla WAF específica en Cloudflare (p. ej. omitir reto/bloqueo solo si coincide un header secreto `X-CI-Smoke-Test`, guardado en GitHub Secrets) o validar el deploy con un endpoint/API autenticada de Cloudflare **sin** desactivar la protección global del sitio.

### Prioridad media (P2)
3. **Observabilidad del Worker en Cloudflare:**
   - Habilitar `[observability]` (`enabled = true` y `[observability.traces] enabled = true`) en `wrangler.toml` y revisar si conviene actualizar `compatibility_date` (actualmente `2024-01-01`) tras probar cambios en staging/tests.
4. **Actualizar GitHub Actions a Node 24:**
   - Los runs muestran warning de deprecación de Node.js 20 en `actions/checkout@v4` y `actions/setup-node@v4`; actualizar a sus versiones vigentes compatibles con Node 24.
5. **Revisión y merge del PR #8 (`docs/runbook-despliegue`):**
   - Fusionar `docs/DEPLOY.md` y `.github/pull_request_template.md`, y enlazar este documento desde allí si hace falta.
6. **Auditar `exilium-app-auth` y el resto de referencias a `workers.dev`:**
   - `deploy/js/admin.js:4067` aún apunta a `https://exilium-app-auth.mitzumitzukyhs.workers.dev`; confirmar que sigue activo y considerar moverlo a un subdominio propio (p. ej. `auth.guild-exilium.com`).
7. **Alertas de Discord más completas:**
   - En `worker/index.js`, pasar también `method: request.method` en `logError(..., 'casino_ws', ...)` (actualmente solo envía `path`).
   - Considerar *rate limiting* / deduplicación en `worker/errors.js` para evitar ráfagas repetidas al canal `#errores` si un error ocurre en bucle.

### Prioridad baja (P3)
8. **Revisar pipeline de noticias (`runNewsCron`):**
   - En la verificación del 25-dic, los artículos públicos más recientes de `GET /api/news` tenían fecha de junio de 2026 (`2026-06-21`). Confirmar desde `/admin` (`GET /admin/news/cron-status`) si el cron está importando borradores pendientes de aprobación o si alguna fuente RSS/traducción IA está fallando (ahora cualquier excepción quedará registrada como `cron_news` en Discord/KV).
9. **Correr los tests automáticamente en CI:**
   - Añadir un job previo en los workflows de deploy (o un workflow de PR) que ejecute `npm test` / `npx vitest run` antes de desplegar a producción.

---

## 6. Actualización posterior — Blizzard en pausa (modo mantenimiento)

El mismo 25-dic-2026, tras desplegar el cron único, apareció un **segundo error distinto** en Discord `#errores`:

- **`Error en cron_guild_ranking`** (`13:32:12Z` y `14:02:12Z`, minutos `:02` y `:32` UTC):
  > `Blizzard OAuth: BLIZZARD_CLIENT_ID o BLIZZARD_CLIENT_SECRET no configurados en env.`

### Diagnóstico confirmado en producción
- En el Worker **`exilium-blizzard`** faltan los secretos `BLIZZARD_CLIENT_ID` y/o `BLIZZARD_CLIENT_SECRET` **desde septiembre de 2026**:
  - `GET /api/guild-ranking`: `generated_at: 2026-09-07T16:00:35.894Z`
  - `GET /api/players`: últimos `last_success` en `2026-09-12 / 2026-09-13`, con `sync_status: "error"` y el mismo mensaje de Blizzard OAuth.
- Antes no saltaba en Discord porque:
  - El deploy del Worker estaba bloqueado (límite de 5 crons).
  - `syncAllPlayers()` (`worker/players.js`) atrapa el error en silencio y solo lo guarda en KV (`last_error`), mientras que `buildGuildRanking()` (`worker/guild-ranking.js`) sí lanza la excepción hacia `logError(..., 'cron_guild_ranking')`.

### Decisión y fix aplicado (sin añadir credenciales)
Por decisión del responsable del repo, el proyecto queda **en pausa / sin esas credenciales** hasta que el cliente reactive el acuerdo. Para evitar spam en Discord y escrituras innecesarias de error en KV:
- En `worker/index.js` (`scheduled()`), se valida `hasBlizzardCreds = Boolean(env?.BLIZZARD_CLIENT_ID && env?.BLIZZARD_CLIENT_SECRET)`.
- Si faltan, tanto **`syncAllPlayers` (`*/5`)** como **`buildGuildRanking` (`*/30`)** se omiten con un `console.log` informativo (sin `logError`, sin alerta a Discord y sin ensuciar KV).
- El cron del **casino** (`tickStateMachine`) y el de **noticias** (`runNewsCron`) siguen funcionando normalmente.
- Añadido test específico en `tests/worker-cron-media.test.js` que verifica esta omisión silenciosa.
- **No se requiere ningún cambio de código para reactivar Blizzard:** basta agregar los secretos en Cloudflare y ambos jobs volverán a ejecutarse en el siguiente ciclo.

---

## 7. Checklist para retomar el proyecto sin perderse

Si algún día se retoma este repo, seguir este orden:

1. **Secretos del Worker (`Cloudflare Dashboard → Workers y Pages → exilium-blizzard → Settings → Variables and Secrets`):**
   - Agregar `BLIZZARD_CLIENT_ID` y `BLIZZARD_CLIENT_SECRET` (desde `https://develop.battle.net/access/clients`).
   - Confirmar que también sigan activos `ADMIN_KEY`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_WEBHOOK_URL` y `FRONTEND_URL`.
   - Esperar 5–32 min y verificar `GET /api/players` (`sync.sync_status === "ok"`) y `GET /api/guild-ranking` (`generated_at` reciente).
2. **Media del Salón de la Fama:**
   - Activar R2 (`exilium-media`) + descomentar `[[r2_buckets]]` en `wrangler.toml`, **o** mover los dos archivos antiguos a `deploy/assets/` y actualizar `config:hall_of_fame` en KV.
3. **CI / Despliegues:**
   - Revisar y fusionar el PR #8 (`docs/runbook-despliegue`).
   - Resolver el `HTTP 403` del paso `Smoke test production` en `deploy-worker.yml` y `deploy-pages.yml` (regla WAF con header secreto o verificación por API de Cloudflare).
   - Actualizar `actions/checkout` y `actions/setup-node` a versiones con Node 24 y agregar `npm test` como gate previo al deploy.
4. **Orden y limpieza de deuda técnica conocida:**
   - Hay archivos heredados y docs que se contradicen (por ejemplo, `README.md` y `docs/RULETA.md` sobre el diseño oficial de la ruleta — confirmar qué versión vive en `deploy/sala-pandacoins-standalone.html` antes de tocar casino).
   - Auditar `deploy/js/admin.js:4067` (`https://exilium-app-auth.mitzumitzukyhs.workers.dev`) y decidir si migrarlo a subdominio propio.
   - Revisar `GET /admin/news/cron-status` (los artículos públicos visibles en `/api/news` son de junio de 2026).
   - Habilitar `[observability]` (logs + traces) en `wrangler.toml` y deduplicación/rate-limit en `worker/errors.js`.
   - Revisar las funciones `syncAllPlayers()` (para que no deje de alertar si falla Blizzard cuando *sí* hay credenciales) y `casino_ws` (añadir `method` al `logError`).

