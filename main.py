from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from backend import discovery, queries
from backend.db import ErroBancoDados
from backend.media import enriquecer, imagem_disponivel

app = FastAPI(
    title="Queryboxd",
    version="2.0.0",
)

FRONTEND_DIR = Path(__file__).resolve().parent / "frontend"


@app.exception_handler(ErroBancoDados)
async def tratar_erro_banco(_request: Request, exc: ErroBancoDados) -> JSONResponse:
    return JSONResponse(
        status_code=503,
        content={
            "erro": "banco_indisponivel",
            "detail": "Não foi possível acessar o catálogo. Confira se o MySQL está iniciado e tente novamente.",
        },
    )


def receber_filtros(
    busca: str = Query(default="", max_length=120),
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
    clima: str = Query(default="", pattern="^(|leve|intenso|emocionante)$"),
    exposicao: str = Query(default="", pattern="^(|conhecidos|descobertas)$"),
) -> discovery.Filtros:
    if ano_min and ano_max and ano_min > ano_max:
        raise HTTPException(
            status_code=422,
            detail="O ano inicial deve ser menor ou igual ao ano final.",
        )
    return discovery.Filtros(
        busca,
        generos,
        atores,
        produtoras,
        ano_min,
        ano_max,
        duracao_max,
        nota_min,
        votos_min,
        sem_produtora,
        ids,
        clima,
        exposicao,
    )


@app.get("/api/resumo")
def obter_resumo() -> dict[str, Any]:
    return queries.consultar_resumo()


@app.get("/api/descoberta")
def descobrir_filmes(
    filtros: discovery.Filtros = Depends(receber_filtros),
    semente: int = Query(default=0, ge=0, le=2147483647),
):
    return discovery.recomendar(filtros, semente)


@app.get("/api/destaque")
def destaque_diario():
    dia = datetime.now(timezone(timedelta(hours=-3))).date()
    data = discovery.catalogo(
        discovery.Filtros(votos_min=1000, nota_min=6),
        tamanho=1,
        ordem="surpresa",
        semente=int(dia.strftime("%Y%m%d")),
    )
    return {"filme": data["itens"][0] if data["itens"] else None, "dia": dia.isoformat()}


@app.get("/api/filtros")
def obter_filtros(
    filtros: discovery.Filtros = Depends(receber_filtros),
    ator_busca: str = Query(default="", max_length=100),
    produtora_busca: str = Query(default="", max_length=100),
):
    return discovery.facetas(filtros, ator_busca, produtora_busca)


@app.get("/api/escolher")
def escolher_filme(
    filtros: discovery.Filtros = Depends(receber_filtros),
    excluir: list[int] = Query(default=[], max_length=300),
):
    return {"filme": discovery.escolher(filtros, excluir)}


@app.get("/media/{tipo}/{id_filme}", include_in_schema=False)
def imagem_filme(tipo: str, id_filme: int):
    if tipo not in ("poster", "backdrop") or id_filme < 1:
        raise HTTPException(status_code=404)
    path, url = imagem_disponivel(id_filme, tipo)
    if path:
        return FileResponse(
            path,
            media_type="image/jpeg",
            headers={"Cache-Control": "public, max-age=604800"},
        )
    if url:
        return RedirectResponse(url, status_code=307, headers={"Cache-Control": "no-store"})
    return FileResponse(
        FRONTEND_DIR / "assets" / "poster-placeholder.svg",
        media_type="image/svg+xml",
        headers={"Cache-Control": "public, max-age=60"},
    )


@app.get("/api/filmes/busca")
def buscar_filmes(
    q: str = Query(default="", max_length=120),
    limite: int = Query(default=15, ge=1, le=50),
) -> dict[str, Any]:
    itens = [enriquecer(item) for item in queries.buscar_filmes_rapido(termo=q, limite=limite)]
    return {"itens": itens, "total": len(itens)}


@app.get("/api/filmes/{id_filme}")
def obter_detalhes_filme(id_filme: int) -> dict[str, Any]:
    detalhes = queries.consultar_detalhes_filme(id_filme)
    if detalhes is None:
        raise HTTPException(status_code=404, detail=f"Filme com id_filme={id_filme} não encontrado.")
    return enriquecer(detalhes)


@app.get("/api/catalogo")
def obter_catalogo(
    filtros: discovery.Filtros = Depends(receber_filtros),
    pagina: int = Query(default=1, ge=1),
    por_pagina: int = Query(default=24, ge=1, le=60),
    ordem: str = Query(default="votos", pattern="^(votos|nota|recentes|antigos|titulo|surpresa)$"),
    semente: int = Query(default=0, ge=0, le=2147483647),
) -> dict[str, Any]:
    return discovery.catalogo(filtros, pagina, por_pagina, ordem, semente)


@app.get("/api/elenco")
def obter_elenco(
    genero: str = Query(default="Aventura", min_length=1, max_length=80),
    max_ordem: int = Query(default=3, ge=0, le=50),
    limite: int = Query(default=50, ge=1, le=200),
) -> dict[str, Any]:
    return queries.consultar_elenco_por_genero(genero=genero, max_ordem=max_ordem, limite=limite)


@app.get("/api/generos")
def obter_estatisticas_generos(
    min_filmes: int = Query(default=50, ge=1, le=1000),
) -> dict[str, Any]:
    return queries.consultar_estatisticas_generos(min_filmes=min_filmes)


@app.get("/api/produtoras")
def obter_produtoras_elite(
    min_filmes: int = Query(default=10, ge=1, le=500),
    pais: str | None = Query(default=None, max_length=10),
    limite: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    return queries.consultar_produtoras_elite(min_filmes=min_filmes, pais=pais, limite=limite)


@app.get("/api/similares/{id_filme}")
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
    resultado["similares"] = [enriquecer(item) for item in resultado["similares"]]
    return resultado


@app.get("/api/recomendacoes/{id_filme}")
def recomendacoes(
    id_filme: int,
    pagina: int = Query(1, ge=1),
    por_pagina: int = Query(24, ge=1, le=60),
):
    resultado = discovery.conexoes(id_filme, pagina, por_pagina)
    if resultado is None:
        raise HTTPException(404, "Filme não encontrado.")
    return resultado


FRONTEND_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="static")
