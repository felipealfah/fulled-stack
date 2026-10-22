---
title: Frontend Navigation Phase 6 — React Router + Sidebar
date: 2026-05-19
tags: [decisao, frontend, react-router, sidebar, phase6]
unidade: Full_AIOS_STACK
escopo: unidade
status: aceito
data: 2026-05-19
substitui:
---

# Frontend Navigation Phase 6 — React Router + Sidebar

## Contexto

O dashboard React (localhost:3001) era uma SPA monolítica: ~822 linhas em App.tsx único, sem roteamento. Não havia sidebar de navegação — o Board só conseguia acessar o Gate 1. Com o roadmap LeadGen evoluindo (Gate 2, Projetos, Sites em v2), era necessário estruturar o app em rotas nomeadas e adicionar layout persistente.

## Decisão

Implementar React Router com sidebar hierárquica usando `react-router-dom ^7.15.1`, mantendo toda a lógica existente intacta via estratégia copy+rename.

**Estrutura entregue:**
- `src/router.tsx` — `AppRouter` com 5 rotas aninhadas sob `<Layout />`
- `src/components/Layout.tsx` — wrapper flex com `<Sidebar />` + `<Outlet />`
- `src/components/Sidebar.tsx` — hierarquia: Home | KW Planner > Gate 1 (NavLink ativo) / Gate 2 (badge "em breve") | Projetos | Sites
- `src/pages/KwPlannerGate1.tsx` — App.tsx copiado com named export (sem reescrita)
- `src/pages/KwPlannerGate2.tsx`, `Projetos.tsx`, `Sites.tsx` — placeholders "em desenvolvimento"
- `main.tsx` — `BrowserRouter > AppRouter` dentro de `QueryClientProvider`
- `App.tsx` — simplificado para 1 linha: `export { KwPlannerGate1 as default } from './pages/KwPlannerGate1'`

## Raciocínio

- **Copy+rename** preserva 822 linhas de lógica testada sem risco de regressão
- **BrowserRouter** no entry point (main.tsx) — não TanStack Router nem wouter, conforme decisão do Board
- **Estado interno preservado** — `type View = 'list' | 'review'` permanece local ao componente; React Router não substitui esse estado
- **nginx já configurado** — `try_files $uri $uri/ /index.html` existia; SPA routing sem alterações no container

## Resultado

- 4 planos executados em 2 dias (2026-05-18 planos criados, 2026-05-19 executados)
- `tsc -b && vite build` passou sem erros
- Docker build passou, smoke test visual aprovado pelo Board
- SPA routing sem 404 em todas as rotas

## ROADMAP COMPLETO

Esta foi a Phase 6, última fase do roadmap Full AIOS — Stack Local + Polling Container.
**6 fases / 18 planos**, todos concluídos e verificados.

| Phase | Entrega | Data |
|-------|---------|------|
| 1 | Docker Foundation | 2026-05-18 |
| 2 | Database Trigger | 2026-05-18 |
| 3 | Polling Scaffolding | 2026-05-18 |
| 4 | Polling Logic | 2026-05-18 |
| 5 | Documentation & E2E | 2026-05-18 |
| 6 | Frontend Navigation | 2026-05-19 |
