# Flowise — fork Xmacna

Linha de port: `xmacna/port-3.1.4` = upstream `flowise@3.1.4` (`a65f81bb4`) + patches Xmacna, um commit por patch.
A linha anterior (`main` até `2cdb0e3fd`, upstream até `07ef4bbec`) é a fonte da imagem viva `e9f9a82b5`.
Não fazer merge de `xmacna-prod` nem da main antiga nesta linha, nem reintroduzir `187619a6c` (revertido em `8289ae0ae`).

-   Runtime base: Flowise 3.1.4, Node 24.15.0, pnpm 10.26.0. O lock é o do upstream 3.1.4, sem alteração;
    instalar com `--frozen-lockfile`.
-   Verificação: `pnpm lint`, `pnpm build`, `pnpm test:coverage`,
    `python3 -m unittest discover -s scripts/xmacna -p 'test_*.py' -v`, `docker build .`.
    Fora do CI, `test:coverage` pede `LC_ALL=en_US.UTF-8` (um teste upstream de `@flowiseai/observe` espera
    "1,234" e falha em pt_BR) e `--concurrency=1 -- --maxWorkers=4`: com um worker por núcleo o Jest passa de
    26 GB e os workers morrem por memória ("Test suite failed to run", sem teste falhando).
-   Patches Xmacna (P1–P9, P11, P12), o que não foi portado e a prova local: [docs/xmacna/releases.md](docs/xmacna/releases.md).
-   Override por request: `packages/server/src/utils/overrideSecurity.ts`. `FLOWISE_DISABLE_OVERRIDE_SECURITY=true`
    só libera o overrideConfig de chatflow sem `apiConfig.overrideConfig.status` ativo; com o status ativo vale a
    allowlist do próprio chatflow, mesmo com a flag (modo de transição).
-   Produção não segue automaticamente a main. Push/merge nunca autoriza restart, `latest` ou deploy.
-   Releases: workflow manual publica candidato por SHA/digest; promoção usa uma application version existente,
    canário e rollback imutáveis.
-   AWS: conta 387653681120, região us-east-1; localmente usar `AWS_PROFILE=xmacna`.
-   Skills, segredos e consumidores vivem no pai Elysium; operações via CLI `xmacna`, skill `flowise`.
-   Backup privado antes de tocar configuração viva. Nunca commitar `.env`, bundles EB vivos ou chaves.
-   `pnpm install` roda `husky install`, que grava `core.hooksPath=.husky` no config do repositório, compartilhado
    entre worktrees e com o submódulo `src/flowise` do Elysium: em worktree de prova usar `HUSKY=0`.
