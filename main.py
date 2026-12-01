"""
Ponto de entrada da aplicação CineExplorer (FastAPI).

Expõe a API REST somente leitura em /api/* conectada ao MySQL
(recomendacao_filmes_parte2) e serve o front-end estático na raiz (/)
para execução com um único comando:

    uvicorn main:app --reload
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

import queries
from db import ErroBancoDados

app = FastAPI(
    title="CineExplorer — Exploração e Recomendação de Filmes",
    description=(
        "API somente leitura em SQL puro conectada ao banco MySQL "
        "recomendacao_filmes_parte2."
    ),
    version="1.0.0",
)

STATIC_DIR = Path(__file__).resolve().parent / "static"


@app.exception_handler(ErroBancoDados)
async def tratar_erro_banco(_request: Request, exc: ErroBancoDados) -> JSONResponse:
    """Retorna erro HTTP 503 amigável quando o MySQL estiver indisponível ou mal configurado."""
    return JSONResponse(
        status_code=503,
        content={
            "erro": "banco_indisponivel",
            "detail": str(exc),
        },
    )


# =============================================================================
# ENDPOINTS AUXILIARES (KPIs, FILTROS, AUTOCOMPLETE E DETALHES)
# =============================================================================


@app.get("/api/resumo", summary="KPIs gerais do banco de dados")
def obter_resumo() -> dict[str, Any]:
    return queries.consultar_resumo()


@app.get("/api/filtros", summary="Gêneros e países disponíveis para filtros")
def obter_filtros() -> dict[str, Any]:
    return queries.consultar_filtros()


@app.get("/api/filmes/busca", summary="Busca rápida de filmes para autocomplete")
def buscar_filmes(
    q: str = Query(default="", max_length=120, description="Trecho do título do filme"),
    limite: int = Query(default=15, ge=1, le=50),
) -> dict[str, Any]:
    itens = queries.buscar_filmes_rapido(termo=q, limite=limite)
    return {"itens": itens, "total": len(itens)}


@app.get("/api/filmes/{id_filme}", summary="Detalhes completos de um filme")
def obter_detalhes_filme(id_filme: int) -> dict[str, Any]:
    detalhes = queries.consultar_detalhes_filme(id_filme)
    if detalhes is None:
        raise HTTPException(
            status_code=404,
            detail=f"Filme com id_filme={id_filme} não encontrado.",
        )
    return detalhes


# =============================================================================
# AS 5 CONSULTAS PRINCIPAIS
# =============================================================================


@app.get("/api/catalogo", summary="Consulta 1 — Catálogo geral de filmes")
def obter_catalogo(
    busca: str | None = Query(default=None, max_length=120),
    genero: str | None = Query(default=None, max_length=80),
    sem_produtora: bool = Query(default=False),
    pagina: int = Query(default=1, ge=1),
    por_pagina: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    return queries.consultar_catalogo(
        busca=busca,
        genero=genero,
        sem_produtora=sem_produtora,
        pagina=pagina,
        por_pagina=por_pagina,
    )


@app.get("/api/elenco", summary="Consulta 2 — Elenco principal por gênero")
def obter_elenco(
    genero: str = Query(default="Aventura", min_length=1, max_length=80),
    max_ordem: int = Query(default=3, ge=0, le=50),
    limite: int = Query(default=50, ge=1, le=200),
) -> dict[str, Any]:
    return queries.consultar_elenco_por_genero(
        genero=genero,
        max_ordem=max_ordem,
        limite=limite,
    )


@app.get("/api/generos", summary="Consulta 3 — Estatísticas por gênero")
def obter_estatisticas_generos(
    min_filmes: int = Query(default=50, ge=1, le=1000),
) -> dict[str, Any]:
    return queries.consultar_estatisticas_generos(min_filmes=min_filmes)


@app.get("/api/produtoras", summary="Consulta 4 — Produtoras de elite")
def obter_produtoras_elite(
    min_filmes: int = Query(default=10, ge=1, le=500),
    pais: str | None = Query(default=None, max_length=10),
    limite: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    return queries.consultar_produtoras_elite(
        min_filmes=min_filmes,
        pais=pais,
        limite=limite,
    )


@app.get(
    "/api/similares/{id_filme}",
    summary="Consulta 5 — Recomendador por similaridade temática",
)
def obter_similares(
    id_filme: int,
    limite: int = Query(default=12, ge=1, le=50),
) -> dict[str, Any]:
    resultado = queries.consultar_filmes_similares(id_filme=id_filme, limite=limite)
    if resultado is None:
        raise HTTPException(
            status_code=404,
            detail=f"Filme de referência com id_filme={id_filme} não encontrado.",
        )
    return resultado


# =============================================================================
# FRONT-END ESTÁTICO (MONTADO POR ÚLTIMO PARA NÃO INTERCEPTAR /api/*)
# =============================================================================

STATIC_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
