"""Domínio puro da limpeza do Supabase do LowTicket (spec lowticket-front-swipe-curadoria).

Sem FastAPI, httpx ou starlette: allowlist de alvos, plano de passos, corte por
dias, conferência da confirmação, nome do backup e montagem de filtros PostgREST.
O router (`lowticket_limpeza.py`) faz o I/O; aqui só há regra.

Escolha das chaves (item 5 do FUL-112, rodada 2): cada passo declara a PK real
da tabela. `swipe_ads_historico` (oferta_id, data) e `swipe_propostas`
(rodada, oferta_id) têm PK composta: a coleta pagina por cursor composto e o
DELETE usa o par exato de cada linha coletada (nunca só `oferta_id`), para que
uma linha filha nova, chegada depois do backup, jamais seja apagada: ela faz o
DELETE do pai falhar por FK em vez de sumir sem backup.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

DIAS_PADRAO = 30
BLOCO_COLETA = 1000  # linhas por página na coleta
BLOCO_IDS = 100  # ids do pai por requisição ao coletar filhos
BLOCO_DELETE = 200  # PKs simples por DELETE
BLOCO_DELETE_COMPOSTO = 50  # PKs compostas por DELETE (URL maior por linha)
LIMITE_QUERY_BYTES = 6000  # teto da query string de um DELETE (proxies cortam URL longa)


class AlvoDesconhecido(Exception):
    """Alvo fora da allowlist."""


@dataclass(frozen=True)
class Passo:
    """Coleta + DELETE sobre uma tabela do Supabase.

    `pk` são as colunas da chave primária (paginação por cursor e DELETE por
    chave). `filtro` são parâmetros PostgREST extras. Se `pai` existir, o passo
    atua só nas linhas cuja `fk` aponta para as linhas do pai já coletadas
    (PostgREST não tem subselect).
    """

    tabela: str
    pk: tuple[str, ...]
    filtro: tuple[tuple[str, str], ...] = ()
    pai: "Passo | None" = None
    fk: str | None = None


ALVOS = (
    "legado_ofertas",
    "legado_rastros",
    "legado_blocklist",
    "legado_anuncios",
    "propostas_decididas",
    "curadoria_descartadas",
)


def corte_data(dias: int, agora: datetime) -> str:
    """ISO 8601 UTC de `agora - dias`. Propostas decididas antes disso saem."""
    return (agora - timedelta(days=dias)).astimezone(timezone.utc).isoformat()


def plano(alvo: str, dias: int | None = None, agora: datetime | None = None) -> list[Passo]:
    """Passos na ordem de execução do DELETE (filhos antes dos pais, por causa das FKs)."""
    agora = agora or datetime.now(timezone.utc)
    if alvo == "legado_ofertas":
        return [
            Passo("observacoes_diarias", ("id",)),
            Passo("ofertas", ("id",)),
        ]
    if alvo == "legado_rastros":
        return [Passo("rastros", ("id",))]
    if alvo == "legado_blocklist":
        # PK real confirmada no banco: id (colunas id, padrao, tipo, motivo, criado_em).
        return [Passo("anunciantes_blocklist", ("id",))]
    if alvo == "legado_anuncios":
        return [Passo("anuncios", ("id",))]
    if alvo == "propostas_decididas":
        # `pendente` nunca entra: só aprovada/descartada com decidido_em antes do corte.
        corte = corte_data(DIAS_PADRAO if dias is None else dias, agora)
        return [
            Passo(
                "swipe_propostas",
                ("rodada", "oferta_id"),
                (("status", "in.(aprovada,descartada)"), ("decidido_em", f"lt.{corte}")),
            )
        ]
    if alvo == "curadoria_descartadas":
        pai = Passo("swipe_ofertas", ("id",), (("status", "eq.descartada"),))
        return [
            Passo("swipe_ads_historico", ("oferta_id", "data"), pai=pai, fk="oferta_id"),
            pai,
        ]
    raise AlvoDesconhecido(alvo)


def confirmacao_confere(confirmacao: int, total: int) -> bool:
    return confirmacao == total


def nome_backup(alvo: str, agora: datetime, sufixo: str) -> str:
    """Microssegundos + sufixo aleatório: dois backups nunca colidem de propósito."""
    return f"{alvo}-{agora.strftime('%Y%m%dT%H%M%S%fZ')}-{sufixo}.json"


def _entre_aspas(valor: object) -> str:
    texto = str(valor).replace("\\", "\\\\").replace('"', '\\"')
    return f'"{texto}"'


def aspas_postgrest(ids: list[str]) -> str:
    """Lista para `in.(...)` com cada valor entre aspas (ids podem ter vírgula/parêntese)."""
    return "in.(" + ",".join(_entre_aspas(i) for i in ids) + ")"


def ordem_pk(pk: tuple[str, ...]) -> str:
    return ",".join(f"{c}.asc" for c in pk)


def filtro_cursor(pk: tuple[str, ...], ultimo: dict) -> list[tuple[str, str]]:
    """Filtro 'linhas depois de `ultimo`' na ordem da PK (cursor por chave, nunca offset)."""
    if len(pk) == 1:
        return [(pk[0], f"gt.{ultimo[pk[0]]}")]
    alternativas = []
    for i, coluna in enumerate(pk):
        partes = [f"{c}.eq.{_entre_aspas(ultimo[c])}" for c in pk[:i]]
        partes.append(f"{coluna}.gt.{_entre_aspas(ultimo[coluna])}")
        alternativas.append(partes[0] if len(partes) == 1 else "and(" + ",".join(partes) + ")")
    return [("or", "(" + ",".join(alternativas) + ")")]


def filtro_por_chaves(pk: tuple[str, ...], linhas: list[dict]) -> list[tuple[str, str]]:
    """Filtro que casa exatamente as chaves de `linhas` (DELETE por chave explícita)."""
    if len(pk) == 1:
        return [(pk[0], aspas_postgrest([str(r[pk[0]]) for r in linhas]))]
    itens = [
        "and(" + ",".join(f"{c}.eq.{_entre_aspas(r[c])}" for c in pk) + ")" for r in linhas
    ]
    return [("or", "(" + ",".join(itens) + ")")]


def blocos(itens: list, tamanho: int) -> list[list]:
    return [itens[i : i + tamanho] for i in range(0, len(itens), tamanho)]


def blocos_por_bytes(
    pk: tuple[str, ...],
    linhas: list[dict],
    base: list[tuple[str, str]],
    max_linhas: int,
    max_bytes: int = LIMITE_QUERY_BYTES,
) -> list[list[dict]]:
    """Blocos de DELETE limitados por quantidade E pelo tamanho da query.

    Mede a query codificada (`base` + filtro de chaves) e divide ao meio até caber.
    Uma única linha acima do teto segue sozinha (não há como dividi-la).
    """

    def cabe(grupo: list[dict]) -> bool:
        return len(urlencode([*base, *filtro_por_chaves(pk, grupo)])) <= max_bytes

    saida: list[list[dict]] = []

    def dividir(grupo: list[dict]) -> None:
        if len(grupo) <= 1 or cabe(grupo):
            saida.append(grupo)
            return
        meio = len(grupo) // 2
        dividir(grupo[:meio])
        dividir(grupo[meio:])

    for bloco in blocos(linhas, max_linhas):
        dividir(bloco)
    return saida
