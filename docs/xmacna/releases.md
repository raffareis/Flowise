# Releases do fork Flowise

## Base e patches Xmacna

`xmacna/port-3.1.4` parte da tag upstream `flowise@3.1.4` e aplica só o delta Xmacna da imagem viva
(`git diff 07ef4bbec e9f9a82b5 -- packages`), um commit por patch, mais a infraestrutura de release.
O assunto de cada commit começa pelo tipo e traz o número do patch (`git log --grep 'P6 '`); os consertos da
revisão independente de 09/12/2026 trazem `R1`–`R9`.

| Patch | Onde                                                             | O que faz                                                                                                                                                                |
| ----- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1    | `components/nodes/memory/ZepMemory`                              | Role do Zep vira `name`: role igual a `aiPrefix` é `AIMessage`, qualquer outro é `HumanMessage`. Sem isso o telefone do cliente vai como `role` e a OpenAI responde 400  |
| P2    | `components/src/Interface.ts`, `utils.ts`                        | `name` em `IMessage`, `addChatMessages` e nas conversões de mensagem                                                                                                     |
| P3    | `components/nodes/agents/ToolAgent`                              | Turno atual entra como `HumanMessage` com `name = humanPrefix`                                                                                                           |
| P4    | `server/src/utils/buildChatflow.ts`                              | Grava `chat_message.name` com o prefixo em vigor depois do gate de override                                                                                              |
| P5    | `server/src/database`                                            | Coluna `chat_message.name` e migration `AddNameToChatMessage1796853600000` (postgres, sqlite, mysql, mariadb), que só cria a coluna se faltar e não a remove no revert   |
| P6    | `server/src/utils/overrideSecurity.ts`                           | `FLOWISE_DISABLE_OVERRIDE_SECURITY` com modo de transição por chatflow (abaixo)                                                                                          |
| P7    | `resolveVariables` (chatflow e AgentFlow V2)                     | Troca `{{chave}}` nos inputs string pelos vars do request, **depois** de resolver as variáveis do nó: todas as ocorrências, valor literal, só vars aceitos pelo chatflow |
| P8    | `buildFlow`, flow config do nó final, AgentFlow V2 e agent graph | Devolve a `{{$vars.chave}}` os vars do request, que o 3.1.4 deixou de entregar (23b997ee5); só `vars`, já filtrado                                                       |
| P9    | `CustomTool`, `IfElseFunction`, `CustomDocumentLoader`           | `$flow` inclui os inputs do nó                                                                                                                                           |
| P11   | `ui/.../ViewMessagesDialog.jsx`                                  | Leva `name` às mensagens do diálogo                                                                                                                                      |
| P12   | `.github`, `Dockerfile`, `.dockerignore`, `scripts/xmacna`       | Pipeline de candidato e promoção sobre Node 24.15.0 e pnpm 10.26.0                                                                                                       |

Não portado, de propósito:

-   P10 (extraPrompt/customPrompt no `OpenAIAssistant`): em 09/12/2026 nenhum dos 288 chatflows de produção usava o nó.
-   `187619a6c` e o revert `8289ae0ae`; branding em `packages/ui/public/index.html` (o Vite não usa esse arquivo);
    `$flow` no `CustomFunction` (não estava na imagem viva).
-   O espalhamento de todo o overrideConfig em `$flow`, removido pelo upstream (CVE-2026-69258). Só `vars` volta, pelo P8.
-   As migrations antigas `AddNameToChatHistory1711637331047` (não registrada em postgres/sqlite; coluna errada em mysql).

Consertos da revisão (cada um com teste que falha antes e passa depois):

| Item | O que muda                                                                                                                                                             |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1   | O valor de um var do request é dado, não template: não é mais resolvido (`{{$vars.x}}`, `{{$flow.x}}`, `{{nó.data.instance}}`) nem no prompt nem no `$vars` do sandbox |
| R2   | Override cujo valor é objeto e não está chaveado pelo nó passa pelo gate do parâmetro, como uma string                                                                 |
| R3   | apiConfig com `status` desligado devolve allowlists vazias; agent graph resolve contra o flow config filtrado; `startState` do AgentFlow V2 exige status e gate        |
| R4   | `name` enviado ao modelo é reduzido a `^[a-zA-Z0-9_-]{1,64}$` (`toChatMessageName`): sem `@domínio`, sem acento, sem outros caracteres; vazio = sem `name`             |
| R5   | A migration Postgres consulta `hasColumn` antes do `ALTER TABLE`, para não travar `chat_message` quando a coluna já existe                                             |
| R6a  | `moment` volta aos módulos liberados por padrão no sandbox                                                                                                             |
| R6b  | `{{$vars.chave}}` recebe os vars do request também no AgentFlow V2                                                                                                     |
| R7   | `overrideConfig.vars` que não é objeto plano é ignorado                                                                                                                |
| R9   | `name` em toda mensagem de usuário reconstruída do histórico, com ou sem upload                                                                                        |

Diferenças de comportamento em relação à imagem viva, todas intencionais:

-   P7 troca todas as ocorrências, não interpreta `$&` no valor, não expande placeholder vindo dentro de outro var
    e escreve vazio para `null`; o texto inserido não é mais reprocessado como template (R1).
-   P4 grava o prefixo efetivo, não o pedido; o que é gravado (role do Zep, `chat_message.name`) segue cru, só o
    `name` enviado ao modelo é saneado (R4).
-   Mensagens vazias do Zep são descartadas pela classe base.
-   Com a flag `true` e sem apiConfig, `overrideConfig.startState` do AgentFlow V2 passa a ser aceito (R3).

Mantido igual: o `k` do nó Zep é ignorado (`lastN` não é enviado); o ToolAgent descarta o template humano do Chat
Prompt Template e imagens enviadas; `{{chave}}` dentro de um input que é JSON em texto (`promptValues`,
`functionInputVariables`) recebe o valor sem escape, então aspas ou quebra de linha no var quebram o JSON.

Mudanças do upstream 3.1.4 em relação à imagem viva que este fork não desfaz:

-   Sandbox: `pg`, `mysql2`, `mongodb`, `ioredis`, `redis`, `typeorm`, `puppeteer`, `playwright` e
    `@zilliz/milvus2-sdk-node` só carregam com `TOOL_FUNCTION_EXTERNAL_DEP`. Só `moment` foi devolvido ao padrão,
    porque 11 chatflows de produção o usam; o uso dos outros módulos em produção não foi levantado.
-   Nós `AirtableAgent` e `CSVAgent` e o input `proxyUrl` do ChatOpenAI foram removidos. Levantamento de
    09/12/2026: nenhum uso em produção.
-   Um nó ChatOpenAI novo nasce com label `OpenAI`; os existentes mantêm `ChatOpenAI`. Como o apiConfig é
    chaveado pelo label, ler o label do flowData ao montar a allowlist.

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

Armadilha enquanto a flag estiver `true`: desligar o `status` de um chatflow na tela "Override Config" **abre**
tudo para ele, não fecha. Para bloquear todo override de um chatflow nesse período, gravar `status: true` com
`nodes: {}` e `variables: []`.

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

Imagem construída com `docker build` da branch já com os consertos da revisão, Postgres 16 limpo, flowData da
Bella Genérica de produção com o ChatOpenAI apontado para um eco local compatível com OpenAI (que recusa role e
`name` inválidos como a OpenAI) e o Zep para um stub semeado com `role=<telefone>`, `role=<identificador do bot>`,
`role=human` e `role=<telefone>@s.whatsapp.net`. Request igual ao do gateway.

| Caso      | Flag                                        | apiConfig                         | Corpo enviado ao LLM                                                                                                                                                                                                      |
| --------- | ------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a         | `true`                                      | não                               | `user`/`name=<telefone>`, `assistant`/`name=<bot>`; `customPrompt` e `extraPrompt` no system prompt; Zep grava telefone e bot                                                                                             |
| b         | `false`                                     | Bella                             | igual ao caso a                                                                                                                                                                                                           |
| c         | `false`                                     | não                               | sem os vars (fica o literal `{customPrompt}`), prefixos do nó (`human`, `bellamix_generica`); ainda assim só roles válidos                                                                                                |
| transição | `true`                                      | Bella                             | igual ao caso a                                                                                                                                                                                                           |
| parcial   | `true`                                      | só `humanPrefix` e `customPrompt` | `extraPrompt` e `aiPrefix` do request são ignorados                                                                                                                                                                       |
| `$vars`   | `true` sem apiConfig; `false` com apiConfig |                                   | `{{$vars.tom}}` resolvido nos dois                                                                                                                                                                                        |
| injeção   | `false` com apiConfig; `true` sem apiConfig |                                   | var com `{{nó.data.instance...}}`, `{{$flow.sessionId}}` e `{{$vars.x}}` chega como texto; a chave do LLM e a sessão não aparecem no corpo; com apiConfig, `baseOptions` e `basepath` do request não chegam ao ChatOpenAI |

Em todos os casos o role em formato JID saiu como `user` com `name` só de dígitos. No banco limpo rodaram 60
migrations e `chat_message.name` foi preenchido. A imagem oficial `flowiseai/flowise:3.1.4`, no mesmo ambiente,
devolveu 500 com `400 Invalid value: '<telefone>'` no role.
Não provado localmente: OpenAI/Azure reais, o gateway real, streaming ao cliente, AgentFlow V2 e agent graph em
execução, e upgrade sobre uma cópia do banco de produção.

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
