# FreeValue — filosofia de contribuição voluntária

> Idealização: **Cristhian Bini**. Decisão de 2026-12: o CBini XImport é distribuído sob a **Apache License 2.0**. A FreeValue **não é uma licença**: é a filosofia de reconhecimento voluntário que acompanha o projeto.

*O acesso é igual. A contribuição é livre. O reconhecimento é coletivo.* — *A tecnologia é nossa contribuição. O valor é sua escolha.* (`MANIFESTO.md`)

## Princípios
- Todas as pessoas recebem as mesmas funcionalidades; nenhum recurso depende de pagamento, licença, certificado ou conexão com a CBini.
- Reconhecer o valor do software é uma escolha voluntária: divulgar, relatar problemas, contribuir com código ou apoiar financeiramente quando houver um canal para isso.
- Privacidade: nenhum dado de uso é enviado à CBini (verificado no código: o produto não contata serviços da CBini).

## O que foi suspenso (e permanece apenas como código dormente)
| Componente | Situação |
|---|---|
| Licença própria (CFVL/FVL) | **suspensa**; substituída pela Apache License 2.0 |
| Central financeira, pagamentos (Pix/cartão), conciliação | **suspensos**; nada implementado em produção, nenhuma chave ou integração |
| Certificados/licenças assinadas (Ed25519), ativação, modo de homologação | **suspensos**; `freevalue/license.ts` e as rotas `/api/freevalue/*` existem, mas o portal não os expõe e nada no produto depende deles |
| Mural de apoiadores | **suspenso**; lógica em `freevalue/` sem dados (só demonstração sintética rotulada) |
O portal FreeValue no painel mostra: sobre, manifesto, licença (Apache 2.0), identificador da instalação e a filosofia de contribuição — sem ativação, certificados ou cobrança.

## Se a iniciativa for retomada
Qualquer canal de contribuição deverá: ser externo e opcional; nunca alterar funcionalidades; respeitar consentimento e LGPD/GDPR no mural; passar por parecer contábil antes de receber valores; e preservar o funcionamento integral do XImport sem os servidores da CBini. O histórico de propostas (licença própria, central, meios de pagamento) está preservado no repositório privado da CBini.
