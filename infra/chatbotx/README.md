# ChatbotX — CRM e conversas em crm.fulled.com.br

ChatbotX (código aberto, github.com/ChatbotXIO/ChatbotX, MIT) hospedado na VPS Oracle. Substitui o ManyChat (ADR do vault `01 - EMPRESA/decisoes/2026-12-13_ChatbotX_Substitui_ManyChat_Um_Dono_por_Dado.md`). Prova de build em arm64: FUL-78.

Estes arquivos são a fonte versionada. Os em uso ficam na VPS, em `/opt/chatbotx/` e `/home/ubuntu/caddy/Caddyfile`; quem alterar um lado atualiza o outro.

| Arquivo | Para quê |
|---|---|
| `docker-compose.yml` | Compose da Full (copiar para `/opt/chatbotx/docker-compose.yml`) |
| `preparar_e_build.sh` | Clona a versão, gera o `.env` com segredos novos e faz o build das 4 imagens arm64 |
| `backup_banco.sh` | Backup diário do banco (cron `/etc/cron.d/chatbotx-backup`, 03:30 UTC, guarda 7 dias) |
| `Caddyfile.crm` | Bloco do domínio no Caddy |
| `.env.example` | Nomes das variáveis do `.env` (valores só na VPS) |

## Por que existe uma versão da Full do compose

As imagens oficiais do ghcr são só amd64; a VPS é arm64, então as 4 imagens próprias (`builder`, `worker`, `realtime`, `javascript-executor`) são construídas na VPS a partir do código, na versão fixa de `CHATBOTX_VERSAO`. Builder no Mac dá OOM.

Diferenças do compose oficial, todas com causa medida:

- **`S3_ENDPOINT`**: o oficial escreve `S3_ENPOINT`, que o código não lê; o envio de arquivo ia para a AWS.
- **`HOSTNAME: 0.0.0.0` no builder**: o Next escuta no IP do contêiner na rede `main`; sem isso o Caddy (rede `proxy_net`) recebe 502. A verificação de saúde usa `os.hostname()` pelo mesmo motivo (a imagem não tem curl).
- **`AUTH_DISABLE_SIGNUP: "true"`**: sem cadastro público; novos usuários entram por convite do workspace.
- **`RUN_DB_SEED: false`**: o seed cria `demo@example.com` com senha publicada no código (`Demo@1234`). Ele rodou na primeira subida; a conta ficou com senha aleatória descartada (bloqueada) em 13/12.
- **Mailpit** no lugar do MailHog (sem arm64), só como reserva local quando o `.env` não tem SMTP.
- **Armazenamento de arquivos em 127.0.0.1:9010**: a 9000 do host é do Portainer.
- Builder, realtime e armazenamento entram na rede `proxy_net` com apelidos (`chatbotx-builder`, `chatbotx-realtime`, `chatbotx-arquivos`) para o Caddy.

## Rotas (um domínio só)

`/ws/*` → realtime · `/storage/*` e `/chatbotx/*` → armazenamento (mesma origem: o envio direto do navegador com URL assinada não precisa de CORS) · o resto → builder. As variáveis `NEXT_PUBLIC_*` são lidas em tempo de execução (`window.__ENV`): trocar o domínio não exige rebuild.

## E-mail

Relay SMTP do Google Workspace (Admin → Gmail → Roteamento → Serviço de redirecionamento SMTP), autorizado só pelo IP `137.131.139.110`, TLS obrigatório, remetentes do domínio. Remetente `crm@fulled.com.br` (alias do Felipe). SPF (`include:_spf.google.com`) e DKIM (`google._domainkey`) publicados na Cloudflare. Se a VPS mudar de IP, atualizar a regra do relay.

## Operar

```bash
# subir ou aplicar mudança do compose (na VPS)
cd /opt/chatbotx && sudo docker compose -p chatbotx up -d

# atualizar de versão: preparar_e_build.sh <nova versão>, ajustar CHATBOTX_VERSAO no .env, up -d
```

**Caddyfile:** ele é montado no contêiner como arquivo único. `sed -i` ou `cp` por cima trocam o inode e o contêiner continua lendo a versão velha (até o `caddy validate` de dentro dele). Editar no mesmo inode (`cat novo > Caddyfile`) e conferir com `docker exec caddy grep crm /etc/caddy/Caddyfile` antes do `caddy reload`.

## Restaurar o backup

O banco usa TimescaleDB, que pede os passos de pré e pós-restauração:

```bash
sudo docker exec -i chatbotx-postgres-1 psql -U chatbotx -d chatbotx -c "SELECT timescaledb_pre_restore();"
sudo sh -c 'docker exec -i chatbotx-postgres-1 pg_restore -U chatbotx -d chatbotx --clean --if-exists < /opt/chatbotx/backups/<arquivo>.dump'
sudo docker exec -i chatbotx-postgres-1 psql -U chatbotx -d chatbotx -c "SELECT timescaledb_post_restore();"
```

O backup cobre só o banco. Os arquivos enviados (volume `chatbotx_filesystem-data`) e o Redis ficam de fora.
