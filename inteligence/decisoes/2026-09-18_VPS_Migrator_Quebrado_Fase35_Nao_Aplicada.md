---
title: VPS migrator quebrado e Fase 35 nunca aplicada em produção
date: 2026-09-18
tags: [decisao, stack, vps, migrations, fase35, dados]
unidade: Full_AIOS_STACK
escopo: unidade
status: aceito
data: 2026-09-18
substitui:
---

# Decisão: parar antes de deixar a migration 035 rodar na VPS

## Contexto

No deploy do card de totais reais do Search Console (ver `LeadGen_Pipeline_Dados.md`), o rebuild de rotina do `fastapi`/`frontend` na VPS acionou o serviço `migrator` (dependência `service_completed_successfully` no `docker-compose.yml`). O migrator falhou com `exit 3`, derrubando `fastapi`/`frontend` (ficaram em status `Created`, nunca chegaram a `Up`) — site do mmentulho fora do ar por alguns minutos.

Investigação revelou que o `migrator` roda `for f in /migrations/*.sql; do psql -v ON_ERROR_STOP=1 -f "$f"; done` com `set -e` — para no primeiro erro e nunca retoma dali em diante. Isso significa que **desde que a primeira migration com esse defeito passou a falhar, nenhuma migration seguinte nunca rodou pelo mecanismo automático nesta VPS específica** — não se sabe há quanto tempo.

Nove migrations criam ou alteram tabelas (`projeto_seo_plan`, `projeto_seo_plan_pages`, `projeto_seo_plan_pages_intel`, `projeto_geo_targets`, `content_pages`, `competitor_audits`, `rank_intel_overrides`) com FK `projeto_id INTEGER` contra `projetos.id`, que é UUID desde a Phase 05 do LEADGEN. A FK nunca completa — essas tabelas **nunca existiram de verdade neste Postgres da VPS**.

**O achado mais sério:** essas mesmas tabelas (mais `kw_staging`, `kw_scorecard`, `kw_classification_overrides`, `scorecard_overrides`, `backlink_intel`, `ranking_dashboard_cache`, `ranking_history_cache`, `sites_analytics_config` — as 15 tabelas da Fase 35) **ainda existem com dados no Postgres da VPS** (confirmado pelo log do migrator: `relation "kw_staging" already exists, skipping`). A migration `035_drop_tabelas_migradas_supabase.sql`, registrada na memória como "executada" em 30-31/08/2026 (Fase 35, ponto de não-retorno), **só rodou no Postgres local de desenvolvimento — nunca na VPS de produção**. As duas bases divergem: dev já cortou as 15 tabelas, produção ainda as tem inteiras.

## Decisão

Nesta sessão, corrigido só o que é seguro sem exceção: arquivadas (movidas para `migrations/archive/`, conteúdo intocado) as 5 migrations que criam tabelas que **nunca existiram** na VPS (`004`, `012`, `013`, `014`, `019b`) + edição cirúrgica da `020` removendo só as referências a essas 5 tabelas, mantendo intocada a lógica de `pesquisas`/`agent_executions` (dado real, já aplicado com sucesso).

**Parado deliberadamente antes de deixar o migrator alcançar a `035`.** Rodá-la contra a VPS agora executaria, pela primeira vez, o `DROP TABLE ... CASCADE` das 15 tabelas — e não há confirmação de que os dados que estão hoje na VPS já têm equivalente atualizado no Supabase. Continuar destravando a cadeia sem essa confirmação arriscava perda de dado real, contra instrução explícita do Board na mesma sessão.

Restam sem tratar (identificadas, não corrigidas): `023` (arquivar inteira — só mexe em `content_pages`), `027` (edição cirúrgica — tem uma limpeza de dado legítima de `pesquisas` misturada com uma linha de `competitor_audits`), `030` (edição cirúrgica — blocos A/A-2 são de `kw_staging`/`pesquisas`, ainda vivos; blocos B/C são das tabelas aposentadas), `031` e `034` (arquivar inteiras).

## Alternativas descartadas

- **Deixar o migrator rodar até o fim "pra resolver de uma vez":** descartada. O risco (apagar dado real não migrado) é assimétrico com o ganho (destravar migrations automáticas) — não vale a pena resolver isso no meio de um deploy de feature não relacionada.
- **Reverter as migrations já arquivadas para não mexer em nada hoje:** descartada. Essas 5 (+ parte da 020) nunca tiveram efeito em lugar nenhum — arquivá-las não muda nenhum estado real, só destrava o migrator até o ponto seguro (`021`, que já tem guarda de idempotência e pula sozinho em produção).

## Pendência — decisão do Board necessária antes de prosseguir

Antes de arquivar `023`/`027`/`030`/`031`/`034` (o que destravaria o migrator até a `035`) e principalmente antes de rodar a `035` na VPS: confirmar se os dados hoje em `kw_staging`/`kw_scorecard`/`kw_classification_overrides`/`scorecard_overrides`/`backlink_intel`/`ranking_dashboard_cache`/`ranking_history_cache`/`sites_analytics_config` na VPS já estão espelhados no Supabase (schema `leadgen`, projeto `fahafwvaskiftjbniftw`) ou se precisam de comparação/exportação antes do corte. Merece sessão própria, com backup do Postgres da VPS na frente — não é algo para decidir no meio de um deploy pontual.

**Workaround em uso enquanto isso não é resolvido:** `docker compose -f docker-compose.yml up -d --no-deps fastapi frontend` sempre que precisar subir a stack — ignora a dependência do migrator quebrado, site funciona normalmente.
