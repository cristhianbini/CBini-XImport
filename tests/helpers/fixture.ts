import { readdir, readFile, lstat } from 'node:fs/promises';
import path from 'node:path';
import { buildZip } from './zipbuilder.ts';
import type { TestEntry } from './zipbuilder.ts';

export const FIXTURE = path.resolve(import.meta.dirname, '../fixtures/lovable-app');

/** Valores sintéticos plantados para provar que nada vaza (nenhum é real). */
export const CANARIES = [
  'CANARY_PUBLISHABLE_VALUE_0001',
  'CANARY_SERVICE_ROLE_VALUE_0002',
  'CANARY-PROJECT-REF',
  'CANARY_DB_PASSWORD_0003',
  'CANARY_GH_TOKEN_0004',
];

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** JWT sintético com papel service_role (assinatura falsa). Gerado em tempo de teste, nunca versionado. */
export const FAKE_SERVICE_JWT = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role: 'service_role', iss: 'synthetic', canary: CANARIES[1] })}.${Buffer.from('CANARY_SIGNATURE_0005').toString('base64url')}`;
export const FAKE_ANON_JWT = `${b64({ alg: 'HS256' })}.${b64({ role: 'anon', iss: 'synthetic' })}.${Buffer.from('CANARY_SIGNATURE_0006').toString('base64url')}`;
export const FAKE_GH_TOKEN = `ghp_${'a1B2c3D4e5F6g7H8i9J0'.repeat(2)}`;

export const LEAKY_SOURCE = `// arquivo de teste com credenciais sintéticas
export const admin = createClient('https://x.supabase.co', '${FAKE_SERVICE_JWT}');
export const anon = '${FAKE_ANON_JWT}';
export const db = 'postgresql://app:CANARY_DB_PASSWORD_0003@db.example.com:5432/postgres';
const token = '${FAKE_GH_TOKEN}';
const password = "CANARY_DB_PASSWORD_0003";
`;

export async function fixtureEntries(base = FIXTURE, rel = ''): Promise<TestEntry[]> {
  const out: TestEntry[] = [];
  for (const name of (await readdir(path.join(base, rel))).sort()) {
    const r = rel ? `${rel}/${name}` : name;
    const abs = path.join(base, r);
    if ((await lstat(abs)).isDirectory()) out.push(...(await fixtureEntries(base, r)));
    else out.push({ name: r, data: await readFile(abs) });
  }
  return out;
}

export async function fixtureZip(extra: TestEntry[] = [], wrapper: string | null = 'lovable-app-main'): Promise<Buffer> {
  const entries = [...(await fixtureEntries()), ...extra];
  return buildZip(wrapper ? entries.map((e) => ({ ...e, name: `${wrapper}/${e.name}` })) : entries);
}
