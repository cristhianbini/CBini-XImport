<div align="center">

<img src="app/public/favicon.svg" width="96" height="96" alt="Logotipo de CBini XImport">

# CBini XImport

**Migración, Despliegue Inteligente de Aplicaciones e Ingeniería Evolutiva**

*Tu código. Tu servidor. Tu autonomía.*

[![Versión](https://img.shields.io/badge/versi%C3%B3n-0.6.1-e5484d)](CHANGELOG.md)
[![Estado](https://img.shields.io/badge/estado-development%20preview%20·%20no%20apto%20para%20producci%C3%B3n-orange)](docs/status.md)
[![Licencia: Apache-2.0](https://img.shields.io/badge/licencia-Apache--2.0-blue)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A524-339933?logo=node.js&logoColor=white)](package.json)
[![Plataforma](https://img.shields.io/badge/destino-Ubuntu%2024.04%20LTS-E95420?logo=ubuntu&logoColor=white)](docs/install.md)

[English](README.md) · [Português](README.pt-BR.md) · **Español**

</div>

---

## Presentación

**CBini XImport** ayuda a llevar aplicaciones creadas en plataformas externas a una infraestructura **propia**. Importa el código, comprende su ingeniería, planifica la migración, genera una versión adaptada, la compila y la prueba en un sandbox aislado, la despliega en tu servidor con aprobación humana y la sigue evolucionando después.

**Alcance actual:** el análisis y la planificación cubren proyectos Lovable / React / Vite / Supabase. La adaptación, la compilación y el despliegue atienden hoy **aplicaciones web estáticas sin backend gestionado**. Los proyectos que dependen de Supabase se analizan y planifican, pero su adaptación queda **bloqueada con el motivo explícito** hasta que la migración de base de datos y autenticación se construya y se compruebe.

Desarrollado por **[CBini Soluções em TI](https://www.cbini.com.br)** (Brasil). Creado por **Cristhian Bini**, Founder, Creator & Product Owner.

> **Development Preview — no apto para producción.** La versión **0.6.1** es una *vista previa de desarrollo*. Todo lo descrito abajo está implementado y cubierto por pruebas automatizadas, pero **todavía no se ha homologado ninguna instalación independiente**. Las compilaciones y despliegues reales en el sandbox solo se ejecutan en una VM dedicada (Ubuntu 24.04 + Podman rootless), y esa homologación es el próximo hito. Los agentes de IA están implementados, pero **desactivados** hasta una autorización explícita.

## ¿Por qué XImport?

Crear una aplicación no debería significar quedar atado para siempre a la plataforma donde nació. XImport existe para que desarrolladores y empresas puedan **comprender, adaptar, desplegar y seguir evolucionando** sus aplicaciones en infraestructura que controlan, con la IA haciendo el trabajo pesado y **personas aprobando cada etapa crítica**.

## El problema

| Dolor | Qué hace XImport |
|---|---|
| Las aplicaciones generadas en plataformas alojadas quedan atadas a ellas (ejecución, base de datos, autenticación, facturación) | Las importa, analiza y adapta para ejecutarse en tu servidor |
| Nadie sabe qué contiene realmente el código generado | Análisis estático con **evidencia, confianza y base** en cada hallazgo (hecho × inferencia × requiere validación) |
| Migrar a ciegas rompe la producción | Versiones inmutables, comprobación de preparación que **bloquea explicando el motivo**, aprobaciones, rollback |
| Tras migrar, el sistema ya no puede evolucionar | **Ingeniería Evolutiva**: línea de vida de versiones, detección de divergencias, solicitudes en lenguaje natural que se convierten en misiones de ingeniería |
| Herramientas de IA que ejecutan código no confiable o guardan tus claves | El código importado **nunca se ejecuta** en el servidor de XImport; las compilaciones solo en un ejecutor aislado; los proveedores de IA usan **tus** claves de API, nunca suscripciones personales |

## Diferenciales

- **Ingeniería, no generación de código.** El valor de XImport es *conocer* el sistema (memoria, diagnóstico, decisiones) y *proteger la producción*. No intenta ser otro generador de aplicaciones.
- **Verificado, no declarado.** Una etapa solo está "terminada" cuando el sistema comprueba la evidencia: salidas, hashes, health checks. Los códigos de salida y las afirmaciones de la IA no bastan.
- **Gobernanza humana.** *La IA ejecuta. El humano decide.* La ejecución real, el despliegue y la migración de datos requieren aprobación explícita.
- **Autoalojado y portable.** Un servicio `docker compose` más un ejecutor de sandbox separado, sin depender de la nube del proveedor.

## Estado de las funcionalidades

Leyenda: ✅ implementado y validado por pruebas automatizadas · 🧪 implementado, ejercitado solo en simulación/dobles de prueba (ejecución real pendiente de homologación) · ⏸️ implementado, desactivado hasta autorización · 📐 planificado

| Área | Capacidad | Estado |
|---|---|---|
| Importación | ZIP y GitHub público con defensas (zip slip, zip bomb, symlinks, SSRF/DNS rebinding), cola en segundo plano con progreso real, detección de duplicados, versiones inmutables y rollback | ✅ |
| Análisis | Clasificación arquitectónica (SPA/SSR/SSG/híbrida/API; Next.js, Nuxt, Remix, Astro, SvelteKit, TanStack Start…), inventario de tecnologías, uso de Supabase, Edge Functions, integraciones, credenciales clasificadas **sin guardar valores** | ✅ |
| Planificación | Diagnóstico por capacidad, plan de migración, informe Markdown idéntico al panel | ✅ |
| Adaptación | Preparación para el stack de referencia (web estática con npm); versión adaptada independiente y reproducible; diff de cada cambio | ✅ |
| Sandbox | Política Podman rootless (sin red, raíz de solo lectura, sin capabilities, límites de recursos, nunca un socket de contenedores); autoprueba de aislamiento | 🧪 |
| Compilación y pruebas | `npm ci --ignore-scripts` → build → pruebas en el sandbox; artefacto verificado por el sistema con evidencia SHA-256 | 🧪 |
| Despliegue | Release en tu servidor con health check que confirma el artefacto servido; rollback automático y manual; recuperación tras reinicio | 🧪 |
| Evolución | Línea de vida (importado/adaptado/homologado/publicado), comparación por hash, divergencia, solicitudes → misiones | ✅ |
| Ingeniería multiagente | 8 roles, modalidades de equipo, misiones con dependencias y aprobaciones, memoria versionada del proyecto, catálogo real de modelos | ✅ |
| Ejecución por IA | Ejecutor independiente del proveedor (presupuesto, tiempo, cancelación, herramientas denegadas) y adaptador OpenCode validado contra la especificación oficial | ⏸️ |
| Administración | Cuentas locales (sin contraseña por defecto, token de configuración de un solo uso), sesiones, bloqueo, auditoría append-only con hash encadenado, copias en línea | ✅ |
| Instalador | Ubuntu 24.04 + Docker Compose e instalación del ejecutor del sandbox (simulación por defecto) | 🧪 |
| XImport Studio | Entorno de dos paneles: conversación/plan/aprobaciones + preview/código/diff/logs | 📐 |
| Publicación y migración de base de datos | Publicación con Cloudflare Tunnel/DNS; Supabase → PostgreSQL/autenticación propios | 📐 |

**Homologado en un entorno real:** todavía nada. La primera instalación independiente se hará en una VM VirtualBox con Ubuntu Server 24.04 LTS ([guion](docs/install.md)).

## Cómo funciona

```mermaid
flowchart LR
    A[ZIP o repositorio<br/>público de GitHub] --> B[Importación segura<br/>snapshot inmutable]
    B --> C[Análisis estático<br/>arquitectura · tecnologías · secretos]
    C --> D[Diagnóstico y<br/>plan de migración]
    D --> E[Versión adaptada<br/>original intacto]
    E --> F[Build y pruebas en sandbox<br/>Podman rootless · sin red]
    F --> G{Aprobación<br/>humana}
    G --> H[Despliegue en tu servidor<br/>health check]
    H --> I[Ingeniería<br/>evolutiva]
    I -. solicitud de cambio .-> D
    H -. fallo .-> R[Rollback automático]
```

Este es el flujo objetivo. Cada etapa está implementada y cubierta por pruebas automatizadas. La cadena completa **todavía no se ha ejecutado de punta a punta en infraestructura real** (es el hito de la homologación).

## Arquitectura

```mermaid
flowchart TB
    UI[Panel de administración<br/>React 19 · Vite · Tailwind] -->|API JSON tipada| API[API<br/>Fastify 5 · Zod]
    API --> CORE[Núcleo — cero dependencias externas<br/>safe · scan · db · jobs · engine · adapt · freevalue]
    CORE --> DB[(SQLite<br/>WAL · auditado)]
    CORE --> SNAP[(Snapshots inmutables<br/>y versiones adaptadas)]
    API -->|solo encola| SPOOL[[Cola de trabajos<br/>en directorio]]
    SPOOL --> RUN[Ejecutor del sandbox<br/>proceso separado en el host]
    RUN -->|podman run · construido por la política| CT[Contenedores rootless<br/>build · pruebas · aplicación]
    API -. desactivado hasta autorización .-> ENG[Adaptador de IA<br/>OpenCode dedicado]
```

- **TypeScript en Node.js 24** (eliminación nativa de tipos; sin transpilador en producción).
- La **API nunca ejecuta nada**, solo encola trabajos. El ejecutor es un proceso separado en el host de la VM, con usuario propio, sin acceso a la base de datos ni a la configuración de XImport.
- El análisis estático es **offline y puro**. Las reglas arquitectónicas se garantizan con pruebas (sin `child_process`, `eval` ni red en el núcleo).

## Ingeniería multiagente

Ocho roles de ingeniería (analista, arquitecto, base de datos, seguridad, desarrollador, calidad, infraestructura y despliegue) se agrupan dinámicamente según la modalidad (*Económico*, *Inteligente*, *Potencia Máxima*, *Personalizado*). Un plan se convierte en una misión con tareas, dependencias, aprobaciones, journal y memoria versionada del proyecto. Los modelos provienen del catálogo real del motor conectado. El contenido del proyecto siempre se trata como **dato no confiable**, nunca como instrucción. La ejecución por IA está implementada y **desactivada** ([propuesta de activación](docs/ai-activation.md)).

## Sandbox y aislamiento

Cada fase de compilación se ejecuta en un contenedor Podman rootless creado por una única política probada: `--network=none`, `--read-only`, `--cap-drop=ALL`, `no-new-privileges`, límites de memoria/CPU/PIDs, `--pull=never` con imagen fijada por digest, montajes restringidos a las raíces permitidas y aplicaciones publicadas solo en `127.0.0.1`. **Nunca se monta un socket de contenedores.** El ejecutor rechaza trabajos reales si Podman no está en modo rootless, y el instalador solo lo activa tras superar una autoprueba de aislamiento ([detalles](docs/sandbox.md)).

## Importación y migración

La importación acepta archivos ZIP o repositorios **públicos** de GitHub. Los archivos se validan antes de escribir un solo byte, y los valores de `.env` y las claves nunca se almacenan. La adaptación empieza por un **stack de referencia** (aplicaciones web estáticas construidas con npm). Los proyectos fuera de él se bloquean con el motivo explícito (por ejemplo, backend Supabase, SSR, funciones de servidor o secretos expuestos), en lugar de "soportarlos" en el papel. La migración de base de datos, usuarios y archivos está planificada como misiones propias, siempre con aprobación.

## Despliegue independiente

La compilación produce un **artefacto inmutable** identificado por SHA-256. El despliegue sirve exactamente ese artefacto, y el health check debe informar el mismo hash; si falla, la release anterior se restaura automáticamente. Las releases se restauran tras reiniciar la VM. Cada trabajo conserva logs y un archivo de evidencia con su propio hash.

## Ingeniería Evolutiva

Un sistema migrado que no puede mantenerse vuelve a depender de alguien. XImport mantiene la **línea de vida de las versiones** (importado, adaptado, homologado, publicado), compara versiones por hash, detecta divergencias con lo que está en producción y convierte solicitudes en lenguaje natural en misiones con solo los especialistas necesarios, con la protección de la producción incorporada (análisis → aprobación → desarrollo aislado → pruebas → preview → aprobación → actualización controlada → validación).

**XImport Studio (planificado):** entorno de dos paneles, con conversación, plan y aprobaciones a la izquierda y preview, código, diff, logs y despliegue a la derecha, construido sobre el motor de misiones, el sandbox y la evolución que ya existen ([visión](docs/evolution.md)).

## Autonomía tecnológica

Propiedades verificadas en el código, no promesas:

- **Sin llamadas a CBini.** XImport no contacta servicios de CBini. El uso de red saliente se limita a las importaciones de GitHub y al motor de IA que **tú** configuras.
- **Ningún bloqueo por licencia.** No existe activación, clave de licencia ni certificado: el uso es libre bajo la Apache License 2.0.
- **Tus datos se quedan contigo.** Base de datos SQLite, snapshots inmutables, artefactos y copias de seguridad residen en tu servidor; la desinstalación conserva los datos por defecto.
- **Tus claves de IA, tu elección.** Los proveedores solo se contactan a través del motor que configuras, con tus propias claves de API y límites de gasto. El código fuente nunca se envía a un proveedor sin autorización explícita de un administrador, por proyecto.

## Seguridad y gobernanza humana

- El código importado nunca se ejecuta en el servidor de XImport; todo contenido es dato no confiable.
- Los **valores** de credenciales nunca se almacenan, registran ni muestran; solo nombres, clases y ubicaciones.
- Panel en loopback por defecto; acceso remoto por túnel SSH o Cloudflare Access (falla cerrada).
- Sin contraseñas por defecto; auditoría append-only con hash encadenado.
- La ejecución real, el despliegue, la migración de datos y la activación de la IA requieren aprobación humana.

Informa vulnerabilidades en privado: [SECURITY.md](SECURITY.md).

## Requisitos e instalación

| | Mínimo | Recomendado |
|---|---|---|
| Sistema | Ubuntu Server 24.04 LTS (64 bits) | ídem (Ubuntu 26.04: por evaluar) |
| CPU / RAM | 2 vCPU / 4 GiB (con sandbox) | 4 vCPU / 8 GiB |
| Disco | 20 GiB libres | 60 GiB |

```bash
git clone https://github.com/cristhianbini/ximport.git && cd ximport   # disponible cuando el repositorio sea público
bash deploy/preflight.sh                 # comprobaciones de solo lectura
bash deploy/install.sh                   # simulación: muestra exactamente lo que se hará
sudo bash deploy/install.sh --apply      # instala XImport (Docker Compose, solo loopback)
sudo bash deploy/runner-setup.sh --apply # ejecutor del sandbox (Podman rootless) + autoprueba de aislamiento
```

El panel escucha solo en `127.0.0.1:8787`; accede mediante un túnel SSH. ⚠️ Los scripts están validados por pruebas automatizadas de simulación, pero **aún no se han homologado en una máquina real**. Guía completa (en portugués): [docs/install.md](docs/install.md).

Desarrollo: `npm ci --ignore-scripts && npm run check && npm start`.

## Capturas de pantalla

Se publicarán capturas reales y saneadas tras la primera homologación ([pautas de captura](docs/assets/screenshots/README.md)). Espacios reservados:

| Espacio | Pantalla | Estado |
|---|---|---|
| 1 | Vista general | captura pendiente |
| 2 | Importación con progreso real | captura pendiente |
| 3 | Análisis de arquitectura y tecnologías | captura pendiente |
| 4 | Adaptación y despliegue (diff, trabajos del sandbox, evidencias) | captura pendiente |
| 5 | Línea de vida de la evolución | captura pendiente |
| 6 | Misiones de ingeniería y aprobaciones | captura pendiente |
| 7 | App de referencia desplegada (VM) | captura pendiente |

## Hoja de ruta

| Versión | Enfoque | Estado |
|---|---|---|
| 0.3–0.5 | Importación segura, análisis, autenticación, centro de ingeniería, ingeniería evolutiva, ejecutor de IA | ✅ entregado |
| **0.6** | Adaptación, ejecutor del sandbox, build/despliegue/rollback verificados, benchmark de referencia | ✅ entregado · homologación pendiente |
| **0.6.1** | Primera versión pública: Apache License 2.0, documentación, Development Preview | ✅ actual |
| 0.7 | Correcciones de la homologación, primera ejecución de IA de solo lectura autorizada, proxy de registro npm, TOTP y usuarios | 📐 |
| 0.8 | Agentes de IA escribiendo en copias de trabajo en el sandbox; diff + preview (primer paso del Studio) | 📐 |
| 0.9 | Migración Supabase → PostgreSQL/autenticación propios; publicación (Tunnel/DNS) | 📐 |
| 1.0 | Versión estable homologada en un servidor independiente | 📐 |

Detalles: [docs/roadmap.md](docs/roadmap.md).

## Documentación

| | |
|---|---|
| Empieza aquí (personas y agentes de IA) | [AGENTS.md](AGENTS.md) → [docs/status.md](docs/status.md) → [docs/handoff.md](docs/handoff.md) |
| Arquitectura y decisiones | [docs/architecture.md](docs/architecture.md) · [docs/decisions.md](docs/decisions.md) |
| Seguridad | [SECURITY.md](SECURITY.md) · [docs/security.md](docs/security.md) · [docs/sandbox.md](docs/sandbox.md) |
| Instalación, pruebas, publicación | [docs/install.md](docs/install.md) · [docs/testing.md](docs/testing.md) · [docs/deployment.md](docs/deployment.md) · [docs/release.md](docs/release.md) |
| IA y evolución | [docs/ai-activation.md](docs/ai-activation.md) · [docs/evolution.md](docs/evolution.md) |
| Licencia | [LICENSE](LICENSE) (Apache 2.0) · [NOTICE](NOTICE) · [docs/freevalue.md](docs/freevalue.md) · [MANIFESTO.md](MANIFESTO.md) |

La documentación interna está en portugués de Brasil.

## Colaboradores

- **Cristhian Bini**: Founder, Creator & Product Owner; visión, decisiones de producto y todas las aprobaciones.
- **CBini Soluções em TI**: desarrolladora y titular de los derechos.
- **Ingeniería colaborativa con IA**, siempre bajo dirección humana: **Claude** (Claude Opus 5.5, de Anthropic) escribió la mayor parte del código, las pruebas y la documentación en las misiones 004–009, trabajando en **[OpenCode](https://opencode.ai)**, el entorno de desarrollo; **ChatGPT** (OpenAI) brindó apoyo consultivo en las propuestas institucionales, estratégicas y de licencias. Consulta [CONTRIBUTORS.md](CONTRIBUTORS.md) y [PROVENANCE.md](PROVENANCE.md).

Cómo contribuir: [CONTRIBUTING.md](CONTRIBUTING.md).

## Licencia

CBini XImport es **código abierto** bajo la **[Apache License 2.0](LICENSE)**, una licencia aprobada por la OSI: puedes usarlo, modificarlo y distribuirlo, incluso comercialmente, según sus términos. Las atribuciones están en [NOTICE](NOTICE). Los nombres y marcas CBini, XImport y FreeValue no se licencian (Apache 2.0, sección 6).

**FreeValue** es la filosofía detrás del proyecto, no una licencia: todas las personas reciben las mismas funcionalidades, y reconocer el valor del software es una elección voluntaria — difundirlo, informar problemas, contribuir con código. No hay activación, certificado ni pago en XImport ([detalles](docs/freevalue.md)).

<div align="center">

*La tecnología es nuestra contribución. El valor es tu elección.*

**Tu código. Tu servidor. Tu autonomía.** · **La IA ejecuta. El humano decide.**

[www.cbini.com.br](https://www.cbini.com.br)

</div>
