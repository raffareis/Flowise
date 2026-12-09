# Releases do fork Flowise

## Base e patches Xmacna

`xmacna/port-3.1.4` parte da tag upstream `flowise@3.1.4` e aplica só o delta Xmacna da imagem viva
(`git diff 07ef4bbec e9f9a82b5 -- packages`), um commit por patch, mais a infraestrutura de release.
O assunto de cada commit começa pelo tipo e traz o número do patch (`git log --grep 'P6 '`).

| Patch | Onde                                                       | O que faz                                                                                                                                                               |
| ----- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1    | `components/nodes/memory/ZepMemory`                        | Role do Zep vira `name`: role igual a `aiPrefix` é `AIMessage`, qualquer outro é `HumanMessage`. Sem isso o telefone do cliente vai como `role` e a OpenAI responde 400 |
| P2    | `components/src/Interface.ts`, `utils.ts`                  | `name` em `IMessage`, `addChatMessages` e nas conversões de mensagem                                                                                                    |
| P3    | `components/nodes/agents/ToolAgent`                        | Turno atual entra como `HumanMessage` com `name = humanPrefix`                                                                                                          |
| P4    | `server/src/utils/buildChatflow.ts`                        | Grava `chat_message.name` com o prefixo em vigor depois do gate de override                                                                                             |
| P5    | `server/src/database`                                      | Coluna `chat_message.name` e migration `AddNameToChatMessage1796853600000` (postgres, sqlite, mysql, mariadb), que só cria a coluna se faltar e não a remove no revert  |
| P6    | `server/src/utils/overrideSecurity.ts`                     | `FLOWISE_DISABLE_OVERRIDE_SECURITY` com modo de transição por chatflow (abaixo)                                                                                         |
| P7    | idem, `replaceInputsWithConfig`                            | Troca `{{chave}}` nos inputs string pelos vars do request: todas as ocorrências, valor literal, só vars aceitos pelo chatflow                                           |
| P8    | `buildFlow` e flow config do nó final                      | Devolve a `{{$vars.chave}}` os vars do request, que o 3.1.4 deixou de entregar em chatflow (23b997ee5); só `vars`, já filtrado                                          |
| P9    | `CustomTool`, `IfElseFunction`, `CustomDocumentLoader`     | `$flow` inclui os inputs do nó                                                                                                                                          |
| P11   | `ui/.../ViewMessagesDialog.jsx`                            | Leva `name` às mensagens do diálogo                                                                                                                                     |
| P12   | `.github`, `Dockerfile`, `.dockerignore`, `scripts/xmacna` | Pipeline de candidato e promoção sobre Node 24.15.0 e pnpm 10.26.0                                                                                                      |

Não portado, de propósito:

-   P10 (extraPrompt/customPrompt no `OpenAIAssistant`): em 09/12/2026 nenhum dos 288 chatflows de produção usava o nó.
-   `187619a6c` e o revert `8289ae0ae`; branding em `packages/ui/public/index.html` (o Vite não usa esse arquivo);
    `$flow` no `CustomFunction` (não estava na imagem viva).
-   O espalhamento de todo o overrideConfig em `$flow`, removido pelo upstream (CVE-2026-69258). Só `vars` volta, pelo P8.
-   As migrations antigas `AddNameToChatHistory1711637331047` (não registrada em postgres/sqlite; coluna errada em mysql).

Diferenças de comportamento em relação à imagem viva, todas intencionais: P7 troca todas as ocorrências, não
interpreta `$&` no valor, não expande placeholder vindo dentro de outro var e escreve vazio para `null`; P4 grava o
prefixo efetivo, não o pedido; mensagens vazias do Zep são descartadas pela classe base. Mantido igual: o `k` do nó
Zep é ignorado (`lastN` não é enviado), o ToolAgent descarta o template humano do Chat Prompt Template e imagens
enviadas, e `name` não é saneado (a OpenAI exige `^[a-zA-Z0-9_-]+$`).

## Override por request e modo de transição

Os bots mandam em todo request `overrideConfig.{sessionId, humanPrefix, aiPrefix, vars}`. O upstream só aplica o
que o chatflow libera em `apiConfig.overrideConfig` (nós por **label**, variáveis por nome).

| `FLOWISE_DISABLE_OVERRIDE_SECURITY` | Chatflow                                                | Resultado                                                                    |
| ----------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `true`                              | sem apiConfig, ou com `overrideConfig.status` desligado | Todo parâmetro e todo var do request é aceito (comportamento da imagem viva) |
| `true`                              | `overrideConfig.status` ligado                          | Vale a allowlist do chatflow (modo de transição)                             |
| outro valor ou ausente              | `overrideConfig.status` ligado                          | Vale a allowlist do chatflow (upstream)                                      |
| outro valor ou ausente              | sem apiConfig, ou status desligado                      | Nada é sobrescrito; só `sessionId` segue valendo                             |

A migração é chatflow a chatflow: gravar o apiConfig com a flag ainda `true` já põe aquele chatflow sob a
allowlist; a flag só vira `false` quando todos tiverem apiConfig. Um apiConfig incompleto corta na hora o que
faltar (prefixos do Zep e vars), mesmo com a flag `true`.

## Candidato

`.github/workflows/xmacna-prod-aws.yml` é exclusivamente manual e só opera a ref `main`.
`operation=candidate` exige Node CI e Docker Build verdes no mesmo SHA, publica uma tag única
`candidate-SHA-run-attempt` e registra o digest. Não atualiza `latest`, EB ou configurações.
Node (24.15.0) e pnpm (10.26.0) são fixados no CI e no Dockerfile, com instalação congelada. O lock é o do
upstream 3.1.4: `xlsx` vem do registro npm (0.18.5, com integridade), não mais do tarball SheetJS.
A imagem não leva `.git`, `.github` nem arquivos `.env`.

## Promoção e rollback

A aplicação EB é `flowise`, ambiente `flowise-prod`, ECR `flowise` na conta 387653681120/us-east-1.
Preparar uma application version **existente e revisada**, cujo bundle use
`387653681120.dkr.ecr.us-east-1.amazonaws.com/flowise@sha256:...` em Dockerrun v1.
Preservar e comparar o bundle/configuração vivo, inclusive ebextensions, volumes e hooks;
não substituí-lo por um template local. Os bundles podem conter segredos: armazenamento privado,
sem upload ao Git ou artefatos públicos.

`operation=plan` no workflow é read-only. A promoção exige versão/digest alvo, versão/digest
atuais exatos, hashes SHA256 revisados dos dois bundles e um ambiente canário distinto, da mesma aplicação, Ready/Green já na versão alvo.
O script baixa os dois bundles, valida hashes e digests no ECR e recusa qualquer mudança de
configuração/conteúdo/permissões além do digest da imagem; imediatamente antes da escrita relê os
bundles e o estado para detectar drift. `promote` escreve apenas `update-environment --version-label`,
aguarda Ready/Green e HTTP 200. Não altera env vars, não executa restart e não cria recursos.
Por isso a promoção acontece com `FLOWISE_DISABLE_OVERRIDE_SECURITY` como está; desligar a flag é mudança de
configuração separada.

O canário deve usar dados isolados e ter suas migrations/predictions/integradores verificados antes
da promoção. Ready/Green só é um gate técnico adicional; não é prova completa de comportamento.
O registro é persistido e relido no bucket privado EB, com SSE-S3 e chave única, antes da escrita
em produção; contém a versão/digest/bundle anterior. Falha dessa persistência bloqueia a promoção.
Ao concluir os checks, um segundo objeto imutável `.result.json` registra o resultado; o preflight
original permanece intacto mesmo quando a execução posterior falha. Falha não provoca
rollback automático: analisar migrations antes de retornar a uma versão anterior. Para rollback
explícito, usar `operation=rollback`, com alvo/anterior trocados e estado corrente conferido;
permite health degradado, mas exige ambiente Ready e os dois bundles imutáveis. Mantém todas as
outras validações, dispensa canário e produz novo registro. A concorrência serializa workflows
GitHub; operadores externos ainda precisam respeitar a mesma janela (a API EB não oferece CAS).

Localmente, o mesmo script é read-only por padrão; `--live` exige `--evidence` com caminho novo:

```bash
AWS_PROFILE=xmacna python3 scripts/xmacna/release.py \
  --version VERSAO_ALVO --digest sha256:DIGEST_ALVO \
  --expected-current VERSAO_ATUAL --current-digest sha256:DIGEST_ATUAL \
  --bundle-sha256 HASH_BUNDLE_ALVO --current-bundle-sha256 HASH_BUNDLE_ATUAL \
  --canary AMBIENTE_CANARIO
```

## Prova local de 09/12/2026

Imagem construída com `docker build` a partir do commit do P12, Postgres 16 limpo, flowData da Bella Genérica
de produção com o ChatOpenAI apontado para um eco local compatível com OpenAI e o Zep para um stub semeado com
`role=<telefone>`, `role=<identificador do bot>` e `role=human`. Request igual ao do gateway.

| Caso      | Flag                                        | apiConfig                         | Corpo enviado ao LLM                                                                                                          |
| --------- | ------------------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| a         | `true`                                      | não                               | `user`/`name=<telefone>`, `assistant`/`name=<bot>`; `customPrompt` e `extraPrompt` no system prompt; Zep grava telefone e bot |
| b         | `false`                                     | Bella                             | igual ao caso a                                                                                                               |
| c         | `false`                                     | não                               | sem os vars (fica o literal `{customPrompt}`), prefixos do nó (`human`, `bellamix_generica`); ainda assim só roles válidos    |
| transição | `true`                                      | Bella                             | igual ao caso a                                                                                                               |
| parcial   | `true`                                      | só `humanPrefix` e `customPrompt` | `extraPrompt` e `aiPrefix` do request são ignorados                                                                           |
| `$vars`   | `true` sem apiConfig; `false` com apiConfig |                                   | `{{$vars.tom}}` resolvido nos dois                                                                                            |

No banco limpo rodaram 60 migrations e `chat_message.name` foi preenchido em todos os casos. A imagem oficial
`flowiseai/flowise:3.1.4`, no mesmo ambiente, devolveu 500 com `400 Invalid value: '<telefone>'` no role.
Não provado localmente: OpenAI/Azure reais, o gateway real, streaming ao cliente e upgrade sobre uma cópia do banco de produção.

## Estado observado em 09/12/2026

Produção: `flowise-prod` Ready/Green em `v3.0.13-sec20261209c`; o bundle versionado no Elysium (`deploy/flowise`)
aponta a `flowise@sha256:190e2856…`, a imagem construída de `e9f9a82b5`. A aplicação EB `flowise` só tem esse
ambiente: **não há canário**, então a promoção desta linha segue bloqueada.

Banco de produção (somente leitura): 57 migrations; `chat_message.name` existe (`character varying`) e
`AddNameToChatHistory1711637331047` está registrada. Das cinco migrations que o 3.1.4 acrescenta, só
`AddReasonContentToChatMessage1764759496768` está registrada; `AddCustomMcpServer`, `AddMcpServerConfigToChatFlow`,
`AddScheduleEntities` e `AddWebhookSecretToChatFlow` não rodaram e suas tabelas/colunas não existem. A causa não foi
apurada: conferir no canário, sobre cópia do banco, antes de promover. Não rodar `migration:revert`.

Contrato AWS: [application versions](https://docs.aws.amazon.com/cli/latest/reference/elasticbeanstalk/update-environment.html)
e [Dockerrun](https://docs.aws.amazon.com/elasticbeanstalk/latest/dg/single-container-docker-configuration.html).
