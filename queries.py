"""
Consultas SQL puras do sistema CineExplorer (banco recomendacao_filmes_parte2).

Contém as 5 consultas principais obrigatórias da aplicação — preservando
exatamente os INNER JOIN, LEFT JOIN, COALESCE, GROUP BY, HAVING e subconsultas
aninhadas originais — além das consultas auxiliares para KPIs, filtros,
autocomplete e ficha detalhada de filmes.
"""

from __future__ import annotations

import math
from typing import Any

from db import executar_select, executar_select_um


# =============================================================================
# CONSULTA 1 — CATÁLOGO DE FILMES (INNER JOIN + LEFT JOIN + COALESCE)
# =============================================================================

SQL_CATALOGO_BASE = """SELECT
    f.id_filme,
    f.titulo,
    f.nota,
    f.quantidade_votos,
    g.nome AS genero,
    COALESCE(pr.nome, 'Produtora nao informada') AS produtora
FROM Filme AS f
INNER JOIN Possui AS po ON f.id_filme = po.id_filme
INNER JOIN Genero AS g ON po.id_genero = g.id_genero
LEFT JOIN Produzido_por AS pp ON f.id_filme = pp.id_filme
LEFT JOIN Produtora AS pr ON pp.id_produtora = pr.id_produtora"""

SQL_CATALOGO_ORDER = """ORDER BY f.quantidade_votos DESC, f.nota DESC, f.titulo ASC,
         f.id_filme, g.id_genero, pr.id_produtora"""


def consultar_catalogo(
    busca: str | None = None,
    genero: str | None = None,
    sem_produtora: bool = False,
    pagina: int = 1,
    por_pagina: int = 20,
) -> dict[str, Any]:
    """
    Executa a Consulta 1 (Catálogo Geral de Filmes) com filtros opcionais.

    Como o JOIN gera uma linha por combinação (filme, gênero, produtora),
    as linhas são agrupadas em Python por id_filme preservando a ordenação
    original do SQL e retornando listas únicas de gêneros e produtoras.
    """
    condicoes: list[str] = []
    parametros: list[Any] = []

    if busca and busca.strip():
        termo = f"%{busca.strip()}%"
        condicoes.append("(f.titulo LIKE %s OR f.titulo_original LIKE %s)")
        parametros.extend([termo, termo])

    if genero and genero.strip():
        # Mantém todos os gêneros do filme no resultado enquanto filtra apenas filmes que possuem o gênero escolhido
        condicoes.append(
            "EXISTS (\n"
            "    SELECT 1\n"
            "    FROM Possui AS po_f\n"
            "    INNER JOIN Genero AS g_f ON po_f.id_genero = g_f.id_genero\n"
            "    WHERE po_f.id_filme = f.id_filme\n"
            "      AND g_f.nome = %s\n"
            ")"
        )
        parametros.append(genero.strip())

    if sem_produtora:
        condicoes.append("pp.id_filme IS NULL")

    if condicoes:
        clausula_where = "\nWHERE " + "\n  AND ".join(condicoes)
        sql = f"{SQL_CATALOGO_BASE}{clausula_where}\n{SQL_CATALOGO_ORDER};"
    else:
        sql = f"{SQL_CATALOGO_BASE}\n{SQL_CATALOGO_ORDER};"

    linhas = executar_select(sql, parametros)

    # Agrupamento em Python por id_filme (mantendo a ordem exata retornada pelo ORDER BY)
    filmes_agrupados: dict[int, dict[str, Any]] = {}
    for linha in linhas:
        id_filme = linha["id_filme"]
        if id_filme not in filmes_agrupados:
            nota = linha["nota"]
            filmes_agrupados[id_filme] = {
                "id_filme": id_filme,
                "titulo": linha["titulo"],
                "nota": round(float(nota), 2) if nota is not None else None,
                "quantidade_votos": linha["quantidade_votos"],
                "generos": [],
                "produtoras": [],
            }

        filme_atual = filmes_agrupados[id_filme]
        nome_genero = linha["genero"]
        nome_produtora = linha["produtora"]

        if nome_genero and nome_genero not in filme_atual["generos"]:
            filme_atual["generos"].append(nome_genero)

        if nome_produtora and nome_produtora not in filme_atual["produtoras"]:
            filme_atual["produtoras"].append(nome_produtora)

    lista_filmes = list(filmes_agrupados.values())
    total_filmes = len(lista_filmes)
    total_paginas = max(1, math.ceil(total_filmes / por_pagina))
    pagina_segura = min(max(1, pagina), total_paginas)

    inicio = (pagina_segura - 1) * por_pagina
    fim = inicio + por_pagina

    return {
        "itens": lista_filmes[inicio:fim],
        "pagina": pagina_segura,
        "por_pagina": por_pagina,
        "total_filmes": total_filmes,
        "total_paginas": total_paginas,
        "total_linhas_join": len(linhas),
        "sql": sql,
    }


# =============================================================================
# CONSULTA 2 — ELENCO PRINCIPAL POR GÊNERO
# =============================================================================

SQL_ELENCO_POR_GENERO = """SELECT
    p.id_pessoa,
    p.nome AS ator_atriz,
    a.personagem,
    a.ordem AS ordem_elenco,
    f.id_filme,
    f.titulo AS filme,
    f.data_lancamento,
    f.nota,
    p.popularidade
FROM Pessoa AS p
INNER JOIN Atua AS a ON p.id_pessoa = a.id_pessoa
INNER JOIN Filme AS f ON a.id_filme = f.id_filme
INNER JOIN Possui AS po ON f.id_filme = po.id_filme
INNER JOIN Genero AS g ON po.id_genero = g.id_genero
WHERE g.nome = %s
  AND a.ordem <= %s
ORDER BY p.popularidade DESC, f.nota DESC, p.id_pessoa, f.id_filme
LIMIT %s;"""


def consultar_elenco_por_genero(
    genero: str = "Aventura",
    max_ordem: int = 3,
    limite: int = 50,
) -> dict[str, Any]:
    """Executa a Consulta 2 (Elenco Principal por Gênero)."""
    linhas = executar_select(SQL_ELENCO_POR_GENERO, (genero, max_ordem, limite))
    for item in linhas:
        if item["nota"] is not None:
            item["nota"] = round(float(item["nota"]), 2)
        if item["popularidade"] is not None:
            item["popularidade"] = round(float(item["popularidade"]), 2)

    return {
        "itens": linhas,
        "total": len(linhas),
        "filtros": {
            "genero": genero,
            "max_ordem": max_ordem,
            "limite": limite,
        },
        "sql": SQL_ELENCO_POR_GENERO,
    }


# =============================================================================
# CONSULTA 3 — ESTATÍSTICAS POR GÊNERO (GROUP BY + HAVING)
# =============================================================================

SQL_ESTATISTICAS_GENEROS = """SELECT
    g.id_genero,
    g.nome AS genero,
    COUNT(f.id_filme) AS total_filmes,
    ROUND(AVG(f.nota), 2) AS media_nota,
    MAX(f.nota) AS maior_nota,
    SUM(f.quantidade_votos) AS total_votos
FROM Genero AS g
INNER JOIN Possui AS po ON g.id_genero = po.id_genero
INNER JOIN Filme AS f ON po.id_filme = f.id_filme
GROUP BY g.id_genero, g.nome
HAVING COUNT(f.id_filme) >= %s
ORDER BY media_nota DESC, g.nome ASC;"""


def consultar_estatisticas_generos(min_filmes: int = 50) -> dict[str, Any]:
    """Executa a Consulta 3 (Estatísticas Agregadas por Gênero)."""
    linhas = executar_select(SQL_ESTATISTICAS_GENEROS, (min_filmes,))
    for item in linhas:
        if item["media_nota"] is not None:
            item["media_nota"] = round(float(item["media_nota"]), 2)
        if item["maior_nota"] is not None:
            item["maior_nota"] = round(float(item["maior_nota"]), 2)

    return {
        "itens": linhas,
        "total": len(linhas),
        "filtros": {"min_filmes": min_filmes},
        "sql": SQL_ESTATISTICAS_GENEROS,
    }


# =============================================================================
# CONSULTA 4 — PRODUTORAS DE ELITE (SUBCONSULTA DA MÉDIA GLOBAL)
# =============================================================================

SQL_PRODUTORAS_ELITE = """SELECT
    pr.id_produtora,
    pr.nome AS produtora,
    pr.pais_origem,
    COUNT(f.id_filme) AS qtd_filmes,
    ROUND(AVG(f.nota), 2) AS media_produtora
FROM Produtora AS pr
INNER JOIN Produzido_por AS pp ON pr.id_produtora = pp.id_produtora
INNER JOIN Filme AS f ON pp.id_filme = f.id_filme
WHERE (%s IS NULL OR pr.pais_origem = %s)
GROUP BY pr.id_produtora, pr.nome, pr.pais_origem
HAVING COUNT(f.id_filme) >= %s
   AND AVG(f.nota) > (SELECT AVG(nota) FROM Filme)
ORDER BY media_produtora DESC, qtd_filmes DESC, pr.id_produtora
LIMIT %s;"""

SQL_MEDIA_GLOBAL = "SELECT ROUND(AVG(nota), 2) AS media_global FROM Filme;"


def consultar_produtoras_elite(
    min_filmes: int = 10,
    pais: str | None = None,
    limite: int = 20,
) -> dict[str, Any]:
    """Executa a Consulta 4 (Produtoras de Elite) e obtém a média global de referência."""
    pais_normalizado = pais.strip().upper() if pais and pais.strip() else None

    linhas = executar_select(
        SQL_PRODUTORAS_ELITE,
        (pais_normalizado, pais_normalizado, min_filmes, limite),
    )
    for item in linhas:
        if item["media_produtora"] is not None:
            item["media_produtora"] = round(float(item["media_produtora"]), 2)

    media_row = executar_select_um(SQL_MEDIA_GLOBAL)
    media_global = (
        round(float(media_row["media_global"]), 2)
        if media_row and media_row["media_global"] is not None
        else 0.0
    )

    return {
        "itens": linhas,
        "total": len(linhas),
        "media_global": media_global,
        "filtros": {
            "min_filmes": min_filmes,
            "pais": pais_normalizado,
            "limite": limite,
        },
        "sql": SQL_PRODUTORAS_ELITE,
    }


# =============================================================================
# CONSULTA 5 — RECOMENDADOR POR SIMILARIDADE TEMÁTICA (SUBCONSULTA IN)
# =============================================================================

SQL_SIMILARES = """SELECT
    f.id_filme,
    f.titulo,
    f.nota,
    f.data_lancamento,
    COUNT(aa.id_palavra_chave) AS palavras_em_comum
FROM Filme AS f
INNER JOIN Associado_a AS aa ON f.id_filme = aa.id_filme
WHERE aa.id_palavra_chave IN (
    SELECT id_palavra_chave
    FROM Associado_a
    WHERE id_filme = %s
)
  AND f.id_filme <> %s
GROUP BY f.id_filme, f.titulo, f.nota, f.data_lancamento
ORDER BY palavras_em_comum DESC, f.nota DESC, f.id_filme
LIMIT %s;"""

SQL_FILME_REFERENCIA = """SELECT
    id_filme,
    titulo,
    titulo_original,
    sinopse,
    data_lancamento,
    duracao,
    nota,
    quantidade_votos
FROM Filme
WHERE id_filme = %s;"""

SQL_PALAVRAS_CHAVE_FILME = """SELECT
    pc.id_palavra_chave,
    pc.nome
FROM Palavra_chave AS pc
INNER JOIN Associado_a AS aa ON pc.id_palavra_chave = aa.id_palavra_chave
WHERE aa.id_filme = %s
ORDER BY pc.nome ASC;"""


def consultar_filmes_similares(
    id_filme: int = 27205,
    limite: int = 12,
) -> dict[str, Any] | None:
    """
    Executa a Consulta 5 (Recomendador por Similaridade Temática).

    Retorna os dados do filme de referência com suas palavras-chave e os filmes
    recomendados enriquecidos com a lista exata de palavras-chave compartilhadas.
    """
    filme_ref = executar_select_um(SQL_FILME_REFERENCIA, (id_filme,))
    if filme_ref is None:
        return None

    if filme_ref["nota"] is not None:
        filme_ref["nota"] = round(float(filme_ref["nota"]), 2)

    palavras_ref = executar_select(SQL_PALAVRAS_CHAVE_FILME, (id_filme,))
    filme_ref["palavras_chave"] = [p["nome"] for p in palavras_ref]

    similares = executar_select(SQL_SIMILARES, (id_filme, id_filme, limite))

    # Busca quais palavras-chave específicas cada filme recomendado compartilha com o filme de referência
    compartilhadas_por_filme: dict[int, list[str]] = {}
    if similares:
        ids_similares = [item["id_filme"] for item in similares]
        placeholders = ", ".join(["%s"] * len(ids_similares))
        sql_compartilhadas = f"""SELECT
    aa.id_filme,
    pc.nome AS palavra_chave
FROM Associado_a AS aa
INNER JOIN Palavra_chave AS pc ON aa.id_palavra_chave = pc.id_palavra_chave
WHERE aa.id_filme IN ({placeholders})
  AND aa.id_palavra_chave IN (
      SELECT id_palavra_chave
      FROM Associado_a
      WHERE id_filme = %s
  )
ORDER BY aa.id_filme ASC, pc.nome ASC;"""

        linhas_comp = executar_select(sql_compartilhadas, (*ids_similares, id_filme))
        for linha in linhas_comp:
            compartilhadas_por_filme.setdefault(linha["id_filme"], []).append(
                linha["palavra_chave"]
            )

    for item in similares:
        if item["nota"] is not None:
            item["nota"] = round(float(item["nota"]), 2)
        item["palavras_compartilhadas"] = compartilhadas_por_filme.get(
            item["id_filme"], []
        )

    return {
        "filme_referencia": filme_ref,
        "similares": similares,
        "total": len(similares),
        "sql": SQL_SIMILARES,
    }


# =============================================================================
# CONSULTAS AUXILIARES (KPIs, FILTROS, AUTOCOMPLETE E DETALHES DO FILME)
# =============================================================================

SQL_RESUMO = """SELECT
    (SELECT COUNT(*) FROM Filme) AS total_filmes,
    (SELECT COUNT(*) FROM Pessoa) AS total_pessoas,
    (SELECT COUNT(*) FROM Produtora) AS total_produtoras,
    (SELECT COUNT(*) FROM Genero) AS total_generos,
    (SELECT COUNT(*) FROM Palavra_chave) AS total_palavras_chave,
    (SELECT ROUND(AVG(nota), 2) FROM Filme) AS media_nota_global;"""


def consultar_resumo() -> dict[str, Any]:
    """Retorna os indicadores gerais do banco para os KPIs do cabeçalho."""
    resumo = executar_select_um(SQL_RESUMO) or {}
    if resumo.get("media_nota_global") is not None:
        resumo["media_nota_global"] = round(float(resumo["media_nota_global"]), 2)
    return resumo


def consultar_filtros() -> dict[str, Any]:
    """Retorna listas ordenadas de gêneros e países de origem das produtoras."""
    generos = executar_select(
        "SELECT id_genero, nome FROM Genero ORDER BY nome ASC;"
    )
    paises = executar_select(
        "SELECT DISTINCT pais_origem FROM Produtora "
        "WHERE pais_origem IS NOT NULL AND pais_origem <> '' "
        "ORDER BY pais_origem ASC;"
    )
    return {
        "generos": [g["nome"] for g in generos],
        "paises": [p["pais_origem"] for p in paises],
    }


def buscar_filmes_rapido(termo: str, limite: int = 15) -> list[dict[str, Any]]:
    """Busca rápida por título ou título original para o autocomplete do recomendador."""
    termo_limpo = termo.strip()
    if not termo_limpo:
        return []

    like_qualquer = f"%{termo_limpo}%"
    like_prefixo = f"{termo_limpo}%"

    sql = """SELECT
    id_filme,
    titulo,
    titulo_original,
    data_lancamento,
    nota
FROM Filme
WHERE titulo LIKE %s OR titulo_original LIKE %s
ORDER BY
    CASE
        WHEN titulo LIKE %s OR titulo_original LIKE %s THEN 0
        ELSE 1
    END ASC,
    quantidade_votos DESC,
    nota DESC
LIMIT %s;"""

    linhas = executar_select(
        sql,
        (like_qualquer, like_qualquer, like_prefixo, like_prefixo, limite),
    )
    for item in linhas:
        if item["nota"] is not None:
            item["nota"] = round(float(item["nota"]), 2)
    return linhas


def consultar_detalhes_filme(id_filme: int) -> dict[str, Any] | None:
    """Retorna ficha completa de um filme (metadados, gêneros, produtoras, top 10 elenco e palavras-chave)."""
    sql_filme = """SELECT
    id_filme,
    idioma_original,
    titulo,
    titulo_original,
    sinopse,
    data_lancamento,
    duracao,
    nota,
    quantidade_votos
FROM Filme
WHERE id_filme = %s;"""

    filme = executar_select_um(sql_filme, (id_filme,))
    if filme is None:
        return None

    if filme["nota"] is not None:
        filme["nota"] = round(float(filme["nota"]), 2)

    generos = executar_select(
        """SELECT g.id_genero, g.nome
        FROM Genero AS g
        INNER JOIN Possui AS po ON g.id_genero = po.id_genero
        WHERE po.id_filme = %s
        ORDER BY g.nome ASC;""",
        (id_filme,),
    )

    produtoras = executar_select(
        """SELECT pr.id_produtora, pr.nome, pr.pais_origem
        FROM Produtora AS pr
        INNER JOIN Produzido_por AS pp ON pr.id_produtora = pp.id_produtora
        WHERE pp.id_filme = %s
        ORDER BY pr.nome ASC;""",
        (id_filme,),
    )

    elenco = executar_select(
        """SELECT
            p.id_pessoa,
            p.nome AS ator_atriz,
            a.personagem,
            a.ordem,
            p.popularidade
        FROM Pessoa AS p
        INNER JOIN Atua AS a ON p.id_pessoa = a.id_pessoa
        WHERE a.id_filme = %s
        ORDER BY a.ordem ASC, p.popularidade DESC
        LIMIT 10;""",
        (id_filme,),
    )
    for membro in elenco:
        if membro["popularidade"] is not None:
            membro["popularidade"] = round(float(membro["popularidade"]), 2)

    palavras_chave = executar_select(SQL_PALAVRAS_CHAVE_FILME, (id_filme,))

    filme["generos"] = [g["nome"] for g in generos]
    filme['generos_detalhes'] = generos
    filme["produtoras"] = produtoras
    filme["elenco"] = elenco
    filme["palavras_chave"] = [pc["nome"] for pc in palavras_chave]
    return filme
