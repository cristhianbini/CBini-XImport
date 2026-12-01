import { statfs } from 'node:fs/promises';

export interface StorageStatus {
  logicalLimitBytes: number;
  usedBytes: number;
  logicalRemainingBytes: number;
  physicalTotalBytes: number;
  physicalFreeBytes: number;
  reserveBytes: number;
  effectiveRemainingBytes: number;
  limitedBy: 'logical' | 'physical';
}

/**
 * Limite LÓGICO: valor configurado/aprovado, aplicado pela aplicação (não é garantia do SO).
 * Limite FÍSICO: espaço realmente livre no volume (statfs), menos uma reserva.
 * O espaço efetivo é o menor dos dois. Redimensionar o volume é ação humana e externa.
 */
export async function computeStorage(dataDir: string, logicalLimitBytes: number, usedBytes: number, reserveBytes = 512 * 1024 * 1024): Promise<StorageStatus> {
  const s = await statfs(dataDir);
  const physicalTotalBytes = Number(s.blocks) * Number(s.bsize);
  const physicalFreeBytes = Number(s.bavail) * Number(s.bsize);
  const logicalRemainingBytes = Math.max(0, logicalLimitBytes - usedBytes);
  const physicalUsable = Math.max(0, physicalFreeBytes - reserveBytes);
  return {
    logicalLimitBytes, usedBytes, logicalRemainingBytes, physicalTotalBytes, physicalFreeBytes, reserveBytes,
    effectiveRemainingBytes: Math.min(logicalRemainingBytes, physicalUsable),
    limitedBy: logicalRemainingBytes <= physicalUsable ? 'logical' : 'physical',
  };
}
