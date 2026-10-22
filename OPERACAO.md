# OPERACAO — STACK

Manual humano da unidade (infra). Visão geral e tabela de serviços em `README.md`.

## Objetivo
Guardar o estado do pipeline LeadGen e dar ao Board a interface de revisão dos gates.

## Como operar
Comandos (rodar na pasta da STACK; detalhes e portas no `README.md`):

- subir a stack: `docker compose up -d`
- parar: `docker compose down`
- rebuild após mudança de código: `docker compose up --build -d`
- logs de um serviço: `docker compose logs -f <svc>`

Regras:
- Requer `.env` (ver `.env.example`). Use sempre `docker-compose.yml`.
- Produção (VPS): Postgres só em `127.0.0.1`; abrir o túnel antes de qualquer acesso: `bash vps_tunnel.sh -d`. Deploy: `inteligence/DEPLOY_VPS.md`.
- Migrations em `migrations/` são aplicadas pelo `migrator`; nunca editar migration já aplicada.

## Pendências conhecidas
- Arquivos fora do contrato na raiz, para limpeza (FUL-13): `fulled_backup.dump`, `.env-local`, `.env-prod`, `.rename_test2`, `docker-compose.prod.yml`, `docker-compose-local.yml`.
- Decisões de infra da STACK na memória do Rex ainda não redistribuídas para `inteligence/decisoes/`.
