# STATUS — STACK

Estado vivo da unidade. Atualizado em 2026-12-24.

## Agora
Em produção na VPS (`137.131.139.110`, `/opt/fulled-stack`, `docker-compose.yml`); o dashboard que o Board usa é o da VPS, não o Docker local. Dev local via docker compose. Migrada para o Contrato de Unidade em 2026-10-22 (FUL-20). **Desde 2026-12-24 é só LeadGen:** o `/lowticket` (páginas, router de limpeza, supabase-js, variáveis `LOWTICKET_*`) saiu (FUL-116, commit `73d618c`) e virou app próprio em `Full_AIOS_LOWTICKET`. A VPS ainda serve o `/lowticket` antigo até o próximo deploy.

**Dívida crítica (desde 2026-09-18, decisão do Board pendente):** o `migrator` da VPS está quebrado (migrations tentam recriar tabelas com FK `INTEGER` contra `projetos.id` UUID) e a Fase 35 (`035_drop_tabelas_migradas_supabase.sql`, DROP de 15 tabelas) **nunca rodou na VPS** — só no Postgres local. Parado de propósito antes da `035`: rodar na VPS derrubaria dados sem confirmação de espelho no Supabase. Workaround: `docker compose -f docker-compose.yml up -d --no-deps fastapi frontend`. ADR: `inteligence/decisoes/2026-09-18_VPS_Migrator_Quebrado_Fase35_Nao_Aplicada.md`.

## Próximos passos
- Board: corrigir a permissão do `.git` em `/opt/fulled-stack` e fazer o deploy (`git pull` + `docker compose -f docker-compose.yml up -d --no-deps fastapi frontend`) para tirar o `/lowticket` da VPS.
- Board decidir o destino das 15 tabelas antigas na VPS (confirmar espelho no Supabase) e destravar o `migrator`.
- Limpeza dos arquivos fora do contrato (FUL-13): `fulled_backup.dump`, `.rename_test2`, `.env-local`/`.env-prod`, `docker-compose.prod.yml`.

## Exceções da raiz
Arquivos de config de ferramenta permitidos na raiz do repo além de `AGENTS.md`, `CLAUDE.md`, `mapa.md`, `OPERACAO.md`, `README.md`, `.gitignore` e `.env.example`. Um por linha; vazio se não houver.

- docker-compose.yml
- vps_tunnel.sh
- test_api_vps.sh
- docker-compose.prod.yml (a limpar, FUL-13)
- docker-compose-local.yml (a limpar, FUL-13)
