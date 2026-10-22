# STATUS — STACK

Estado vivo da unidade. Atualizado em 2026-10-22.

## Agora
Em produção na VPS; dev local via docker compose. Migrada para o Contrato de Unidade em 2026-10-22 (FUL-20).

## Próximos passos
- Limpeza dos arquivos fora do contrato (FUL-13).
- Redistribuir os ADRs de infra da STACK hoje na memória do Rex para `inteligence/decisoes/`.

## Exceções da raiz
Arquivos de config de ferramenta permitidos na raiz do repo além de `AGENTS.md`, `CLAUDE.md`, `mapa.md`, `OPERACAO.md`, `README.md`, `.gitignore` e `.env.example`. Um por linha; vazio se não houver.

- docker-compose.yml
- vps_tunnel.sh
- test_api_vps.sh
- docker-compose.prod.yml (a limpar, FUL-13)
- docker-compose-local.yml (a limpar, FUL-13)
