"""
Ponto de entrada da aplicação CineExplorer (FastAPI).

Expõe a API REST somente leitura em /api/* conectada ao MySQL
(recomendacao_filmes_parte2) e serve o front-end estático na raiz (/)
para execução com um único comando:

    uvicorn main:app --reload
"""

from __future__ import annotations

from pathlib import Path
from datetime import datetime, timezone, timedelta
from typing import Any

from fastapi import FastAPI, HTTPException, Query, Request, Depends
from fastapi.responses import JSONResponse, FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

import queries
import discovery
from media import enriquecer, imagem_disponivel
from db import ErroBancoDados

app = FastAPI(
    title="Queryboxd — Descoberta de filmes",
    description=(
        "API somente leitura em SQL puro conectada ao banco MySQL "
        "recomendacao_filmes_parte2."
    ),
    version="2.0.0",
)

STATIC_DIR = Path(__file__).resolve().parent / "static"


@app.get('/api/recomendacoes/{id_filme}', summary='Conexões por temas, gêneros, elenco e produtoras')
def recomendacoes(id_filme: int, pagina: int = Query(1, ge=1),
                  por_pagina: int = Query(24, ge=1, le=60)):
    resultado = discovery.conexoes(id_filme, pagina, por_pagina)
    if resultado is None:
        raise HTTPException(404, 'Filme não encontrado.')
    return resultado


@app.exception_handler(ErroBancoDados)
async def tratar_erro_banco(_request: Request, exc: ErroBancoDados) -> JSONResponse:
    """Retorna erro HTTP 503 amigável quando o MySQL estiver indisponível ou mal configurado."""
    return JSONResponse(
        status_code=503,
        content={
            "erro": "banco_indisponivel",
            "detail": "Não foi possível acessar o catálogo. Confira se o MySQL está iniciado e tente novamente.",
        },
    )


# =============================================================================
# ENDPOINTS AUXILIARES (KPIs, FILTROS, AUTOCOMPLETE E DETALHES)
# =============================================================================


@app.get("/api/resumo", summary="KPIs gerais do banco de dados")
def obter_resumo() -> dict[str, Any]:
    return queries.consultar_resumo()


def receber_filtros(
    busca: str = Query(default='', max_length=120),
    generos: list[int] = Query(default=[], max_length=30),
    atores: list[int] = Query(default=[], max_length=30),
    produtoras: list[int] = Query(default=[], max_length=30),
    ano_min: int | None = Query(default=None, ge=1870, le=2100),
    ano_max: int | None = Query(default=None, ge=1870, le=2100),
    duracao_max: int | None = Query(default=None, ge=1, le=1000),
    nota_min: float | None = Query(default=None, ge=0, le=10),
    votos_min: int = Query(default=0, ge=0),
    sem_produtora: bool = False,
    ids: list[int] = Query(default=[], max_length=200),
    clima: str = Query(default='', pattern='^(|leve|intenso|emocionante)$'),
    exposicao: str = Query(default='', pattern='^(|conhecidos|descobertas)$'),
) -> discovery.Filtros:
    if ano_min and ano_max and ano_min > ano_max:
        raise HTTPException(status_code=422, detail='O ano inicial deve ser menor ou igual ao ano final.')
    return discovery.Filtros(busca, generos, atores, produtoras, ano_min, ano_max,
                             duracao_max, nota_min, votos_min, sem_produtora, ids, clima, exposicao)


@app.get('/api/descoberta', summary='Recomendações das cinco perguntas, independentes do catálogo')
def descobrir_filmes(filtros: discovery.Filtros = Depends(receber_filtros),
                    semente: int = Query(default=0, ge=0, le=2147483647)):
    return discovery.recomendar(filtros, semente)


@app.get('/api/destaque', summary='Uma recomendação por dia, no horário de Brasília')
def destaque_diario():
    dia = datetime.now(timezone(timedelta(hours=-3))).date()
    data = discovery.catalogo(discovery.Filtros(votos_min=1000, nota_min=6), tamanho=1,
                              ordem='surpresa', semente=int(dia.strftime('%Y%m%d')))
    return {'filme': data['itens'][0] if data['itens'] else None, 'dia': dia.isoformat()}


@app.get('/api/filtros', summary='Filtros dependentes e contagens por filme')
def obter_filtros(filtros: discovery.Filtros = Depends(receber_filtros),
                  ator_busca: str = Query(default='', max_length=100),
                  produtora_busca: str = Query(default='', max_length=100)):
    return discovery.facetas(filtros, ator_busca, produtora_busca)


@app.get('/api/escolher', summary='Uma sugestão que respeita os filtros atuais')
def escolher_filme(filtros: discovery.Filtros = Depends(receber_filtros),
                  excluir: list[int] = Query(default=[], max_length=300)):
    filme = discovery.escolher(filtros, excluir)
    return {'filme': filme}


@app.get('/media/{tipo}/{id_filme}', include_in_schema=False)
def imagem_filme(tipo: str, id_filme: int):
    if tipo not in ('poster', 'backdrop') or id_filme < 1:
        raise HTTPException(status_code=404)
    path, url = imagem_disponivel(id_filme, tipo)
    if path:
        return FileResponse(path, media_type='image/jpeg', headers={'Cache-Control': 'public, max-age=604800'})
    if url:
        return RedirectResponse(url, status_code=307, headers={'Cache-Control': 'no-store'})
    return FileResponse(STATIC_DIR / 'poster-placeholder.svg', media_type='image/svg+xml',
                        headers={'Cache-Control': 'public, max-age=60'})


@app.get("/api/filmes/busca", summary="Busca rápida de filmes para autocomplete")
def buscar_filmes(
    q: str = Query(default="", max_length=120, description="Trecho do título do filme"),
    limite: int = Query(default=15, ge=1, le=50),
) -> dict[str, Any]:
    itens = queries.buscar_filmes_rapido(termo=q, limite=limite)
    itens = [enriquecer(item) for item in itens]
    return {"itens": itens, "total": len(itens)}


@app.get("/api/filmes/{id_filme}", summary="Detalhes completos de um filme")
def obter_detalhes_filme(id_filme: int) -> dict[str, Any]:
    detalhes = queries.consultar_detalhes_filme(id_filme)
    if detalhes is None:
        raise HTTPException(
            status_code=404,
            detail=f"Filme com id_filme={id_filme} não encontrado.",
        )
    return enriquecer(detalhes)


# =============================================================================
# AS 5 CONSULTAS PRINCIPAIS
# =============================================================================


@app.get("/api/catalogo", summary="Consulta 1 — Catálogo geral de filmes")
def obter_catalogo(
    filtros: discovery.Filtros = Depends(receber_filtros),
    pagina: int = Query(default=1, ge=1),
    por_pagina: int = Query(default=24, ge=1, le=60),
    ordem: str = Query(default='votos', pattern='^(votos|nota|recentes|antigos|titulo|surpresa)$'),
    semente: int = Query(default=0, ge=0, le=2147483647),
) -> dict[str, Any]:
    return discovery.catalogo(filtros, pagina, por_pagina, ordem, semente)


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
    resultado['similares'] = [enriquecer(item) for item in resultado['similares']]
    return resultado


# =============================================================================
# FRONT-END ESTÁTICO (MONTADO POR ÚLTIMO PARA NÃO INTERCEPTAR /api/*)
# =============================================================================

STATIC_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
