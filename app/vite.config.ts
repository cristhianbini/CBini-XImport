import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { readBuildInfo } from '../api/buildinfo.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Grava build-info.json no bundle: o servidor compara com o próprio commit e o painel avisa se estiver desatualizado. */
const buildInfo = () => ({
  name: 'ximport-build-info',
  generateBundle(this: { emitFile: (f: { type: 'asset'; fileName: string; source: string }) => void }) {
    const version = (JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;
    this.emitFile({ type: 'asset', fileName: 'build-info.json', source: JSON.stringify({ version, ...readBuildInfo(ROOT), builtAt: new Date().toISOString() }) });
  },
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Build do painel operacional como SPA estático servido pelo Fastify.
 * Os artefatos finais ficam em app/dist (próximo ao config).
 */
export default defineConfig({
  root: __dirname,
  plugins: [react(), tailwindcss(), buildInfo()],
  base: './',
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    minify: 'esbuild',
  },
  server: {
    host: '127.0.0.1',
    port: 4180,
    strictPort: true,
  },
  // Tailwind v4: nada para configurar aqui; o plugin cuida.
});
