---
title: Decisão — Fase 1 executada: Stack em produção na VPS com auth + túnel SSH
date: 2026-07-17
tags: [decisao, infra, vps, stack, migracao, seguranca]
unidade: Full_AIOS_STACK
escopo: unidade
status: aceito
data: 2026-07-17
substitui:
---

# Decisão: Stack em produção na VPS (Fase 1 do plano de migração)

**Data:** 2026-07-17 (madrugada, continuação da sessão de 2026-07-16)

## Contexto

Após o plano de migração VPS/n8n ser registrado, o Board decidiu executar a Fase 1 imediatamente. A migração foi feita na mesma sessão, com Claude preparando artefatos (auth, compose de produção, guia de deploy, túnel) e o Board executando na VPS via Termius.

## Decisões e execução

1. **Stack em produção:** VPS Oracle 137.131.139.110, `/opt/fulled-stack`, projeto `fulled-stack-prod` (`docker-compose.prod.yml` — sem bind mount do Mac, backup diário, guards `:?` nos secrets). API pública `https://api.fulled.com.br`.
2. **Autenticação criada do zero** (a Stack não tinha nenhuma): tela de login React + middleware FastAPI com token HMAC (stdlib pura, zero dependências novas), rate-limit de login, `x-api-key` para scripts. `AUTH_ENABLED=false` no dev local — zero fricção.
3. **Agentes migrados:** 4 scripts Python + 11 slash commands + 3 `.env`s apontados para a VPS com `x-api-key`.
4. **Postgres via túnel SSH** (decisão sobre alternativas: expor porta com firewall × API-first × túnel): `vps_tunnel.sh` (Mac localhost:5433 → VPS), chave SSH dedicada `~/.ssh/fulled_vps`, banco bindado em `127.0.0.1` na VPS. API-first fica incremental (Fase 1b — endpoints por demanda).
5. **Validação completa:** psql via túnel (5 projetos), dry-run rank-intel contra a VPS, health público, 401/200 da auth, stack local desligada — estado único.

## Aprendizados

- **Guard `:?defina VAR` em compose de produção salva o dia:** impediu 2× a recriação do postgres com senha em branco durante os erros de permissão/env.
- **VPS acumula legado silencioso:** 3 postgres rodando — produção + `fulled-data` (Portainer, EXPOSTO em 0.0.0.0:5434 com a senha `FullED2026!` que estava versionada no git) + `kestra-postgres` (arquitetura descontinuada). Inventariar `docker ps` antes de qualquer deploy.
- **`docker inspect` com labels do compose** (`project`, `config_files`, `working_dir`) é o jeito rápido de descobrir como uma stack foi lançada.
- Chave SSH com passphrase perdida → criar chave dedicada por função (túnel) em vez de tentar recuperar.

## Pendências

- Remover stacks legadas da VPS (fulled-data → urgente, porta exposta com senha comprometida; kestra → quando conveniente)
- Rotacionar TODAS as credenciais (Postgres, dashboard, AUTH_SECRET, STACK_API_KEY — circularam no chat da sessão)
- Commit/push do repo Full_AIOS_STACK (auth + compose + guias; inclui correção do gitlink do frontend — `DEPLOY_VPS.md` §1-2)
- Fase 2: n8n + rank-intel SerpAPI em cron + alertas (+ teste do proxy residencial Brasília)

## Arquivos-chave

- `Full_AIOS_STACK/`: `api/auth.py`, `api/routers/auth.py`, `frontend/src/pages/Login.tsx`, `docker-compose.prod.yml`, `DEPLOY_VPS.md`, `vps_tunnel.sh`, `test_api_vps.sh`
- ADR do projeto: `LEADGEN/inteligence/decisoes/2026-07-16_Fase1_VPS_Executada_Agentes_Apontados.md`
- Plano: `LEADGEN/inteligence/PLANO_Migracao_VPS_n8n.md` (Fase 1 ✅)

---

## Adendo 2026-07-17 — Deploy completo: Portainer limitação + stack operacional

### Problema encontrado: Portainer Repository method não clona o repo
Portainer CE com método Repository **não clona o repositório inteiro**. Cria apenas stubs de diretório vazios para paths referenciados em `volumes:` do compose (ex.: `./api/schema.sql` vira um diretório vazio `api/schema.sql/`). Resultado: `docker build context: ./api` falha, e arquivos SQL montados são vistos como diretório pelo psql.

**Decisão: deploy via clone manual**, não Portainer GitOps.
```bash
sudo git clone https://github.com/felipealfah/fulled-stack /opt/fulled-stack
cd /opt/fulled-stack
sudo tee .env-prod   # credenciais VPS
sudo docker compose -f docker-compose.prod.yml --env-file .env-prod up -d --build
```

### Configuração final da VPS
- **Stack em:** `/opt/fulled-stack/` (não `/data/compose/`)
- **Dashboard:** `https://dashboard.fulled.com.br` → `fulled-prod-frontend:80` via proxy_net
- **API:** `https://api.fulled.com.br` → `fulled-prod-fastapi:8000` via proxy_net
- **Caddy Caddyfile:** `/home/ubuntu/caddy/Caddyfile`
- **Containers removidos:** `fulled-api` (legado), `fulled-metabase` (conflito porta 3001)
- **proxy_net** adicionado ao `docker-compose.prod.yml` como rede externa para fastapi + frontend

### Dados migrados
`pg_dump` local → `scp` → `pg_restore` na VPS. 26 migrations aplicadas, 5 projetos visíveis no dashboard.

### Pendências restantes
- Remover stacks legadas VPS (`fulled-data` com porta 5434 exposta, senha `FullED2026!` comprometida)
- Rotacionar credenciais que circularam no chat
- Atualizar agentes para `https://api.fulled.com.br` (header `X-API-Key`)

---

## Adendo 2026-07-18 — Resolução da pendência de segurança: remoção da stack fulled-data

**Decisão do Board:** remover a stack legada `fulled-data` **inteira** (não consertar). Senhas do Postgres exposto já haviam sido rotacionadas; análise mostrou que a rotação não bastava — o compose tinha 5 falhas além da senha:

1. Postgres com `ports: 0.0.0.0:5434` (exposto à internet independente de senha)
2. pgAdmin exposto em `5050:80`
3. API legada em `8000:8000` (sem a auth da stack prod, conflito de porta)
4. Segredos hardcoded no YAML (Postgres, pgAdmin e **senha do Kestra** — que também circulou em chat → rotacionar)
5. Watchtower com `docker.sock` montado (poder de root no host, sem benefício em stack legada)

**Racional:** `fulled-data` era o staging da era Kestra/Worker (ADR 2026-05-13), substituído pela `fulled-stack-prod`. Nada consome esse Postgres. Metabase volta no futuro dentro da stack prod, atrás do Caddy com auth (roadmap, junto com Kestra).

**Checklist de execução (Board na VPS):**
- [ ] `pg_dump` de segurança antes de remover
- [x] Remover stack (containers + volumes): fulled-postgres, fulled-api, fulled-pgadmin, fulled-watchtower, restos de metabase ✅ 2026-07-18
- [x] Remover stack kestra legada (kestra + kestra-postgres) ✅ 2026-07-18 — Kestra fora da VPS por ora; segue no roadmap 🔵 (reinstalação limpa quando os pipelines de dados escalarem)
- [x] Caddyfile: blocos kestra/metabase/pgadmin/api legado removidos + validate + reload OK ✅ 2026-07-18
- [x] DNS Cloudflare: apagados `metabase.`, `pgadmin.` e `kestra.fulled.com.br` ✅ 2026-07-18
- [x] Oracle Security List auditada 2026-07-18: 5434/5050/8000 nunca tiveram ingress (borda já bloqueava). Removidas/a remover: 1137, 587, 3000 (mortas). Mantidas por decisão do Board: 9443 (Portainer, senha forte) e 19999 (Netdata — ⚠️ sem auth nativa; recomendado Caddy basic_auth ou Tailscale)
- [x] Senha do Kestra: irrelevante após remoção da stack kestra (2026-07-18); rotacionar apenas se reutilizada em outro serviço
- [x] Verificação final ✅ 2026-07-18: `ss -tlnp` + `docker ps` auditados.
  - Exposto à internet (Security List): 22, 80, 443, 9443 (Portainer c/ login), 19999 (Netdata ⚠️ sem auth — pendente basic_auth/Tailscale)
  - Correto: Postgres prod em 127.0.0.1:5432; fulled-prod-backup ativo; Caddy admin não publicado; stacks legadas zeradas
  - Descoberta: n8n-leadgen rodando há 4 semanas (5678, barrado na borda) — Fase 2 iniciada na prática
  - Hardening barato: rpcbind desligado ✅ 2026-07-18; pendente: remover binding 9000 do Portainer; bindar 8000/3001 em 127.0.0.1 no compose prod
  - n8n: decisão = instância única para todas as operações (webhook LeadGen é 1 workflow, não 1 instância). Verificado 2026-07-18: já entra por Caddy (`n8n-leadgen.fulled.com.br` → proxy_net), WEBHOOK_URL correto; binding 0.0.0.0:5678 é redundante (remover na próxima manutenção). Bloco atual expõe editor + webhooks → habilitar 2FA no owner; com Tailscale futuro, restringir Caddy a /webhook/* e editor via VPN
  - Regras mortas removidas da Security List: 1137, 587, 3000

**Reavaliação da rotação de credenciais (2026-07-18):** senha do Postgres prod verificada pelo Board — forte, 20+ chars aleatórios, diferente das vazadas em git. Exposição restante = apenas chat da sessão de migração (risco baixo). Rotação rebaixada de urgente → quando conveniente. Mesma régua para AUTH_SECRET/STACK_API_KEY (se gerados via openssl rand). Atenção à senha do dashboard: se fraca/adivinhável, trocar imediatamente.
