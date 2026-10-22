---
title: ADR — Migração para Stack 100% Local em Docker
date: 2026-05-18
tags: [adr, infra, stack, docker, local]
unidade: Full_AIOS_STACK
escopo: unidade
status: substituido
data: 2026-05-18
substitui: 2026-05-13_Staging_Layer_FastAPI_CICD
---

# ADR — Migração para Stack 100% Local em Docker

## Contexto

A operação da FullED LeadGen estava distribuída entre:
- **Oracle VPS** (Kestra, FastAPI, Postgres, Watchtower, Caddy) — arm64, free tier OCI
- **BigQuery** (bronze/silver/gold) — GCP `gifted-slice-357413`
- **Multica** rodando localmente na máquina do Board

Problemas identificados em 2026-05-18:
1. **Watchtower quebrado** há dias (`client version 1.25 is too old`) — deploys manuais via SSH
2. **Kestra no VPS** exige curl + KV Store + YAML flows para cada task — overhead alto para desenvolvimento local
3. **BigQuery** tem custo por query e latência; para escala atual (< 1000 keywords/projeto) é overkill
4. **Atenção fragmentada** — Board passa tempo em debug de deploy e infra em vez de produto

## Decisão

**Mover toda a infraestrutura de desenvolvimento para Docker local** na máquina do Board.

Stack local (`docker compose up`):
- `postgres` — staging Gate 1, `agent_executions`, `kw_classification_overrides`
- `fastapi` — Gate 1 API + analytics DuckDB sobre Parquet
- `frontend` — React dashboard Gate 1 (Vite build → nginx)
- `polling-container` — watch `agent_executions` → trigger issues no Multica

Eliminações:
- **Kestra** — agentes Claude Code chamam scripts Python direto via Bash
- **BigQuery como camada primária** — substituído por Parquet + DuckDB local
- **Watchtower** — deploy = `docker compose up --build`
- **Caddy/DNS para serviços internos** — tudo em localhost

VPS Oracle: **mantido rodando como ambiente espelho/fallback**, sem novas features sendo desenvolvidas lá.

## Raciocínio

1. **Zero overhead de deploy** — `docker compose up --build` em 10s vs. push + Actions + Watchtower quebrado
2. **Sem custo GCP** em desenvolvimento — Parquet local é gratuito e suficiente para < 10 projetos
3. **Scripts Python diretos** são mais simples de debugar que flows Kestra + KV Store
4. **Multica já roda local** — faz sentido ter toda a stack no mesmo ambiente
5. **Foco no produto** — eliminar camadas de ops libera atenção do Board para feature work

## Alternativas Descartadas

| Alternativa | Motivo do descarte |
|-------------|-------------------|
| Corrigir Watchtower no VPS | Resolve sintoma, não causa — overhead de VPS permanece |
| Manter Kestra + VPS | Watchtower quebrado, deploys manuais, custo cognitivo alto |
| Migrar para VPS pago agora | Sem receita recorrente ainda; investimento prematuro |
| BigQuery como única camada | Custo por query, latência, complexidade de auth para dev local |
| Delta Lake (ao invés de Parquet simples) | Overhead desnecessário para escala atual; DuckDB lê Parquet direto |

## Caminho de evolução

Quando a operação tiver 2-3 projetos LeadGen gerando receita recorrente:
1. Provisionar Mac Mini ou VPS arm64 robusto (ex: Hetzner CAX31, ~€12/mês)
2. Migrar stack Docker local para esse servidor
3. Reintroduzir CI/CD (Actions → GHCR → watchtower ou similar)

## Aprendizados

- Infraestrutura distribuída prematuramente gera mais overhead do que valor em fase early
- "Rodar local" não significa "não escalável" — Docker compose é portável para qualquer máquina
- O custo real do VPS gratuito é o custo cognitivo de manutenção, não o dinheiro
