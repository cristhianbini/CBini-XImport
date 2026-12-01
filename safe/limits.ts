export interface Limits {
  maxArchiveBytes: number;
  maxTotalBytes: number;
  maxEntries: number;
  maxFileBytes: number;
  maxRatio: number;
  ratioMinBytes: number;
  maxDepth: number;
  maxPathLength: number;
  maxSegmentLength: number;
  timeoutMs: number;
  maxSensitiveBytes: number;
}

// Valores iniciais aprovados (D12). Configuráveis via settings; nunca ignorados.
export const DEFAULT_LIMITS: Readonly<Limits> = Object.freeze({
  maxArchiveBytes: 100 * 1024 * 1024,
  maxTotalBytes: 500 * 1024 * 1024,
  maxEntries: 20_000,
  maxFileBytes: 25 * 1024 * 1024,
  maxRatio: 100,
  ratioMinBytes: 1024 * 1024,
  maxDepth: 20,
  maxPathLength: 255,
  maxSegmentLength: 255,
  timeoutMs: 120_000,
  maxSensitiveBytes: 256 * 1024,
});

export function resolveLimits(overrides: Partial<Limits> = {}): Limits {
  const out: Limits = { ...DEFAULT_LIMITS, ...overrides };
  for (const [k, v] of Object.entries(out)) {
    if (!Number.isFinite(v) || v <= 0) throw new RangeError(`Limite inválido: ${k}`);
  }
  return out;
}
