/**
 * Textos do Portal FreeValue em pt-BR, en e es. Estrutura preparada para internacionalizar o restante do painel.
 * Licença do produto: Apache License 2.0. FreeValue é apenas filosofia de contribuição voluntária (sem licença própria, ativação, certificados ou cobranças).
 */
export type Lang = 'pt' | 'en' | 'es';
export const LANGS: { id: Lang; label: string }[] = [{ id: 'pt', label: 'Português' }, { id: 'en', label: 'English' }, { id: 'es', label: 'Español' }];

const pt = {
  title: 'CBini FreeValue', subtitle: 'O acesso é igual. A contribuição é livre. O reconhecimento é coletivo.',
  slogan: 'A tecnologia é nossa contribuição. O valor é sua escolha.',
  tabs: { about: 'Sobre', manifesto: 'Manifesto', terms: 'Licença', mine: 'Minha instalação', wall: 'Apoiadores', contribute: 'Contribuir', docs: 'Documentação' },
  about: {
    product: 'CBini XImport — Intelligent Application Migration, Deployment & Evolutionary Engineering', productSlogan: 'Seu código. Seu servidor. Sua autonomia.',
    version: 'Versão instalada', creator: 'Idealizador', company: 'Empresa', site: 'Site', email: 'E-mail',
    text: 'O CBini XImport é software de código aberto sob a Apache License 2.0, idealizado por Cristhian Bini. A FreeValue é a nossa filosofia: todas as pessoas recebem as mesmas funcionalidades, e reconhecer o valor do software é uma escolha voluntária.',
  },
  manifesto: {
    draft: 'Filosofia FreeValue',
    paras: [
      'Software bom não deveria ter preço de entrada que separa quem pode de quem não pode. Na FreeValue, o acesso é igual para todos.',
      'Quem usa escolhe quanto contribuir — de um centavo a quanto fizer sentido — e pode contribuir de novo depois de experimentar. Não há mensalidade obrigatória e não há funções reservadas a quem paga mais.',
      'O reconhecimento é coletivo: o mural celebra cada apoio, sem constranger valores baixos, e só mostra nome, valor ou data com autorização de quem contribuiu — autorização que pode ser retirada a qualquer momento.',
      'Transparência vem antes de promessa: o que é demonstração é chamado de demonstração, o que ainda não existe é chamado de indisponível.',
    ],
  },
  terms: {
    draftBadge: 'Apache License 2.0 — código aberto',
    notOss: 'O CBini XImport é distribuído sob a Apache License 2.0, licença de código aberto aprovada pela OSI. O texto oficial está no arquivo LICENSE; as atribuições, no arquivo NOTICE.',
    principles: ['Uso, cópia, modificação e distribuição livres, inclusive para fins comerciais, conforme a Apache License 2.0.', 'Licença perpétua, mundial e gratuita, com concessão de patentes dos contribuidores.', 'Nenhum bloqueio de instalação ou funcionamento; nenhuma dependência dos servidores da CBini.', 'Contribuições de código aceitas sob a própria Apache License 2.0, com assinatura DCO.', 'As marcas CBini, XImport e FreeValue não são licenciadas (seção 6).'],
    pending: 'FreeValue é uma filosofia de reconhecimento voluntário — não é uma licença, não há ativação, certificados nem cobranças nesta versão.',
  },
  mine: {
    freeUse: 'Seu uso é livre sob a Apache License 2.0: todas as funcionalidades estão disponíveis, sem licença, ativação ou contribuição.', installation: 'Identificador desta instalação', copy: 'Copiar', copied: 'Copiado',
    privacy: 'Este identificador é aleatório e não contém dados da máquina ou do operador.',
  },
  wall: {
    cols: { value: 'Valor', supporter: 'Apoiador', date: 'Data' },
    views: { top: 'Maiores apoiadores', recent: 'Recentes', monthly: 'Ranking do mês', accumulated: 'Acumulado', product: 'Por produto' },
    empty: 'Ainda não há contribuições registradas.', emptyHint: 'O mural de apoiadores está suspenso nesta versão. Nenhum apoiador é inventado.',
    demo: 'Ver demonstração', demoBanner: 'DEMONSTRAÇÃO — dados sintéticos, não são apoiadores reais.', hidden: 'reservado', anonymous: 'Apoiador anônimo', times: 'contribuições', lastSync: 'Última sincronização', never: 'nunca',
    thanks: 'Cada apoio importa. Valores não definem pessoas — o mural celebra a participação.',
  },
  contribute: {
    title: 'Contribuir', text: 'Na filosofia FreeValue, quem usa pode reconhecer o valor do trabalho de desenvolvimento quando e como quiser. A contribuição nunca muda funcionalidades e nunca é condição de uso.', again: 'Divulgar, relatar problemas e contribuir com código também são formas de apoio.', unavailable: 'Não há meios de contribuição nesta versão. Para apoiar o projeto, fale com a CBini em www.cbini.com.br.',
  },
  docs: { roadmapItems: ['0.6 — adaptação, executor do sandbox, build/implantação verificados (Development Preview, homologação pendente)', '0.7 — correções da homologação, primeira execução de IA autorizada, proxy npm, TOTP', '0.8 — agentes em cópias de trabalho, diff + preview (XImport Studio)', '0.9 — migração Supabase → PostgreSQL próprio, publicação', '1.0 — versão estável homologada'], repo: 'Repositório GitHub', repoState: 'Repositório de código aberto: github.com/cristhianbini/ximport (Development Preview).', docsLocal: 'Documentação incluída no pacote', roadmap: 'Roadmap' },
};

type Dict = typeof pt;
const en: Dict = {
  title: 'CBini FreeValue', subtitle: 'Access is equal. Contribution is free. Recognition is collective.',
  slogan: 'Technology is our contribution. The value is your choice.',
  tabs: { about: 'About', manifesto: 'Manifesto', terms: 'License', mine: 'My installation', wall: 'Supporters', contribute: 'Contribute', docs: 'Documentation' },
  about: { product: 'CBini XImport — Intelligent Application Migration, Deployment & Evolutionary Engineering', productSlogan: 'Your code. Your server. Your autonomy.', version: 'Installed version', creator: 'Creator', company: 'Company', site: 'Website', email: 'E-mail',
    text: 'CBini XImport is open-source software under the Apache License 2.0, conceived by Cristhian Bini. FreeValue is our philosophy: everyone receives the same features, and recognizing the value of the software is a voluntary choice.' },
  manifesto: { draft: 'FreeValue philosophy', paras: ['Good software should not have an entry price that separates those who can from those who cannot. With FreeValue, access is equal for everyone.', 'Users choose how much to contribute — from one cent to whatever makes sense — and may contribute again after trying it. There is no mandatory subscription and no features reserved for those who pay more.', 'Recognition is collective: the wall celebrates every contribution without shaming small amounts, and only shows name, amount or date with explicit, revocable consent.', 'Transparency before promises: demos are called demos, and what does not exist yet is called unavailable.'] },
  terms: { draftBadge: 'Apache License 2.0 — open source', notOss: 'CBini XImport is distributed under the Apache License 2.0, an OSI-approved open-source license. The official text is in the LICENSE file; attributions are in the NOTICE file.',
    principles: ['Free use, copying, modification and distribution, including commercial use, under the Apache License 2.0.', 'Perpetual, worldwide, royalty-free license, with a patent grant from contributors.', 'No installation or operation lock; no dependency on CBini servers.', 'Code contributions accepted under the Apache License 2.0 itself, with DCO sign-off.', 'The CBini, XImport and FreeValue marks are not licensed (Section 6).'],
    pending: 'FreeValue is a philosophy of voluntary recognition — not a license. There is no activation, certificate or charge in this version.' },
  mine: { freeUse: 'Your use is free under the Apache License 2.0: every feature is available, with no license, activation or contribution required.', installation: 'Installation identifier', copy: 'Copy', copied: 'Copied',
    privacy: 'This identifier is random and contains no machine or operator data.' },
  wall: { cols: { value: 'Amount', supporter: 'Supporter', date: 'Date' }, views: { top: 'Top supporters', recent: 'Recent', monthly: 'This month', accumulated: 'All time', product: 'By product' },
    empty: 'No contributions recorded yet.', emptyHint: 'The supporters wall is suspended in this version. No supporter is ever invented.',
    demo: 'Show demo', demoBanner: 'DEMO — synthetic data, not real supporters.', hidden: 'private', anonymous: 'Anonymous supporter', times: 'contributions', lastSync: 'Last sync', never: 'never',
    thanks: 'Every contribution matters. Amounts do not define people — the wall celebrates participation.' },
  contribute: { title: 'Contribute', text: 'In the FreeValue philosophy, users may recognize the value of the development work whenever and however they wish. A contribution never changes features and is never a condition of use.', again: 'Sharing the project, reporting issues and contributing code are also ways to support it.', unavailable: 'There are no contribution channels in this version. To support the project, contact CBini at www.cbini.com.br.' },
  docs: { roadmapItems: ['0.6 — adaptation, sandbox runner, verified build/deployment (Development Preview, homologation pending)', '0.7 — homologation fixes, first authorized AI run, npm proxy, TOTP', '0.8 — agents in work copies, diff + preview (XImport Studio)', '0.9 — Supabase → own PostgreSQL migration, publication', '1.0 — stable homologated release'], repo: 'GitHub repository', repoState: 'Open-source repository: github.com/cristhianbini/ximport (Development Preview).', docsLocal: 'Documentation included in the package', roadmap: 'Roadmap' },
};
const es: Dict = {
  title: 'CBini FreeValue', subtitle: 'El acceso es igual. La contribución es libre. El reconocimiento es colectivo.',
  slogan: 'La tecnología es nuestra contribución. El valor es tu elección.',
  tabs: { about: 'Acerca de', manifesto: 'Manifiesto', terms: 'Licencia', mine: 'Mi instalación', wall: 'Colaboradores', contribute: 'Contribuir', docs: 'Documentación' },
  about: { product: 'CBini XImport — Intelligent Application Migration, Deployment & Evolutionary Engineering', productSlogan: 'Tu código. Tu servidor. Tu autonomía.', version: 'Versión instalada', creator: 'Idealizador', company: 'Empresa', site: 'Sitio', email: 'Correo',
    text: 'CBini XImport es software de código abierto bajo la Apache License 2.0, ideado por Cristhian Bini. FreeValue es nuestra filosofía: todas las personas reciben las mismas funcionalidades, y reconocer el valor del software es una elección voluntaria.' },
  manifesto: { draft: 'Filosofía FreeValue', paras: ['El buen software no debería tener un precio de entrada que separe a quien puede de quien no puede. Con FreeValue, el acceso es igual para todos.', 'Cada persona elige cuánto contribuir — desde un centavo hasta lo que tenga sentido — y puede volver a contribuir después de probarlo. No hay mensualidad obligatoria ni funciones reservadas a quien paga más.', 'El reconocimiento es colectivo: el mural celebra cada aporte sin avergonzar los valores bajos, y solo muestra nombre, valor o fecha con autorización explícita y revocable.', 'Transparencia antes que promesas: lo que es demostración se llama demostración, y lo que aún no existe se llama no disponible.'] },
  terms: { draftBadge: 'Apache License 2.0 — código abierto', notOss: 'CBini XImport se distribuye bajo la Apache License 2.0, una licencia de código abierto aprobada por la OSI. El texto oficial está en el archivo LICENSE; las atribuciones, en el archivo NOTICE.',
    principles: ['Uso, copia, modificación y distribución libres, incluso con fines comerciales, según la Apache License 2.0.', 'Licencia perpetua, mundial y gratuita, con concesión de patentes de los contribuidores.', 'Ningún bloqueo de instalación o funcionamiento; ninguna dependencia de los servidores de CBini.', 'Contribuciones de código aceptadas bajo la propia Apache License 2.0, con firma DCO.', 'Las marcas CBini, XImport y FreeValue no se licencian (sección 6).'],
    pending: 'FreeValue es una filosofía de reconocimiento voluntario — no es una licencia. No hay activación, certificados ni cobros en esta versión.' },
  mine: { freeUse: 'Tu uso es libre bajo la Apache License 2.0: todas las funcionalidades están disponibles, sin licencia, activación ni contribución.', installation: 'Identificador de esta instalación', copy: 'Copiar', copied: 'Copiado',
    privacy: 'Este identificador es aleatorio y no contiene datos de la máquina ni del operador.' },
  wall: { cols: { value: 'Valor', supporter: 'Colaborador', date: 'Fecha' }, views: { top: 'Mayores aportes', recent: 'Recientes', monthly: 'Ranking del mes', accumulated: 'Acumulado', product: 'Por producto' },
    empty: 'Aún no hay contribuciones registradas.', emptyHint: 'El muro de colaboradores está suspendido en esta versión. Nunca se inventan colaboradores.',
    demo: 'Ver demostración', demoBanner: 'DEMOSTRACIÓN — datos sintéticos, no son colaboradores reales.', hidden: 'reservado', anonymous: 'Colaborador anónimo', times: 'contribuciones', lastSync: 'Última sincronización', never: 'nunca',
    thanks: 'Cada aporte importa. Los valores no definen a las personas — el mural celebra la participación.' },
  contribute: { title: 'Contribuir', text: 'En la filosofía FreeValue, quien usa puede reconocer el valor del trabajo de desarrollo cuando y como quiera. La contribución nunca cambia funcionalidades y nunca es condición de uso.', again: 'Difundir el proyecto, informar problemas y contribuir con código también son formas de apoyo.', unavailable: 'No hay medios de contribución en esta versión. Para apoyar el proyecto, contacta a CBini en www.cbini.com.br.' },
  docs: { roadmapItems: ['0.6 — adaptación, ejecutor del sandbox, build/despliegue verificados (Development Preview, homologación pendiente)', '0.7 — correcciones de la homologación, primera ejecución de IA autorizada, proxy npm, TOTP', '0.8 — agentes en copias de trabajo, diff + preview (XImport Studio)', '0.9 — migración Supabase → PostgreSQL propio, publicación', '1.0 — versión estable homologada'], repo: 'Repositorio GitHub', repoState: 'Repositorio de código abierto: github.com/cristhianbini/ximport (Development Preview).', docsLocal: 'Documentación incluida en el paquete', roadmap: 'Hoja de ruta' },
};
export const FV: Record<Lang, Dict> = { pt, en, es };
