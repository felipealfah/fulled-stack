---
title: Módulo de Projetos — Phase 8 concluída
date: 2026-05-21
tags: [decisao, projetos, fase8, milestone]
unidade: Full_AIOS_STACK
escopo: unidade
status: aceito
data: 2026-05-21
substitui:
---

# Módulo de Projetos — Phase 8 concluída

## Contexto

Milestone v1.0 do Full AIOS chegou na fase final: o Módulo de Projetos. O Board (Felipe) precisava gerenciar projetos de 4 vertentes diferentes (Rank & Rent, infoproduto, YouTube faceless, Facebook faceless) no mesmo dashboard, cada tipo com campos específicos e ciclo de vida de status próprio.

O desafio técnico foi o schema flexível: usar `metadata JSONB` para campos por tipo, mantendo retrocompatibilidade com a tabela `projetos` legada (colunas `nicho` e `cidade` NOT NULL).

## Decisões

### Schema
- `tipo VARCHAR(30) NOT NULL DEFAULT 'rank_rent'` + `metadata JSONB NOT NULL DEFAULT '{}'` + `receita_mensal NUMERIC(10,2)` adicionados via Migration 007
- Colunas legadas `nicho` e `cidade` mantidas (NOT NULL) — novos projetos enviam via `metadata` e o backend deriva para as colunas legadas via fallback
- 4 tipos com CHECK constraint via DROP CONSTRAINT IF EXISTS + ADD CONSTRAINT (padrão idempotente já estabelecido)

### Backend — asyncpg JSONB codec
**Decisão crítica:** asyncpg por padrão retorna colunas JSONB como string Python, não como dict. Sem o codec registrado, o frontend recebia `metadata` como string e `{ ...projeto.metadata }` produzia um dict de caracteres indexados (`{"0": "{", "1": "\"", ...}`).

**Fix:** `_init_conn` em `db.py` com `conn.set_type_codec('jsonb', encoder=json.dumps, decoder=json.loads, schema='pg_catalog')`. Aplicado ao pool via `init=_init_conn`.

**Regra derivada:** Todo novo pool asyncpg neste projeto DEVE registrar o codec JSONB. Sem isso, qualquer operação de spread/merge de metadata no frontend produz dados corrompidos.

### Backend — PATCH metadata por merge
**Decisão:** PATCH de metadata usa `metadata = metadata || $i::jsonb` (merge JSONB) em vez de replace total. Isso garante que editar um campo não sobrescreve os outros, mesmo com race conditions entre salvamentos rápidos (blur de campo A → click em campo B).

### Frontend — edição inline campo a campo
`MetadataSection` no ProjetoDetail usa `editingKey` state local: um campo editável de cada vez, blur/Enter salva via PATCH com o merge do servidor. Padrão `cursor-text → input autoFocus → blur/Enter` consistente com nome e receita_mensal.

## Alternativas descartadas

- **Tabelas separadas por tipo** (rank_rent_projetos, infoproduto_projetos...): rejeitado — queries complexas, schema explosion, sem benefício real para volume atual
- **GraphQL / tipo discriminado no Pydantic**: overhead desnecessário para 4 tipos bem definidos
- **Replace total de metadata no PATCH**: causa perda de campos ao editar campo a campo; merge é a única abordagem correta para edição inline

## Resultado

- 6 planos executados, smoke test aprovado, Board cadastrou 2 projetos reais publicados
- MILESTONE v1.0 COMPLETO — 8 fases, 29 planos, entregues entre 2026-05-18 e 2026-05-21
