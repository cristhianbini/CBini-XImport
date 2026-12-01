import { buildApp, VERSION } from '../api/server.ts';
import { loadConfig } from '../api/config.ts';

/**
 * Inicialização do servidor em produção.
 * Ouve apenas em loopback. Não usa túnel, não publica DNS, não toca firewall.
 * Para tornar acessível remotamente, o operador deve usar `ssh -L 8787:127.0.0.1:8787`
 * ou aguardar a Missão 4+ para ativarmos Cloudflare Access.
 */
async function run(): Promise<void> {
  const config = loadConfig();
  const net = process.env.XIMPORT_NET_OFFLINE === '1'
    ? {
        resolve: async () => [{ address: '127.0.0.1', family: 4 }],
        request: (): never => { throw new Error('Rede desativada (XIMPORT_NET_OFFLINE=1)'); },
      }
    : undefined;

  const { app, close } = await buildApp(config, { net, netOffline: !!net, auth: { enabled: config.cfAccess.enabled, audience: config.cfAccess.audience } });
  await app.listen({ host: config.host, port: config.port });
  process.stdout.write(`CBini XImport ${VERSION} ouvindo em http://${config.host}:${config.port}\n`);
  process.stdout.write(`Dados em ${config.dataDir}\n`);
  process.stdout.write(`Banco em ${config.dbFile}\n`);
  process.stdout.write(`Para parar: Ctrl+C\n`);

  let shuttingDown = false;
  const shutdown = async (sig: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    process.stdout.write(`\nEncerrando (${sig})…\n`);
    await close();
    process.exit(0);
  };
  process.on('SIGINT', () => { void shutdown('SIGINT'); });
  process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
}

void run();
