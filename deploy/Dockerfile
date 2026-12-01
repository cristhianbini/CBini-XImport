# CBini XImport — imagem de produção (homologação: Ubuntu 24.04 + Docker Compose).
# Usuário sem privilégios; dependências pelo lockfile com --ignore-scripts; nenhum socket Docker montado.
FROM node:24-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
# Build do painel (type-check + vite) e remoção das dependências de desenvolvimento.
RUN npm run build:app && npm prune --omit=dev --ignore-scripts && rm -rf tests docs .github

FROM node:24-bookworm-slim
ENV NODE_ENV=production XIMPORT_HOST=0.0.0.0 XIMPORT_PORT=8787 XIMPORT_AUTH=password \
    XIMPORT_DATA_DIR=/data XIMPORT_DB_FILE=/data/ximport.db XIMPORT_SNAPSHOTS_DIR=/data/snapshots XIMPORT_UPLOADS_DIR=/data/uploads
WORKDIR /app
COPY --from=build --chown=root:root /src /app
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Node 24 executa o TypeScript do servidor diretamente (type stripping) — sem tsx/esbuild em produção.
CMD ["node", "--disable-warning=ExperimentalWarning", "scripts/start.ts"]
