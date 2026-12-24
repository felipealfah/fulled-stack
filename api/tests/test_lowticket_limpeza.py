"""Testes do router lowticket_limpeza e do domínio puro.

Parte 1: domínio (`_lowticket_limpeza_dominio`, sem FastAPI/httpx). Parte 2: router
com um Supabase falso em memória (httpx.MockTransport) — nenhuma chamada de rede.
Rodar: cd Full_AIOS_STACK/api && uv run --with pytest --with pytest-asyncio python -m pytest tests/test_lowticket_limpeza.py
"""

import importlib
import json
import re
import sys
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from fastapi import FastAPI

from routers import _lowticket_limpeza_dominio as dom
from routers import lowticket_limpeza as lim

AGORA = datetime(2026, 12, 24, 12, 0, tzinfo=timezone.utc)

# ---------------------------------------------------------------------------
# Domínio puro
# ---------------------------------------------------------------------------


def test_dominio_importa_sem_fastapi_nem_httpx(monkeypatch):
    for modulo in ("fastapi", "httpx", "starlette"):
        monkeypatch.setitem(sys.modules, modulo, None)  # None => ImportError ao importar
    monkeypatch.delitem(sys.modules, "routers._lowticket_limpeza_dominio", raising=False)
    novo = importlib.import_module("routers._lowticket_limpeza_dominio")
    assert novo.ALVOS and novo.plano("legado_rastros")


def test_allowlist_fixa():
    assert set(dom.ALVOS) == {
        "legado_ofertas",
        "legado_rastros",
        "legado_blocklist",
        "legado_anuncios",
        "propostas_decididas",
        "curadoria_descartadas",
    }
    for alvo in dom.ALVOS:
        assert dom.plano(alvo, None, AGORA)


def test_alvo_desconhecido_levanta():
    with pytest.raises(dom.AlvoDesconhecido):
        dom.plano("usuarios", None, AGORA)


def test_ordem_fk_legado_ofertas():
    assert [p.tabela for p in dom.plano("legado_ofertas")] == ["observacoes_diarias", "ofertas"]


def test_pks_reais():
    pks = {
        p.tabela: p.pk
        for alvo in dom.ALVOS
        for p in dom.plano(alvo)
    }
    assert pks["anunciantes_blocklist"] == ("id",)
    assert pks["swipe_ads_historico"] == ("oferta_id", "data")
    assert pks["swipe_propostas"] == ("rodada", "oferta_id")
    for tabela in ("ofertas", "observacoes_diarias", "rastros", "anuncios", "swipe_ofertas"):
        assert pks[tabela] == ("id",)


def test_plano_ordem_fk_curadoria_descartadas():
    passos = dom.plano("curadoria_descartadas")
    assert [p.tabela for p in passos] == ["swipe_ads_historico", "swipe_ofertas"]
    assert dict(passos[1].filtro) == {"status": "eq.descartada"}
    assert passos[0].pai == passos[1] and passos[0].fk == "oferta_id"


def test_propostas_decididas_nunca_pendente_e_corte_padrao():
    (passo,) = dom.plano("propostas_decididas", None, AGORA)
    filtro = dict(passo.filtro)
    assert filtro["status"] == "in.(aprovada,descartada)"
    assert filtro["decidido_em"] == "lt.2026-11-24T12:00:00+00:00"  # 30 dias


def test_propostas_decididas_dias_custom():
    (passo,) = dom.plano("propostas_decididas", 7, AGORA)
    assert dict(passo.filtro)["decidido_em"] == "lt.2026-12-17T12:00:00+00:00"


def test_confirmacao():
    assert dom.confirmacao_confere(15012, 15012)
    assert not dom.confirmacao_confere(15011, 15012)


def test_nome_backup_tem_microssegundos_e_sufixo():
    agora = AGORA.replace(microsecond=123456)
    assert dom.nome_backup("legado_ofertas", agora, "ab12cd") == (
        "legado_ofertas-20261224T120000123456Z-ab12cd.json"
    )


def test_aspas_postgrest():
    assert dom.aspas_postgrest(["a", 'b"c']) == 'in.("a","b\\"c")'


def test_filtro_cursor():
    assert dom.filtro_cursor(("id",), {"id": 7}) == [("id", "gt.7")]
    assert dom.filtro_cursor(("rodada", "oferta_id"), {"rodada": "r1", "oferta_id": "x"}) == [
        ("or", '(rodada.gt."r1",and(rodada.eq."r1",oferta_id.gt."x"))')
    ]


def test_filtro_por_chaves():
    assert dom.filtro_por_chaves(("id",), [{"id": 1}, {"id": 2}]) == [("id", 'in.("1","2")')]
    assert dom.filtro_por_chaves(("a", "b"), [{"a": "x", "b": "y"}]) == [
        ("or", '(and(a.eq."x",b.eq."y"))')
    ]


# ---------------------------------------------------------------------------
# Supabase falso
# ---------------------------------------------------------------------------


def _separar(texto: str) -> list[str]:
    """Divide por vírgulas de nível 0 (respeita aspas e parênteses)."""
    itens, atual, nivel, aspas, esc = [], "", 0, False, False
    for c in texto:
        if esc:
            atual += c
            esc = False
        elif c == "\\" and aspas:
            atual += c
            esc = True
        elif c == '"':
            aspas = not aspas
            atual += c
        elif not aspas and c == "(":
            nivel += 1
            atual += c
        elif not aspas and c == ")":
            nivel -= 1
            atual += c
        elif not aspas and nivel == 0 and c == ",":
            itens.append(atual)
            atual = ""
        else:
            atual += c
    itens.append(atual)
    return itens


def _desaspar(valor: str) -> str:
    if len(valor) >= 2 and valor[0] == valor[-1] == '"':
        return re.sub(r"\\(.)", r"\1", valor[1:-1])
    return valor


def _tipado(referencia, texto: str):
    return int(texto) if isinstance(referencia, int) else texto


class SupabaseFalso:
    def __init__(self, tabelas: dict[str, list[dict]]):
        self.tabelas = {k: [dict(r) for r in v] for k, v in tabelas.items()}
        self.chamadas: list[tuple[str, str]] = []  # (METODO, tabela)
        self.n_get = 0
        self.n_delete = 0
        self.apos_get = None  # callable(falso, n_get) chamado depois de cada GET
        self.antes_do_primeiro_delete = None  # callable(falso)
        self.delete_vazio = False  # DELETE "ok" que não devolve linha nenhuma
        self.delete_sem_corpo = False  # 204 sem corpo
        self.falhar_delete_numero: int | None = None  # n-ésimo DELETE devolve 500
        # FK simulada: pai -> (filho, coluna do filho, coluna do pai); DELETE do pai com filho = 409
        self.fks: dict[str, tuple[str, str, str]] = {}
        self.queries_delete: list[int] = []  # tamanho da query de cada DELETE

    @staticmethod
    def _casa(linha: dict, campo: str, expr: str) -> bool:
        valor = linha.get(campo)
        if expr == "not.is.null":
            return valor is not None
        op, _, resto = expr.partition(".")
        if op == "in":
            itens = re.findall(r'"((?:[^"\\]|\\.)*)"|([^,()]+)', resto[1:-1])
            return str(valor) in {a or b for a, b in itens}
        if valor is None:
            return False
        alvo = _tipado(valor, _desaspar(resto))
        if op == "eq":
            return valor == alvo
        if op == "gt":
            return valor > alvo
        if op == "lt":
            return str(valor) < str(alvo)
        raise AssertionError(f"filtro não suportado: {expr}")

    def _avalia(self, linha: dict, expr: str) -> bool:
        if expr.startswith("and("):
            return all(self._avalia(linha, s) for s in _separar(expr[4:-1]))
        if expr.startswith("or("):
            return any(self._avalia(linha, s) for s in _separar(expr[3:-1]))
        campo, _, resto = expr.partition(".")
        return self._casa(linha, campo, resto)

    def _filtrar(self, tabela: str, params) -> list[dict]:
        reservados = {"select", "order", "limit"}
        linhas = self.tabelas[tabela]
        for campo, expr in params.multi_items():
            if campo in reservados:
                continue
            if campo in ("or", "and"):
                linhas = [r for r in linhas if self._avalia(r, f"{campo}{expr}")]
            else:
                linhas = [r for r in linhas if self._casa(r, campo, expr)]
        return linhas

    @staticmethod
    def _projetar(linhas: list[dict], select: str) -> list[dict]:
        if select == "*":
            return [dict(r) for r in linhas]
        cols = select.split(",")
        return [{c: r[c] for c in cols} for r in linhas]

    def __call__(self, req: httpx.Request) -> httpx.Response:
        tabela = req.url.path.rsplit("/", 1)[-1]
        self.chamadas.append((req.method, tabela))
        params = req.url.params
        select = params.get("select", "*")
        linhas = self._filtrar(tabela, params)
        if req.method == "DELETE":
            self.n_delete += 1
            if self.n_delete == 1 and self.antes_do_primeiro_delete:
                self.antes_do_primeiro_delete(self)
                linhas = self._filtrar(tabela, params)
            self.queries_delete.append(len(req.url.query))
            if tabela in self.fks:
                filho, col_filho, col_pai = self.fks[tabela]
                if any(c[col_filho] == r[col_pai] for r in linhas for c in self.tabelas[filho]):
                    return httpx.Response(409, json={"message": "violates foreign key"})
            if self.falhar_delete_numero == self.n_delete:
                return httpx.Response(500, json={"message": "boom"})
            if self.delete_sem_corpo:
                return httpx.Response(204)
            if self.delete_vazio:
                return httpx.Response(200, json=[])
            self.tabelas[tabela] = [r for r in self.tabelas[tabela] if r not in linhas]
            return httpx.Response(200, json=self._projetar(linhas, select))
        ordem = params.get("order")
        if ordem:
            cols = [c.split(".")[0] for c in ordem.split(",")]
            linhas = sorted(linhas, key=lambda r: tuple(r[c] for c in cols))
        if "limit" in params:
            linhas = linhas[: int(params["limit"])]
        self.n_get += 1
        resp = httpx.Response(200, json=self._projetar(linhas, select))
        if self.apos_get:
            self.apos_get(self, self.n_get)
        return resp


@pytest.fixture
def ambiente(monkeypatch, tmp_path):
    monkeypatch.setenv("LOWTICKET_SUPABASE_URL", "https://exemplo.supabase.co")
    monkeypatch.setenv("LOWTICKET_SUPABASE_SERVICE_KEY", "chave-de-teste")
    monkeypatch.setenv("LOWTICKET_BACKUP_DIR", str(tmp_path / "bk"))
    return tmp_path / "bk"


def instalar(monkeypatch, tabelas: dict[str, list[dict]]) -> SupabaseFalso:
    falso = SupabaseFalso(tabelas)
    monkeypatch.setattr(lim, "_TRANSPORT", httpx.MockTransport(falso))
    return falso


@pytest.fixture
async def cliente():
    app = FastAPI()
    app.include_router(lim.router)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://t"
    ) as c:
        yield c


def _legado(n_ofertas=3):
    return {
        "ofertas": [{"id": i, "nome": f"o{i}"} for i in range(1, n_ofertas + 1)],
        "observacoes_diarias": [{"id": i, "oferta_id": 1} for i in range(1, 6)],
        "rastros": [{"id": 1}, {"id": 2}],
    }


# ---------------------------------------------------------------------------
# Router
# ---------------------------------------------------------------------------


async def test_503_sem_env(monkeypatch, cliente):
    monkeypatch.delenv("LOWTICKET_SUPABASE_URL", raising=False)
    monkeypatch.delenv("LOWTICKET_SUPABASE_SERVICE_KEY", raising=False)
    for resp in (
        await cliente.get("/lowticket/limpeza/contagens"),
        await cliente.get("/lowticket/limpeza/legado_ofertas/export"),
        await cliente.post("/lowticket/limpeza/legado_ofertas", json={"confirmacao": 1}),
    ):
        assert resp.status_code == 503
        assert resp.json()["detail"] == "Supabase do LowTicket não configurado"


async def test_404_alvo_fora_da_allowlist(monkeypatch, ambiente, cliente):
    falso = instalar(monkeypatch, _legado())
    r1 = await cliente.post("/lowticket/limpeza/usuarios", json={"confirmacao": 0})
    r2 = await cliente.get("/lowticket/limpeza/usuarios/export")
    assert r1.status_code == r2.status_code == 404
    assert r1.json()["detail"] == "Alvo de limpeza desconhecido"
    assert falso.chamadas == []


def _tabelas_contagens(agora: datetime) -> dict:
    return {
        **_legado(),
        "anunciantes_blocklist": [{"id": 1, "padrao": None}, {"id": 2, "padrao": "x"}],
        "anuncios": [],
        "swipe_propostas": [
            {"rodada": "r", "oferta_id": "a", "status": "pendente", "decidido_em": None},
            {"rodada": "r", "oferta_id": "b", "status": "aprovada",
             "decidido_em": (agora - timedelta(days=10)).isoformat()},
            {"rodada": "r", "oferta_id": "c", "status": "aprovada",
             "decidido_em": (agora - timedelta(days=40)).isoformat()},
        ],
        "swipe_ofertas": [{"id": "a", "status": "descartada"}, {"id": "b", "status": "modelar"}],
        "swipe_ads_historico": [
            {"oferta_id": "a", "data": "2026-12-01"},
            {"oferta_id": "b", "data": "2026-12-01"},
        ],
    }


async def test_contagens_e_parametro_dias(monkeypatch, ambiente, cliente):
    instalar(monkeypatch, _tabelas_contagens(datetime.now(timezone.utc)))
    resp = await cliente.get("/lowticket/limpeza/contagens")
    assert resp.status_code == 200
    assert resp.json() == {
        "legado_ofertas": 8,  # 5 observações + 3 ofertas
        "legado_rastros": 2,
        "legado_blocklist": 2,  # conta mesmo com padrao nulo: a PK é id
        "legado_anuncios": 0,
        "propostas_decididas": 1,  # só a de 40 dias; pendente nunca conta
        "curadoria_descartadas": 2,  # 1 histórico + 1 oferta descartada
    }
    assert (await cliente.get("/lowticket/limpeza/contagens?dias=5")).json()[
        "propostas_decididas"
    ] == 2
    assert (await cliente.get("/lowticket/limpeza/contagens?dias=0")).status_code == 422


async def test_export_pagina_por_chave(monkeypatch, ambiente, cliente):
    instalar(monkeypatch, {"rastros": [{"id": i} for i in range(2500)]})
    corpo = (await cliente.get("/lowticket/limpeza/legado_rastros/export")).json()
    assert corpo["alvo"] == "legado_rastros" and "gerado_em" in corpo
    assert [r["id"] for r in corpo["tabelas"]["rastros"]] == list(range(2500))


async def test_remocao_entre_paginas_nao_perde_linha(monkeypatch, ambiente, cliente):
    falso = instalar(monkeypatch, {"rastros": [{"id": i} for i in range(2500)]})

    def remover_entre_paginas(f, n):
        if n == 1:  # a página 1 (0..999) já foi lida; some uma linha dela
            f.tabelas["rastros"] = [r for r in f.tabelas["rastros"] if r["id"] != 5]

    falso.apos_get = remover_entre_paginas
    corpo = (await cliente.get("/lowticket/limpeza/legado_rastros/export")).json()
    ids = {r["id"] for r in corpo["tabelas"]["rastros"]}
    assert 1000 in ids  # com offset, o id 1000 sumiria
    assert ids >= {r["id"] for r in falso.tabelas["rastros"]}  # nada que ainda existe ficou de fora


async def test_409_confirmacao_errada_zero_delete(monkeypatch, ambiente, cliente):
    falso = instalar(monkeypatch, _legado())
    resp = await cliente.post("/lowticket/limpeza/legado_ofertas", json={"confirmacao": 7})
    assert resp.status_code == 409
    assert resp.json()["detail"] == "Confirmação não bate com a contagem atual (8)"
    assert all(m != "DELETE" for m, _ in falso.chamadas)
    assert len(falso.tabelas["ofertas"]) == 3
    assert not ambiente.exists()  # nem backup


async def test_backup_gravado_antes_do_primeiro_delete(monkeypatch, ambiente, cliente):
    falso = instalar(monkeypatch, _legado())
    visto: list[bool] = []

    def espiao(f):
        visto.append(bool(list(ambiente.glob("legado_ofertas-*.json"))))

    falso.antes_do_primeiro_delete = espiao
    resp = await cliente.post("/lowticket/limpeza/legado_ofertas", json={"confirmacao": 8})
    assert resp.status_code == 200
    corpo = resp.json()
    assert corpo["apagadas"] == 8
    assert corpo["por_tabela"] == {"observacoes_diarias": 5, "ofertas": 3}
    assert visto == [True]
    backup = json.loads(open(corpo["backup"], encoding="utf-8").read())
    assert backup["alvo"] == "legado_ofertas"
    assert len(backup["tabelas"]["ofertas"]) == 3
    assert len(backup["tabelas"]["observacoes_diarias"]) == 5
    assert falso.tabelas["ofertas"] == [] and falso.tabelas["observacoes_diarias"] == []


async def test_falha_de_backup_nenhum_delete(monkeypatch, ambiente, cliente):
    falso = instalar(monkeypatch, _legado())
    ambiente.parent.mkdir(parents=True, exist_ok=True)
    ambiente.write_text("sou um arquivo, não uma pasta")  # mkdir falha
    resp = await cliente.post("/lowticket/limpeza/legado_ofertas", json={"confirmacao": 8})
    assert resp.status_code == 500
    assert resp.json()["detail"] == "Não foi possível gravar o backup; nada foi apagado"
    assert all(m != "DELETE" for m, _ in falso.chamadas)
    assert len(falso.tabelas["ofertas"]) == 3


async def test_ordem_fk_legado_ofertas_nos_deletes(monkeypatch, ambiente, cliente):
    falso = instalar(monkeypatch, _legado())
    await cliente.post("/lowticket/limpeza/legado_ofertas", json={"confirmacao": 8})
    assert [t for m, t in falso.chamadas if m == "DELETE"] == ["observacoes_diarias", "ofertas"]


def _curadoria():
    return {
        "swipe_ofertas": [
            {"id": "a", "status": "descartada"},
            {"id": "b", "status": "modelar"},
            {"id": "c", "status": "descartada"},
        ],
        "swipe_ads_historico": [
            {"oferta_id": "a", "data": "2026-12-01"},
            {"oferta_id": "b", "data": "2026-12-01"},
            {"oferta_id": "c", "data": "2026-12-02"},
        ],
    }


async def test_ordem_fk_curadoria_descartadas(monkeypatch, ambiente, cliente):
    falso = instalar(monkeypatch, _curadoria())
    resp = await cliente.post("/lowticket/limpeza/curadoria_descartadas", json={"confirmacao": 4})
    assert resp.status_code == 200 and resp.json()["apagadas"] == 4
    assert [t for m, t in falso.chamadas if m == "DELETE"] == ["swipe_ads_historico", "swipe_ofertas"]
    assert [r["id"] for r in falso.tabelas["swipe_ofertas"]] == ["b"]
    assert [r["oferta_id"] for r in falso.tabelas["swipe_ads_historico"]] == ["b"]


async def test_propostas_decididas_pk_composta_preserva_pendente_e_recentes(
    monkeypatch, ambiente, cliente
):
    recente = datetime.now(timezone.utc).isoformat()
    tabelas = {
        "swipe_propostas": [
            {"rodada": "r", "oferta_id": "a", "status": "aprovada", "decidido_em": "2020-01-01T00:00:00+00:00"},
            {"rodada": "r", "oferta_id": "b", "status": "pendente", "decidido_em": None},
            {"rodada": "r", "oferta_id": "c", "status": "descartada", "decidido_em": recente},
            # mesma oferta em outra rodada: a chave composta não pode apagar as duas
            {"rodada": "s", "oferta_id": "a", "status": "aprovada", "decidido_em": recente},
        ]
    }
    falso = instalar(monkeypatch, tabelas)
    resp = await cliente.post("/lowticket/limpeza/propostas_decididas", json={"confirmacao": 1})
    assert resp.status_code == 200 and resp.json()["apagadas"] == 1
    assert sorted((r["rodada"], r["oferta_id"]) for r in falso.tabelas["swipe_propostas"]) == [
        ("r", "b"), ("r", "c"), ("s", "a"),
    ]


async def test_blocklist_usa_id_mesmo_com_padrao_nulo(monkeypatch, ambiente, cliente):
    falso = instalar(
        monkeypatch,
        {"anunciantes_blocklist": [{"id": 1, "padrao": None}, {"id": 2, "padrao": "x"}]},
    )
    resp = await cliente.post("/lowticket/limpeza/legado_blocklist", json={"confirmacao": 2})
    assert resp.status_code == 200 and resp.json()["apagadas"] == 2
    assert falso.tabelas["anunciantes_blocklist"] == []


async def test_linha_nova_depois_da_coleta_nao_e_apagada(monkeypatch, ambiente, cliente):
    falso = instalar(monkeypatch, _legado())

    def chega_oferta_nova(f):
        f.tabelas["ofertas"].append({"id": 99, "nome": "nova"})

    falso.antes_do_primeiro_delete = chega_oferta_nova
    resp = await cliente.post("/lowticket/limpeza/legado_ofertas", json={"confirmacao": 8})
    assert resp.status_code == 200
    assert resp.json()["apagadas"] == 8  # = confirmado, não 9
    assert falso.tabelas["ofertas"] == [{"id": 99, "nome": "nova"}]
    backup = json.loads(open(resp.json()["backup"], encoding="utf-8").read())
    assert 99 not in {r["id"] for r in backup["tabelas"]["ofertas"]}


async def test_oferta_descartada_nova_nao_e_apagada_na_curadoria(monkeypatch, ambiente, cliente):
    falso = instalar(monkeypatch, _curadoria())

    def chega_descartada(f):
        f.tabelas["swipe_ofertas"].append({"id": "z", "status": "descartada"})

    falso.antes_do_primeiro_delete = chega_descartada
    resp = await cliente.post("/lowticket/limpeza/curadoria_descartadas", json={"confirmacao": 4})
    assert resp.status_code == 200 and resp.json()["apagadas"] == 4
    assert "z" in {r["id"] for r in falso.tabelas["swipe_ofertas"]}


async def test_delete_em_blocos(monkeypatch, ambiente, cliente):
    falso = instalar(monkeypatch, {"rastros": [{"id": i} for i in range(450)]})
    resp = await cliente.post("/lowticket/limpeza/legado_rastros", json={"confirmacao": 450})
    assert resp.status_code == 200 and resp.json()["apagadas"] == 450
    assert [m for m, _ in falso.chamadas].count("DELETE") == 3  # 200 + 200 + 50
    assert falso.tabelas["rastros"] == []


async def test_dois_posts_no_mesmo_instante_geram_dois_arquivos(monkeypatch, ambiente, cliente):
    falso = instalar(monkeypatch, {"rastros": [{"id": 1}, {"id": 2}]})
    monkeypatch.setattr(lim, "_agora", lambda: AGORA)  # relógio congelado
    r1 = await cliente.post("/lowticket/limpeza/legado_rastros", json={"confirmacao": 2})
    r2 = await cliente.post("/lowticket/limpeza/legado_rastros", json={"confirmacao": 0})
    assert r1.status_code == r2.status_code == 200
    assert r1.json()["backup"] != r2.json()["backup"]
    assert len(list(ambiente.glob("legado_rastros-*.json"))) == 2
    primeiro = json.loads(open(r1.json()["backup"], encoding="utf-8").read())
    assert len(primeiro["tabelas"]["rastros"]) == 2  # o vazio não o substituiu
    assert falso.tabelas["rastros"] == []


async def test_backup_nunca_sobrescreve_mesmo_com_nome_igual(monkeypatch, ambiente, cliente):
    instalar(monkeypatch, {"rastros": [{"id": 1}, {"id": 2}]})
    monkeypatch.setattr(lim, "_agora", lambda: AGORA)
    monkeypatch.setattr(lim.secrets, "token_hex", lambda n: "aaaaaa")  # nome sempre igual
    r1 = await cliente.post("/lowticket/limpeza/legado_rastros", json={"confirmacao": 2})
    r2 = await cliente.post("/lowticket/limpeza/legado_rastros", json={"confirmacao": 0})
    assert r1.status_code == 200
    assert r2.status_code == 500  # sem nome livre: recusa, não sobrescreve
    assert r2.json()["detail"] == "Não foi possível gravar o backup; nada foi apagado"
    primeiro = json.loads(open(r1.json()["backup"], encoding="utf-8").read())
    assert len(primeiro["tabelas"]["rastros"]) == 2


async def test_delete_que_devolve_zero_nao_vira_apagadas_previsto(monkeypatch, ambiente, cliente):
    falso = instalar(monkeypatch, _legado())
    falso.delete_vazio = True
    resp = await cliente.post("/lowticket/limpeza/legado_rastros", json={"confirmacao": 2})
    assert resp.status_code == 200
    assert resp.json()["apagadas"] == 0  # o real, não o previsto (2)


async def test_delete_sem_contagem_e_erro_claro(monkeypatch, ambiente, cliente):
    falso = instalar(monkeypatch, _legado())
    falso.delete_sem_corpo = True
    resp = await cliente.post("/lowticket/limpeza/legado_rastros", json={"confirmacao": 2})
    assert resp.status_code == 500
    assert "não devolveu as linhas apagadas" in resp.json()["detail"]
    assert "continua valendo" in resp.json()["detail"]


async def test_falha_no_meio_reporta_parcial_e_backup(monkeypatch, ambiente, cliente):
    falso = instalar(monkeypatch, _legado())
    falso.falhar_delete_numero = 2  # observacoes_diarias apaga; ofertas falha
    resp = await cliente.post("/lowticket/limpeza/legado_ofertas", json={"confirmacao": 8})
    assert resp.status_code == 500
    detalhe = resp.json()["detail"]
    assert "observacoes_diarias=5" in detalhe and "ofertas=0" in detalhe
    arquivos = list(ambiente.glob("legado_ofertas-*.json"))
    assert len(arquivos) == 1 and str(arquivos[0]) in detalhe
    assert len(falso.tabelas["ofertas"]) == 3 and falso.tabelas["observacoes_diarias"] == []


async def test_pk_composta_proposta_de_outra_rodada_da_mesma_oferta_fica(
    monkeypatch, ambiente, cliente
):
    antiga = "2020-01-01T00:00:00+00:00"
    falso = instalar(
        monkeypatch,
        {"swipe_propostas": [
            {"rodada": "r1", "oferta_id": "a", "status": "aprovada", "decidido_em": antiga},
        ]},
    )

    def chega_outra_rodada(f):  # também antiga e decidida: entraria no filtro por oferta_id
        f.tabelas["swipe_propostas"].append(
            {"rodada": "r2", "oferta_id": "a", "status": "descartada", "decidido_em": antiga}
        )

    falso.antes_do_primeiro_delete = chega_outra_rodada
    resp = await cliente.post("/lowticket/limpeza/propostas_decididas", json={"confirmacao": 1})
    assert resp.status_code == 200 and resp.json()["apagadas"] == 1
    assert [(r["rodada"], r["oferta_id"]) for r in falso.tabelas["swipe_propostas"]] == [("r2", "a")]


async def test_pk_composta_historico_novo_da_mesma_oferta_nao_e_apagado(
    monkeypatch, ambiente, cliente
):
    falso = instalar(monkeypatch, _curadoria())
    falso.fks = {"swipe_ofertas": ("swipe_ads_historico", "oferta_id", "id")}

    def chega_historico(f):  # outra data, mesma oferta descartada, depois da coleta
        f.tabelas["swipe_ads_historico"].append({"oferta_id": "a", "data": "2026-12-09"})

    falso.antes_do_primeiro_delete = chega_historico
    resp = await cliente.post("/lowticket/limpeza/curadoria_descartadas", json={"confirmacao": 4})
    # O histórico novo (fora do backup) sobrevive; o pai 'a' falha por FK e é reportado.
    assert resp.status_code == 500
    detalhe = resp.json()["detail"]
    assert "swipe_ads_historico=2" in detalhe and "swipe_ofertas=0" in detalhe
    assert "continua valendo" in detalhe
    assert {"oferta_id": "a", "data": "2026-12-09"} in falso.tabelas["swipe_ads_historico"]
    assert {r["id"] for r in falso.tabelas["swipe_ofertas"]} == {"a", "b", "c"}


async def test_delete_limitado_por_bytes_da_url(monkeypatch, ambiente, cliente):
    ids = [f"{i:04d}" + "x" * 196 for i in range(300)]  # ids de 200 caracteres
    falso = instalar(monkeypatch, {"rastros": [{"id": i} for i in ids]})
    resp = await cliente.post("/lowticket/limpeza/legado_rastros", json={"confirmacao": 300})
    assert resp.status_code == 200 and resp.json()["apagadas"] == 300
    assert falso.tabelas["rastros"] == []
    assert len(falso.queries_delete) > 300 // dom.BLOCO_DELETE  # dividiu além da quantidade
    assert max(falso.queries_delete) <= 6000


def test_blocos_por_bytes_respeita_limite_e_nao_perde_linha():
    linhas = [{"id": "y" * 200 + str(i)} for i in range(120)]
    blocos = dom.blocos_por_bytes(("id",), linhas, [("select", "id")], 200, max_bytes=3000)
    assert [r for b in blocos for r in b] == linhas
    from urllib.parse import urlencode

    for b in blocos:
        assert len(urlencode([("select", "id"), *dom.filtro_por_chaves(("id",), b)])) <= 3000
