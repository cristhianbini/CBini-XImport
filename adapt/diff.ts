/** Diff de linhas (LCS) para exibir ao operador o que a adaptação alterou. Limitado: arquivos grandes viram resumo. */
export interface DiffLine { op: ' ' | '+' | '-'; text: string }

export function lineDiff(a: string, b: string, context = 3, maxLines = 4000): { lines: DiffLine[]; truncated: boolean } {
  const A = a.split('\n'), B = b.split('\n');
  if (A.length > maxLines || B.length > maxLines) return { lines: [{ op: ' ', text: `(arquivo grande: ${A.length} → ${B.length} linhas; diff omitido)` }], truncated: true };
  const n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const all: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { all.push({ op: ' ', text: A[i] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) all.push({ op: '-', text: A[i++] });
    else all.push({ op: '+', text: B[j++] });
  }
  while (i < n) all.push({ op: '-', text: A[i++] });
  while (j < m) all.push({ op: '+', text: B[j++] });
  // Mantém só as linhas alteradas e o contexto ao redor.
  const keep = new Uint8Array(all.length);
  all.forEach((l, k) => { if (l.op !== ' ') for (let x = Math.max(0, k - context); x <= Math.min(all.length - 1, k + context); x++) keep[x] = 1; });
  const lines: DiffLine[] = [];
  let gap = false;
  all.forEach((l, k) => { if (keep[k]) { lines.push(l); gap = false; } else if (!gap) { lines.push({ op: ' ', text: '…' }); gap = true; } });
  return { lines, truncated: false };
}
