/**
 * Chaves PÚBLICAS de verificação de licenças CFVL, por kid. Somente chaves públicas são distribuídas.
 * SUSPENSO (0.6.1): o XImport é Apache-2.0; nada no produto depende deste código (docs/freevalue.md).
 * Vazio de propósito: a central (licencas.cbini.com.br) ainda não existe e nenhuma chave de produção foi gerada.
 * Quando a CBini gerar o par Ed25519 na central, a chave pública entra aqui por commit revisado (rotação por novo kid).
 */
export const PUBLIC_KEYS: Record<string, string> = {};
export const PRODUCT_ID = 'cbini-ximport';
/** Endereço SUGERIDO (não publicado). Nenhuma chamada é feita a ele nesta versão. */
export const LICENSE_SERVER_PLANNED_URL = 'https://licencas.cbini.com.br';
