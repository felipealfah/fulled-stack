---
title: Staging Layer Postgres + FastAPI + CI/CD para pipeline Research
date: 2026-05-13
tags: [decisao, leadgen, pipeline, fastapi, postgres, cicd]
unidade: Full_AIOS_STACK
escopo: unidade
status: substituido
data: 2026-05-13
substitui:
---

# Staging Layer Postgres + FastAPI + CI/CD

## Contexto

O pipeline Research (Task 1) gravava diretamente no BigQuery bronze. Isso impedia revisão humana das keywords antes de entrarem na camada analítica. Precisávamos de uma camada intermediária onde o Board pudesse ver, editar e aprovar/rejeitar keywords antes de promover para BQ.

## Decisão

Criar uma **camada staging em Postgres** no VPS, com uma **FastAPI** como interface de revisão, e um pipeline **CI/CD automatizado** para deploy.

**Arquitetura final:**
```
Google Ads → Kestra Task 1 → Postgres staging → FastAPI review → Kestra Task 3 → BQ bronze/silver/gold
```

## O que foi implementado

**Postgres (Stack fulled-data, VPS):**
- Container `fulled-postgres` (pgvector/pg17)
- Tabelas: `pesquisas`, `kw_staging`, `projetos`
- Schema com triggers `updated_at` automáticos

**FastAPI (`ghcr.io/felipealfah/fulled-api`):**
- `GET /pesquisas/` — lista pesquisas com contagem de keywords
- `GET /pesquisas/{id}` — detalhe + keywords ordenadas por score
- `PATCH /pesquisas/{id}/keywords/{kw_id}` — Board edita score/go_nogo/nota
- `POST /pesquisas/{id}/approve` — marca aprovadas + dispara Kestra Task 3
- `POST /pesquisas/{id}/reject` — limpa staging + marca rejeitada

**CI/CD:**
- GitHub Actions: push em `api/**` → build Docker → push GHCR
- Watchtower no VPS: poll 60s → detecta nova imagem → restart automático
- Zero downtime deploy: basta push no repo

**Stack Portainer (`fulled-data`):**
- `fulled-postgres`, `fulled-api`, `fulled-metabase`, `fulled-watchtower`
- Todos na `proxy_net` — comunicação interna com Kestra

## Raciocínio

- **Postgres vs Supabase local:** Postgres no VPS (mesma rede que Kestra) elimina latência e dependência externa
- **FastAPI vs PostgREST:** PostgREST só faz CRUD — FastAPI permite lógica multi-step (UPDATE + trigger Kestra em um endpoint)
- **GHCR público:** Imagem não contém secrets (todos por env vars), publicar elimina necessidade de credencial no VPS para Portainer/Watchtower
- **asyncpg 0.30.0:** versão 0.29.0 não tinha wheel para Python 3.13 — upgrade de uma linha resolve sem reescrever código

## Alternativas descartadas

- **PostgREST:** não consegue orquestrar approve + Kestra trigger em um request
- **Supabase:** overhead de setup, latência de rede externa, custo
- **Postgres local (máquina do Felipe):** não acessível pelo Kestra no VPS
- **Build local da imagem no VPS:** sem CI/CD, deploy manual a cada mudança

## Pendências

1. Executar `schema.sql` no `fulled-postgres`
2. Adicionar `STAGING_DATABASE_URL` no Kestra KV Store (`fulled.leadgen`)
3. Configurar rotas Caddy: `api.fulled.com.br` → 8000, `metabase.fulled.com.br` → 3001
