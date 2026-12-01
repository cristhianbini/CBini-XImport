/* ============================================================================
 * Cliente HTTP fino. Nunca lança: sempre resolve `{ok:false, code, message}` para a UI tratar de forma previsível.
 * Tipos de resposta vêm de api/contract.ts (compartilhado com o backend).
 * ============================================================================ */

export interface ApiOk<T> { ok: true; data: T; status: number }
export interface ApiErr { ok: false; code: string; message: string; status: number; body?: Record<string, unknown> }
export type ApiResult<T> = ApiOk<T> | ApiErr;

/** Mensagens claras para os códigos do backend (o texto técnico continua disponível em `code`). */
const MESSAGES: Record<string, string> = {
  NETWORK: 'Não foi possível falar com o servidor. Verifique se o XImport está em execução e se o túnel de acesso está ativo.',
  RATE_LIMITED: 'Muitas requisições em pouco tempo. Aguarde alguns segundos e tente novamente.',
  FORBIDDEN: 'Seu usuário não tem permissão para esta operação.',
  URL_NOT_ALLOWED: 'Endereço não aceito. Use https://github.com/dono/repositorio (repositório público).',
  URL_INVALID: 'Endereço inválido. Use https://github.com/dono/repositorio.',
  PATH_TRAVERSAL: 'O ZIP contém caminhos que tentam sair da pasta do projeto (ZIP Slip). Importação bloqueada por segurança.',
  ARCHIVE_UNSUPPORTED: 'Formato de arquivo não suportado ou ZIP corrompido.',
  LIMIT_ARCHIVE_SIZE: 'O arquivo excede o tamanho máximo permitido.',
  LIMIT_TOTAL_SIZE: 'O conteúdo descompactado excede o limite total.',
  LIMIT_FILE_SIZE: 'Há um arquivo maior que o limite por arquivo.',
  LIMIT_ENTRIES: 'O ZIP tem arquivos demais.',
  LIMIT_RATIO: 'Taxa de compressão suspeita (possível "zip bomb").',
  LIMIT_TIME: 'A importação excedeu o tempo máximo.',
  ENTRY_SYMLINK: 'O ZIP contém links simbólicos, que não são aceitos.',
  ENTRY_SPECIAL: 'O ZIP contém arquivos especiais, que não são aceitos.',
  QUOTA_EXCEEDED: 'Armazenamento disponível esgotado.',
  UNAUTHENTICATED: 'Sua sessão terminou. Entre novamente.', INVALID_CREDENTIALS: 'E-mail ou senha incorretos.', ACCOUNT_LOCKED: 'Muitas tentativas. Conta bloqueada por 15 minutos.',
  WEAK_PASSWORD: 'Senha fraca.', INVALID_TOKEN: 'Token de configuração inválido ou expirado.', CSRF: 'Requisição recusada por segurança. Recarregue a página.',
  CONFIRMATION_REQUIRED: 'Confirmação incorreta.', NOT_ARCHIVED: 'Mova o projeto para a lixeira antes.', PROJECT_ARCHIVED: 'O projeto está na lixeira.',
  INTERRUPTED: 'A importação foi interrompida porque o servidor reiniciou. Importe novamente.',
  INTERNAL: 'Falha interna. Consulte o log do servidor.',
  NOT_FOUND: 'Item não encontrado.',
  NO_DIAGNOSTIC: 'Este projeto ainda não tem diagnóstico.',
  IMPORT_IN_PROGRESS: 'Esta mesma origem já está sendo importada.',
  PATH_INVALID: 'O ZIP contém nomes de arquivo inválidos.', PATH_ABSOLUTE: 'O ZIP contém caminhos absolutos, que não são aceitos.',
  PATH_TOO_DEEP: 'O ZIP tem pastas aninhadas demais.', PATH_TOO_LONG: 'O ZIP contém caminhos longos demais.',
  ENTRY_HARDLINK: 'O ZIP contém hardlinks, que não são aceitos.', ENTRY_DUPLICATE: 'O ZIP contém arquivos repetidos.', ENTRY_CONFLICT: 'O ZIP contém um arquivo e uma pasta com o mesmo nome.',
  ARCHIVE_CORRUPT: 'O ZIP está corrompido.', ARCHIVE_ENCRYPTED: 'ZIPs protegidos por senha não são aceitos.', ARCHIVE_OVERLAP: 'Estrutura de ZIP ambígua (entradas sobrepostas) — bloqueado por segurança.',
  NET_BLOCKED_ADDRESS: 'Destino de rede bloqueado (endereço privado ou rede de saída desativada neste servidor).',
  NET_DNS: 'Não foi possível resolver o endereço do GitHub.', NET_REDIRECT: 'O GitHub redirecionou para um destino não permitido.',
  NET_HTTP: 'O GitHub recusou o download. Verifique se o repositório é público e se a branch existe.', NET_TIMEOUT: 'O download do GitHub excedeu o tempo limite.',
  SNAPSHOT_TAMPERED: 'O snapshot armazenado não confere com o manifesto (possível alteração). Operação interrompida.',
  DUPLICATE: 'Este conteúdo já foi importado.', PROJECT_NOT_FOUND: 'Projeto de destino não encontrado.', SNAPSHOT_NOT_FOUND: 'Versão não encontrada neste projeto.',
};
export const messageFor = (code: string, fallback?: string): string => MESSAGES[code] ?? fallback ?? `Falha (${code}).`;

async function call<T>(method: string, path: string, body?: BodyInit | null): Promise<ApiResult<T>> {
  try {
    const res = await fetch(path, {
      method, body, credentials: 'same-origin', cache: 'no-store',
      headers: { Accept: 'application/json', ...(method !== 'GET' ? { 'X-XImport-Request': '1' } : {}), ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) },
    });
    const text = await res.text();
    let json: unknown = null;
    if (text) { try { json = JSON.parse(text); } catch { json = { raw: text }; } }
    if (!res.ok) {
      const err = (json ?? {}) as { code?: string; message?: string };
      const code = err.code ?? `HTTP_${res.status}`;
      // Sessão expirada/ausente ou troca de senha exigida: o AuthGate reavalia o estado e mostra o login.
      if (res.status === 401 || code === 'PASSWORD_CHANGE_REQUIRED') window.dispatchEvent(new Event('ximport:auth'));
      return { ok: false, code, message: messageFor(code, err.message ?? res.statusText), status: res.status, body: json as Record<string, unknown> };
    }
    return { ok: true, data: json as T, status: res.status };
  } catch {
    return { ok: false, code: 'NETWORK', message: messageFor('NETWORK'), status: 0 };
  }
}

export const api = {
  get: <T>(p: string): Promise<ApiResult<T>> => call<T>('GET', p),
  post: <T>(p: string, body?: unknown): Promise<ApiResult<T>> => call<T>('POST', p, body === undefined ? undefined : JSON.stringify(body)),
  put: <T>(p: string, body: unknown): Promise<ApiResult<T>> => call<T>('PUT', p, JSON.stringify(body)),
  patch: <T>(p: string, body: unknown): Promise<ApiResult<T>> => call<T>('PATCH', p, JSON.stringify(body)),
  del: <T>(p: string, body?: unknown): Promise<ApiResult<T>> => call<T>('DELETE', p, body === undefined ? undefined : JSON.stringify(body)),
};

/**
 * Upload com progresso REAL (bytes enviados, informados pelo navegador). fetch() não expõe progresso de envio.
 * Os campos vão ANTES do arquivo (o servidor aceita ambos, mas assim o nome chega mesmo em servidores antigos).
 */
export function uploadWithProgress<T>(path: string, file: File, fields: Record<string, string>, onProgress: (sent: number, total: number) => void): { promise: Promise<ApiResult<T>>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<ApiResult<T>>((resolve) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    fd.append('file', file);
    xhr.open('POST', path);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('X-XImport-Request', '1'); // anti-CSRF (ver api/server.ts)
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded, e.total); };
    xhr.onerror = () => resolve({ ok: false, code: 'NETWORK', message: messageFor('NETWORK'), status: 0 });
    xhr.onabort = () => resolve({ ok: false, code: 'ABORTED', message: 'Envio cancelado.', status: 0 });
    xhr.onload = () => {
      let json: Record<string, unknown> | null = null;
      try { json = JSON.parse(xhr.responseText); } catch { json = null; }
      if (xhr.status >= 200 && xhr.status < 300) resolve({ ok: true, data: json as T, status: xhr.status });
      else {
        const code = String(json?.code ?? `HTTP_${xhr.status}`);
        resolve({ ok: false, code, message: messageFor(code, json?.message as string | undefined), status: xhr.status, body: json ?? undefined });
      }
    };
    xhr.send(fd);
  });
  return { promise, abort: () => xhr.abort() };
}

/** SHA-256 do arquivo no navegador (só em contexto seguro: localhost/HTTPS). null quando indisponível. */
export async function sha256OfFile(file: File): Promise<string | null> {
  if (!globalThis.crypto?.subtle || file.size > 256 * 1024 * 1024) return null;
  const buf = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
