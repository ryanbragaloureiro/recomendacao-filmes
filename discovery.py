"""Descoberta e filtros facetados; todas as condições referem-se ao MESMO filme.

OR entre valores da mesma faceta; AND entre facetas. As opções de uma faceta
ignoram somente sua própria seleção, como em um catálogo de produtos.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from db import executar_select, executar_select_um
from media import enriquecer
from queries import SQL_CATALOGO_BASE


@dataclass
class Filtros:
    busca: str = ''
    generos: list[int] = field(default_factory=list)
    atores: list[int] = field(default_factory=list)
    produtoras: list[int] = field(default_factory=list)
    ano_min: int | None = None
    ano_max: int | None = None
    duracao_max: int | None = None
    nota_min: float | None = None
    votos_min: int = 0
    sem_produtora: bool = False
    ids: list[int] = field(default_factory=list)
    clima: str = ''
    exposicao: str = ''


def condicoes(f: Filtros, ignorar: str = '') -> tuple[str, list[Any]]:
    clauses, params = ['1=1'], []
    if f.busca.strip():
        literal = f.busca.strip().replace('!', '!!').replace('%', '!%').replace('_', '!_')
        clauses.append("(f.titulo LIKE %s ESCAPE '!' OR f.titulo_original LIKE %s ESCAPE '!')")
        params.extend([f'%{literal}%'] * 2)
    climas = {
        'leve': ['Comédia', 'Animação'],
        'intenso': ['Ação', 'Thriller', 'Mistério', 'Terror'],
        'emocionante': ['Drama', 'Romance'],
    }
    if f.clima in climas:
        names = climas[f.clima]
        clauses.append('EXISTS (SELECT 1 FROM Possui pc JOIN Genero gc ON gc.id_genero=pc.id_genero '
                       'WHERE pc.id_filme=f.id_filme AND gc.nome IN (' + ','.join(['%s'] * len(names)) + '))')
        params.extend(names)
    if f.exposicao == 'conhecidos':
        clauses.append('f.quantidade_votos >= 10000')
    elif f.exposicao == 'descobertas':
        clauses.append('f.quantidade_votos BETWEEN 1 AND 1000')
    for name, table, column in [('generos', 'Possui', 'id_genero'),
                                 ('atores', 'Atua', 'id_pessoa'),
                                 ('produtoras', 'Produzido_por', 'id_produtora')]:
        values = getattr(f, name)
        if values and name != ignorar:
            marks = ','.join(['%s'] * len(values))
            clauses.append(f'EXISTS (SELECT 1 FROM {table} fx WHERE fx.id_filme=f.id_filme AND fx.{column} IN ({marks}))')
            params.extend(values)
    if f.ano_min:
        clauses.append('f.data_lancamento >= %s')
        params.append(f'{f.ano_min:04d}-01-01')
    if f.ano_max:
        clauses.append('f.data_lancamento <= %s')
        params.append(f'{f.ano_max:04d}-12-31')
    if f.duracao_max:
        clauses.append('f.duracao > 0 AND f.duracao <= %s')
        params.append(f.duracao_max)
    if f.nota_min is not None:
        clauses.append('f.nota >= %s')
        params.append(f.nota_min)
    if f.votos_min:
        clauses.append('f.quantidade_votos >= %s')
        params.append(f.votos_min)
    if f.sem_produtora:
        clauses.append('NOT EXISTS (SELECT 1 FROM Produzido_por fx WHERE fx.id_filme=f.id_filme)')
    if f.ids:
        clauses.append('f.id_filme IN (' + ','.join(['%s'] * len(f.ids)) + ')')
        params.extend(f.ids)
    return ' AND '.join(clauses), params


ORDENS = {
    'votos': 'f.quantidade_votos DESC, f.nota DESC, f.titulo ASC, f.id_filme',
    'nota': 'f.nota DESC, f.quantidade_votos DESC, f.id_filme',
    'recentes': 'f.data_lancamento DESC, f.id_filme',
    'antigos': 'f.data_lancamento IS NULL, f.data_lancamento ASC, f.id_filme',
    'titulo': 'f.titulo ASC, f.id_filme',
}


def conexoes(id_filme: int, pagina: int = 1, tamanho: int = 24) -> dict | None:
    """Consulta 5 ampliada: temas ou duas dimensões em comum, sem corte global."""
    referencia = executar_select_um('SELECT id_filme, titulo FROM Filme WHERE id_filme=%s', [id_filme])
    if not referencia:
        return None
    partes = []
    for tabela, coluna, tipo in [('Associado_a', 'id_palavra_chave', 'palavras'),
                                 ('Possui', 'id_genero', 'generos'),
                                 ('Atua', 'id_pessoa', 'atores'),
                                 ('Produzido_por', 'id_produtora', 'produtoras')]:
        partes.append(f"SELECT c.id_filme, '{tipo}' tipo, COUNT(*) quantidade "
                      f'FROM {tabela} r JOIN {tabela} c ON r.{coluna}=c.{coluna} '
                      'WHERE r.id_filme=%s AND c.id_filme<>%s GROUP BY c.id_filme')
    sinais = ' UNION ALL '.join(partes)
    conexoes_sql = """(
        SELECT id_filme,
          SUM(CASE WHEN tipo='palavras' THEN quantidade ELSE 0 END) palavras,
          SUM(CASE WHEN tipo='generos' THEN quantidade ELSE 0 END) generos,
          SUM(CASE WHEN tipo='atores' THEN quantidade ELSE 0 END) atores,
          SUM(CASE WHEN tipo='produtoras' THEN quantidade ELSE 0 END) produtoras,
          COUNT(*) dimensoes
        FROM (""" + sinais + """) sinais GROUP BY id_filme
        HAVING palavras>0 OR dimensoes>=2
    ) conexoes """
    params = [id_filme, id_filme] * 4
    total = executar_select_um('SELECT COUNT(*) total FROM ' + conexoes_sql, params)['total']
    rows = executar_select("""SELECT c.*,
        ROUND(5*LEAST(c.palavras,5)+2*LEAST(c.generos,3)+2*LEAST(c.atores,5)
              +LEAST(c.produtoras,3),2) afinidade
        FROM """ + conexoes_sql.replace(') conexoes ', ') c ') + """JOIN Filme f ON f.id_filme=c.id_filme
        ORDER BY afinidade DESC, c.palavras DESC, f.quantidade_votos DESC, f.nota DESC, c.id_filme
        LIMIT %s OFFSET %s""", params + [tamanho, (pagina-1)*tamanho])
    ids = [r['id_filme'] for r in rows]
    filmes = {m['id_filme']: m for m in catalogo(Filtros(ids=ids), tamanho=len(ids))['itens']} if ids else {}
    itens = [{**filmes[r['id_filme']], 'conexoes': r} for r in rows]
    return {'referencia': referencia, 'itens': itens, 'pagina': pagina,
            'total_filmes': total, 'tem_mais': pagina*tamanho<total}


def catalogo(f: Filtros, pagina: int = 1, tamanho: int = 24,
             ordem: str = 'votos', semente: int = 0) -> dict:
    where, params = condicoes(f)
    total = executar_select_um('SELECT COUNT(*) total FROM Filme f WHERE ' + where, params)['total']
    order = ORDENS.get(ordem, ORDENS['votos'])
    order_params = []
    if ordem == 'surpresa':
        # Uma ordem pseudoaleatória estável evita repetição entre páginas.
        order = 'CRC32(CONCAT(f.id_filme, %s)), f.id_filme'
        order_params = [str(semente)]
    ids = executar_select(f'SELECT f.id_filme FROM Filme f WHERE {where} ORDER BY {order} LIMIT %s OFFSET %s',
                         params + order_params + [tamanho, (pagina - 1) * tamanho])
    ids = [r['id_filme'] for r in ids]
    items = []
    if ids:
        marks = ','.join(['%s'] * len(ids))
        # Consulta 1 preservada, agora executada somente para os IDs da página.
        rows = executar_select(SQL_CATALOGO_BASE + f' WHERE f.id_filme IN ({marks}) ORDER BY g.id_genero, pr.id_produtora', ids)
        meta = executar_select(f'SELECT id_filme, titulo_original, data_lancamento, duracao, sinopse, idioma_original FROM Filme WHERE id_filme IN ({marks})', ids)
        grouped = {r['id_filme']: {**r, 'generos': [], 'produtoras': []} for r in meta}
        for row in rows:
            movie = grouped[row['id_filme']]
            movie.update({k: row[k] for k in ['titulo', 'nota', 'quantidade_votos']})
            for source, target in [('genero', 'generos'), ('produtora', 'produtoras')]:
                if row[source] not in movie[target]:
                    movie[target].append(row[source])
        items = [enriquecer(grouped[i]) for i in ids]
    return {'itens': items, 'pagina': pagina, 'por_pagina': tamanho,
            'total_filmes': total, 'tem_mais': pagina * tamanho < total,
            'total_paginas': (total + tamanho - 1) // tamanho}


def facetas(f: Filtros, ator_busca: str = '', produtora_busca: str = '') -> dict:
    result = {}
    specs = [('generos', 'Possui x ON x.id_filme=f.id_filme JOIN Genero e ON x.id_genero=e.id_genero', 'e.id_genero', '', 100),
             ('atores', 'Atua x ON x.id_filme=f.id_filme JOIN Pessoa e ON x.id_pessoa=e.id_pessoa', 'e.id_pessoa', ator_busca, 50),
             ('produtoras', 'Produzido_por x ON x.id_filme=f.id_filme JOIN Produtora e ON x.id_produtora=e.id_produtora', 'e.id_produtora', produtora_busca, 40)]
    for name, joins, id_column, search, limit in specs:
        where, params = condicoes(f, ignorar=name)
        if search.strip():
            where += ' AND e.nome LIKE %s'
            params.append('%' + search.strip() + '%')
        order = 'quantidade DESC, e.nome ASC'
        if getattr(f, name) and not search.strip():
            selected = getattr(f, name)
            marks = ','.join(['%s'] * len(selected))
            order = f'CASE WHEN {id_column} IN ({marks}) THEN 0 ELSE 1 END, ' + order
            order_params = selected
        else:
            order_params = []
        query = f'''SELECT {id_column} id, e.nome nome, COUNT(DISTINCT f.id_filme) quantidade
            FROM Filme f JOIN {joins}
            WHERE {where}
            GROUP BY {id_column}, e.nome
            ORDER BY {order} LIMIT %s'''
        result[name] = executar_select(query, params + order_params + [limit])
    where, params = condicoes(f)
    result['total_filmes'] = executar_select_um('SELECT COUNT(*) total FROM Filme f WHERE ' + where, params)['total']
    result['limites'] = executar_select_um('SELECT CAST(YEAR(MIN(data_lancamento)) AS UNSIGNED) ano_min, CAST(YEAR(MAX(data_lancamento)) AS UNSIGNED) ano_max FROM Filme')
    return result


def escolher(f: Filtros, excluir: list[int]) -> dict | None:
    where, params = condicoes(f)
    if excluir:
        where += ' AND f.id_filme NOT IN (' + ','.join(['%s'] * len(excluir)) + ')'
        params += excluir
    row = executar_select_um('SELECT f.id_filme FROM Filme f WHERE ' + where + ' ORDER BY RAND() LIMIT 1', params)
    if not row:
        return None
    return catalogo(Filtros(ids=[row['id_filme']]), tamanho=1)['itens'][0]


def recomendar(f: Filtros, semente: int) -> dict:
    """Seleção independente do Explorar, com até 30 filmes sem repetições.

    Resultados numerosos são amostrados em ordem pseudoaleatória estável na
    execução. Todos os critérios continuam sendo aplicados ao mesmo filme.
    """
    where, params = condicoes(f)
    total = executar_select_um('SELECT COUNT(*) total FROM Filme f WHERE ' + where, params)['total']
    aberto = not any([f.busca, f.generos, f.atores, f.produtoras, f.ano_min, f.ano_max,
                      f.duracao_max, f.nota_min, f.votos_min, f.sem_produtora, f.ids,
                      f.clima, f.exposicao])
    sorteio = aberto or total > 30
    data = catalogo(f, tamanho=30, ordem='surpresa' if sorteio else 'votos', semente=semente)
    return {'itens': data['itens'], 'quantidade': len(data['itens']), 'randomizado': sorteio}
