"""Limpeza do Supabase do LowTicket (spec lowticket-front-swipe-curadoria, D5/D6).

Apaga tabelas legadas da mineração Meta e dados velhos do fluxo SwipeOffers.
Garantia central: **só é apagado o que está no backup**. O POST coleta as
linhas por cursor de chave, grava o backup com exatamente essas linhas e apaga
por chave explícita, na ordem das FKs. Linha que chegou depois da coleta nunca
é apagada. A exclusão passa pela API (service key só no servidor), nunca pela
chave publicável do front. As regras puras moram em `_lowticket_limpeza_dominio`.
"""

import asyncio
import json
import os
import secrets
from datetime import datetime, timezone
from pathlib import Path

import httpx
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from routers._lowticket_limpeza_dominio import (
    ALVOS,
    BLOCO_COLETA,
    BLOCO_DELETE,
    BLOCO_DELETE_COMPOSTO,
    BLOCO_IDS,
    AlvoDesconhecido,
    Passo,
    aspas_postgrest,
    blocos,
    blocos_por_bytes,
    confirmacao_confere,
    filtro_cursor,
    filtro_por_chaves,
    nome_backup,
    ordem_pk,
    plano,
)

router = APIRouter(prefix="/lowticket/limpeza", tags=["lowticket-limpeza"])

# Os testes trocam isto por um httpx.MockTransport.
_TRANSPORT: httpx.AsyncBaseTransport | None = None


def _agora() -> datetime:
    return datetime.now(timezone.utc)


def _cliente() -> httpx.AsyncClient:
    url = os.environ.get("LOWTICKET_SUPABASE_URL", "").rstrip("/")
    chave = os.environ.get("LOWTICKET_SUPABASE_SERVICE_KEY", "")
    if not url or not chave:
        raise HTTPException(503, "Supabase do LowTicket não configurado")
    return httpx.AsyncClient(
        base_url=f"{url}/rest/v1/",
        headers={"apikey": chave, "Authorization": f"Bearer {chave}"},
        timeout=60.0,
        transport=_TRANSPORT,
    )


def _checar(resp: httpx.Response) -> httpx.Response:
    if resp.status_code >= 400:
        raise HTTPException(
            502, f"Falha no Supabase do LowTicket (HTTP {resp.status_code})"
        )
    return resp


# ---------------------------------------------------------------------------
# Coleta por chave
# ---------------------------------------------------------------------------


async def _paginar(
    cli: httpx.AsyncClient,
    passo: Passo,
    extra: list[tuple[str, str]],
    select: str,
) -> list[dict]:
    """Todas as linhas do passo+filtro, paginando por cursor de PK (nunca offset)."""
    linhas: list[dict] = []
    ultimo: dict | None = None
    while True:
        params = [
            *passo.filtro,
            *extra,
            *(filtro_cursor(passo.pk, ultimo) if ultimo else []),
            ("select", select),
            ("order", ordem_pk(passo.pk)),
            ("limit", str(BLOCO_COLETA)),
        ]
        resp = _checar(await cli.get(passo.tabela, params=params))
        bloco = resp.json()
        if not isinstance(bloco, list):
            raise HTTPException(502, "Supabase do LowTicket devolveu resposta ilegível")
        linhas.extend(bloco)
        if len(bloco) < BLOCO_COLETA:
            return linhas
        ultimo = bloco[-1]


async def _coletar_passo(
    cli: httpx.AsyncClient, passo: Passo, coletado: dict[str, list[dict]], select: str
) -> list[dict]:
    if passo.pai is None or passo.fk is None:
        return await _paginar(cli, passo, [], select)
    # Filhos só dos pais JÁ coletados (os mesmos que irão para o backup).
    ids = [str(r[passo.pai.pk[0]]) for r in coletado[passo.pai.tabela]]
    linhas: list[dict] = []
    for grupo in blocos(ids, BLOCO_IDS):
        linhas.extend(await _paginar(cli, passo, [(passo.fk, aspas_postgrest(grupo))], select))
    return linhas


async def _coletar(
    cli: httpx.AsyncClient, passos: list[Passo], completo: bool
) -> dict[str, list[dict]]:
    """Linhas de cada tabela do plano. `completo=False` traz só as colunas da PK."""
    coletado: dict[str, list[dict]] = {}
    for passo in passos:
        if passo.pai is not None and passo.pai.tabela not in coletado:
            select = "*" if completo else ",".join(passo.pai.pk)
            coletado[passo.pai.tabela] = await _coletar_passo(cli, passo.pai, coletado, select)
        if passo.tabela in coletado:
            continue
        select = "*" if completo else ",".join(passo.pk)
        coletado[passo.tabela] = await _coletar_passo(cli, passo, coletado, select)
    return coletado


# ---------------------------------------------------------------------------
# DELETE por chave explícita
# ---------------------------------------------------------------------------


def _base_delete(passo: Passo) -> list[tuple[str, str]]:
    # Mantém o critério do plano (ex.: status ainda 'descartada') além das chaves.
    return [*passo.filtro, ("select", ",".join(passo.pk))]


async def _apagar_bloco(cli: httpx.AsyncClient, passo: Passo, linhas: list[dict]) -> int:
    """DELETE das chaves de `linhas`; devolve o número REAL de linhas apagadas."""
    params = [*_base_delete(passo), *filtro_por_chaves(passo.pk, linhas)]
    resp = _checar(
        await cli.delete(passo.tabela, params=params, headers={"Prefer": "return=representation"})
    )
    try:
        devolvidas = resp.json()
    except ValueError:
        devolvidas = None
    if not isinstance(devolvidas, list):
        raise ValueError("o Supabase não devolveu as linhas apagadas")
    return len(devolvidas)


class _ErroParcial(Exception):
    def __init__(self, apagadas: dict[str, int], motivo: str):
        super().__init__(motivo)
        self.apagadas = apagadas
        self.motivo = motivo


async def _apagar(
    cli: httpx.AsyncClient, passos: list[Passo], coletado: dict[str, list[dict]]
) -> dict[str, int]:
    apagadas: dict[str, int] = {p.tabela: 0 for p in passos}
    for passo in passos:
        tamanho = BLOCO_DELETE if len(passo.pk) == 1 else BLOCO_DELETE_COMPOSTO
        for grupo in blocos_por_bytes(
            passo.pk, coletado[passo.tabela], _base_delete(passo), tamanho
        ):
            try:
                apagadas[passo.tabela] += await _apagar_bloco(cli, passo, grupo)
            except (HTTPException, httpx.HTTPError, ValueError) as exc:
                motivo = exc.detail if isinstance(exc, HTTPException) else str(exc)
                raise _ErroParcial(apagadas, f"{passo.tabela}: {motivo}") from exc
    return apagadas


# ---------------------------------------------------------------------------
# Backup
# ---------------------------------------------------------------------------


def _escrever_backup(pasta: Path, alvo: str, agora: datetime, conteudo: dict) -> Path:
    """Grava o backup sem nunca sobrescrever (modo exclusivo) e com fsync."""
    pasta.mkdir(parents=True, exist_ok=True)
    texto = json.dumps(conteudo, ensure_ascii=False, indent=2, default=str)
    for _ in range(5):
        caminho = pasta / nome_backup(alvo, agora, secrets.token_hex(3))
        try:
            arquivo = open(caminho, "x", encoding="utf-8")
        except FileExistsError:
            continue
        with arquivo:
            arquivo.write(texto)
            arquivo.flush()
            os.fsync(arquivo.fileno())
        try:  # melhor esforço: persiste a entrada do diretório
            fd = os.open(pasta, os.O_RDONLY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
        except OSError:
            pass
        return caminho
    raise FileExistsError("não foi possível escolher um nome de backup livre")


def _plano_ou_404(alvo: str, dias: int | None) -> list[Passo]:
    try:
        return plano(alvo, dias)
    except AlvoDesconhecido:
        raise HTTPException(404, "Alvo de limpeza desconhecido")


# ---------------------------------------------------------------------------
# Rotas
# ---------------------------------------------------------------------------


class LimpezaIn(BaseModel):
    confirmacao: int
    dias: int | None = Field(default=None, ge=1)


@router.get("/contagens")
async def contagens(dias: int = Query(30, ge=1)) -> dict[str, int]:
    resultado: dict[str, int] = {}
    async with _cliente() as cli:
        for alvo in ALVOS:
            coletado = await _coletar(cli, plano(alvo, dias), completo=False)
            resultado[alvo] = sum(len(v) for v in coletado.values())
    return resultado


@router.get("/{alvo}/export")
async def exportar(alvo: str, dias: int | None = None) -> dict:
    passos = _plano_ou_404(alvo, dias)
    async with _cliente() as cli:
        tabelas = await _coletar(cli, passos, completo=True)
    return {"alvo": alvo, "gerado_em": _agora().isoformat(), "tabelas": tabelas}


@router.post("/{alvo}")
async def limpar(alvo: str, corpo: LimpezaIn) -> dict:
    agora = _agora()
    passos = _plano_ou_404(alvo, corpo.dias)
    async with _cliente() as cli:
        coletado = await _coletar(cli, passos, completo=True)
        total = sum(len(v) for v in coletado.values())
        if not confirmacao_confere(corpo.confirmacao, total):
            raise HTTPException(409, f"Confirmação não bate com a contagem atual ({total})")

        # Backup com exatamente as linhas coletadas, ANTES de qualquer DELETE.
        pasta = Path(os.environ.get("LOWTICKET_BACKUP_DIR", "/backups/lowticket"))
        try:
            caminho = await asyncio.to_thread(
                _escrever_backup,
                pasta,
                alvo,
                agora,
                {"alvo": alvo, "gerado_em": agora.isoformat(), "tabelas": coletado},
            )
        except OSError:
            raise HTTPException(500, "Não foi possível gravar o backup; nada foi apagado")

        try:
            por_tabela = await _apagar(cli, passos, coletado)
        except _ErroParcial as erro:
            feitas = ", ".join(f"{t}={n}" for t, n in erro.apagadas.items())
            raise HTTPException(
                500,
                f"Limpeza interrompida em {erro.motivo}. "
                f"Já apagadas: {feitas}. O backup em {caminho} continua valendo.",
            )
    return {
        "apagadas": sum(por_tabela.values()),
        "por_tabela": por_tabela,
        "backup": str(caminho),
    }
