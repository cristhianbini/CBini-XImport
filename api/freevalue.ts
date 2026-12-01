/**
 * Portal FreeValue — lado da INSTALAÇÃO. Nada é transmitido: a central de licenciamento ainda não existe.
 * A instalação guarda só: identificador aleatório, licença assinada (se houver) e o modo de homologação local.
 * Nenhum recurso depende de licença (FreeValue License). Quando a central financeira existir, a comunicação será opcional e restrita a: installationId, certificado de apoiador e cache do mural.
 * Nunca: código, diagnósticos, projetos, credenciais ou dados do operador.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { appendAudit } from '../db/index.ts';
import { newInstallationId, verifyLicense } from '../freevalue/license.ts';
import { PUBLIC_KEYS, PRODUCT_ID, LICENSE_SERVER_PLANNED_URL } from '../freevalue/keys.ts';
import { buildWall, demoContributions, type WallView } from '../freevalue/wall.ts';
import { requireRole, type Principal } from './auth.ts';
import type { FreeValueStatus, WallResponse } from './contract.ts';

const get = (db: Db, key: string) => (db.prepare("SELECT value FROM settings WHERE scope = 'global' AND scope_id = '' AND key = ?").get(key) as { value: string } | undefined)?.value;
const put = (db: Db, key: string, value: unknown, actor: string) => db.prepare(`INSERT INTO settings (scope, scope_id, key, value, updated_by) VALUES ('global','',?,?,?)
  ON CONFLICT(scope, scope_id, key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`).run(key, JSON.stringify(value), actor);
const del = (db: Db, key: string) => db.prepare("DELETE FROM settings WHERE scope = 'global' AND scope_id = '' AND key = ?").run(key);

export function installationId(db: Db): string {
  const cur = get(db, 'freevalue.installation_id');
  if (cur) return JSON.parse(cur) as string;
  const id = newInstallationId();
  put(db, 'freevalue.installation_id', id, 'system');
  return id;
}

export function registerFreeValue(app: FastifyInstance, ctx: { db: Db; version: string; actorOf: (p?: Principal) => string }): void {
  const { db } = ctx;
  const status = (): FreeValueStatus => {
    const inst = installationId(db);
    const raw = get(db, 'freevalue.license_token');
    const homolog = get(db, 'freevalue.homologation') === 'true';
    let license: FreeValueStatus['license'] = homolog ? { state: 'homologation', reason: 'Modo de homologação local: não é uma licença e não registra contribuição.' } : { state: 'not_activated', reason: 'Uso integral: o XImport não exige licença. Nenhum certificado de apoiador registrado.' };
    if (raw) {
      const r = verifyLicense(JSON.parse(raw) as string, PUBLIC_KEYS, { installationId: inst, product: PRODUCT_ID });
      license = r.valid ? { state: 'active', payload: r.payload } : { state: 'invalid', reason: r.reason };
    }
    return { product: PRODUCT_ID, version: ctx.version, installationId: inst, license, publicKeys: Object.keys(PUBLIC_KEYS).length,
      licenseServer: { available: false, plannedUrl: LICENSE_SERVER_PLANNED_URL, reason: 'A central financeira independente da FreeValue ainda não existe. Nenhum dado é enviado; o XImport funciona integralmente sem ela.' } };
  };

  app.get('/api/freevalue/status', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'viewer')) return reply.code(403).send({ code: 'FORBIDDEN' });
    return status();
  });

  app.post('/api/freevalue/license', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'admin')) return reply.code(403).send({ code: 'FORBIDDEN', message: 'Somente administradores.' });
    const b = z.object({ token: z.string().min(10).max(4096) }).strict().safeParse(req.body ?? {});
    if (!b.success) return reply.code(400).send({ code: 'BAD_REQUEST', message: 'Cole o token de licença.' });
    if (!Object.keys(PUBLIC_KEYS).length) return reply.code(409).send({ code: 'NO_PUBLIC_KEY', message: 'Esta versão ainda não contém a chave pública da central: verificação de certificados de apoiador indisponível (o uso do XImport não depende disso).' });
    const r = verifyLicense(b.data.token, PUBLIC_KEYS, { installationId: installationId(db), product: PRODUCT_ID });
    if (!r.valid) { appendAudit(db, { actor: ctx.actorOf(req.principal), action: 'freevalue.license.rejected', outcome: 'rejected', detail: { reason: r.reason } }); return reply.code(400).send({ code: 'INVALID_LICENSE', message: r.reason }); }
    put(db, 'freevalue.license_token', b.data.token, ctx.actorOf(req.principal));
    appendAudit(db, { actor: ctx.actorOf(req.principal), action: 'freevalue.license.activated', outcome: 'ok', detail: { licenseId: r.payload.licenseId } });
    return status();
  });

  app.post('/api/freevalue/homologation', async (req, reply) => {
    if (!requireRole(req.principal ?? null, 'admin')) return reply.code(403).send({ code: 'FORBIDDEN', message: 'Somente administradores.' });
    const b = z.object({ enabled: z.boolean() }).strict().safeParse(req.body ?? {});
    if (!b.success) return reply.code(400).send({ code: 'BAD_REQUEST' });
    if (b.data.enabled) put(db, 'freevalue.homologation', true, ctx.actorOf(req.principal)); else del(db, 'freevalue.homologation');
    appendAudit(db, { actor: ctx.actorOf(req.principal), action: 'freevalue.homologation', outcome: 'ok', detail: b.data });
    return status();
  });

  app.get('/api/freevalue/wall', async (req, reply): Promise<WallResponse | void> => {
    if (!requireRole(req.principal ?? null, 'viewer')) return reply.code(403).send({ code: 'FORBIDDEN' });
    const q = req.query as { view?: string; demo?: string; month?: string; product?: string };
    const view = (['top', 'recent', 'monthly', 'accumulated', 'product'].includes(q.view ?? '') ? q.view : 'top') as WallView;
    if (q.demo === '1') return { source: 'demo', syncedAt: null, entries: buildWall(demoContributions(), view, { month: q.month, product: q.product }) };
    // Sem central publicada não existe contribuição real: o mural fica vazio (nunca inventado).
    return { source: 'none', syncedAt: null, entries: [] };
  });
}
