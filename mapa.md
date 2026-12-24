# STACK — mapa

## O que é
Estado do pipeline LeadGen (PostgreSQL 17) e interfaces de revisão humana (FastAPI + dashboard React com os gates do Board). Os assets do pipeline vivem no `Full_AIOS_LEADGEN`; aqui fica só o estado e as aprovações (tipo: infra).

## Estado
Em produção na VPS (espelho do dev local em docker compose). Estado vivo em `inteligence/STATUS.md`.

## Por onde entrar
1. `AGENTS.md` — instruções de agente (arquitetura, fatia vertical, convenções).
2. `inteligence/STATUS.md` — estado vivo e exceções da raiz.
3. `OPERACAO.md` — como subir, operar e fazer deploy da stack.

## Onde fica cada coisa
| O quê | Onde |
|-------|------|
| Decisões | `inteligence/decisoes/` (decisões de infra da STACK ainda estão na memória do Rex; redistribuição em ticket próprio) |
| Estado vivo | `inteligence/STATUS.md` |
| Código | `api/` (FastAPI + asyncpg), `frontend/` (React + Vite), `migrations/` (SQL numerado), `scripts/`; `worker/` existe só como ponteiro (README) para `api/` e `frontend/`. `serp-service/` é um **repositório Git separado** (API SERP do NAS), aninhado aqui por conveniência e ignorado pelo git da STACK |
| Dados | PostgreSQL 17 (banco `fulled`): local em `localhost:5432` via docker compose; produção na VPS, bindado em 127.0.0.1 (túnel `vps_tunnel.sh`). Analítico fica no BigQuery (`Full_AIOS_Data`) |
| Instruções de agente | `AGENTS.md` (`CLAUDE.md` só importa) |
| Manual humano | `OPERACAO.md` |

Documentos de apoio: `inteligence/DEPLOY_VPS.md` (deploy na VPS) e `inteligence/SPEC_Endpoints_Gestao_KW_Sync.md` (spec dos endpoints de gestão/sync de keywords).

## Depende de / consumido por
- Depende de: Docker/docker compose, VPS Oracle (produção), `Full_AIOS_LEADGEN` (agentes que alimentam o estado), `Full_AIOS_Data` (BigQuery).
- Consumido por: Board (dashboard de gates em `localhost:3001`), `Full_AIOS_LEADGEN` e `Full_AIOS_PROSPECTOR` (API em `localhost:8000`), `Full_AIOS_LOWTICKET` (app próprio em `127.0.0.1:8030/app/`, fora do STACK), n8n.
