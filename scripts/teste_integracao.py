"""Verificações somente leitura contra o MySQL real do trabalho."""
import sys
sys.stdout.reconfigure(encoding='utf-8')
import time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fastapi.testclient import TestClient
from main import app
from db import executar_select, executar_select_um

client = TestClient(app)
checks = 0

def get(path):
    start=time.monotonic()
    response=client.get(path)
    assert response.status_code == 200, (path,response.status_code,response.text[:300])
    print(f'OK {path} ({time.monotonic()-start:.2f}s)',flush=True)
    return response.json()

def check(condition,label):
    global checks
    assert condition,label
    checks+=1
    print('  PASS',label,flush=True)

summary=get('/api/resumo')
check(summary['total_filmes']==1995,'1995 filmes no banco existente')
first=get('/api/catalogo?por_pagina=24')
second=get('/api/catalogo?por_pagina=24&pagina=2')
check(len(first['itens'])==24,'24 filmes por página')
check(len({r['id_filme'] for r in first['itens']+second['itens']})==48,'sem cartões duplicados entre páginas')
check(first['itens'][0]['id_filme']==157336,'ordenação por votos preservada')
check(len(first['itens'][0]['generos'])==3 and len(first['itens'][0]['produtoras'])==3,'gêneros e produtoras reunidos em um cartão')
missing=get('/api/catalogo?sem_produtora=true')
check(missing['total_filmes']==9,'LEFT JOIN preserva os nove filmes sem produtora')
check(all('Produtora nao informada' in r['produtoras'] for r in missing['itens']),'mensagem de ausência de produtora')
facets=get('/api/filtros?generos=28&ator_busca=Denzel')
actor=next(a for a in facets['atores'] if a['nome']=='Denzel Washington')
actor_id=actor['id']
actors=get(f'/api/catalogo?generos=28&atores={actor_id}&por_pagina=60')
expected=executar_select_um('''SELECT COUNT(*) n FROM Filme f WHERE EXISTS
 (SELECT 1 FROM Atua a WHERE a.id_filme=f.id_filme AND a.id_pessoa=%s)
 AND EXISTS (SELECT 1 FROM Possui p WHERE p.id_filme=f.id_filme AND p.id_genero=28)''',(actor_id,))['n']
check(actors['total_filmes']==expected==actor['quantidade'],'ator e gênero restringem o mesmo filme')
backwards=get(f'/api/filtros?atores={actor_id}')
actual_genres=executar_select('''SELECT DISTINCT g.id_genero id FROM Genero g JOIN Possui p ON p.id_genero=g.id_genero
 JOIN Atua a ON a.id_filme=p.id_filme WHERE a.id_pessoa=%s''',(actor_id,))
check({r['id'] for r in backwards['generos']}=={r['id'] for r in actual_genres},'gêneros dependem dos filmes do ator')
restricted=get(f'/api/catalogo?atores={actor_id}&duracao_max=120&nota_min=6&ano_min=2000&ano_max=2026')
check(all(0<r['duracao']<=120 and r['nota']>=6 and '2000'<=r['data_lancamento'][:4]<='2026' for r in restricted['itens']),'duração, nota e anos combinados')
multi=get('/api/catalogo?generos=28&generos=12&por_pagina=60')
expected=executar_select_um('SELECT COUNT(DISTINCT id_filme) n FROM Possui WHERE id_genero IN (28,12)')['n']
check(multi['total_filmes']==expected,'OR dentro da mesma faceta')
detail=get('/api/filmes/27205')
check(bool(detail['sinopse']) and bool(detail['elenco']) and bool(detail['palavras_chave']),'ficha com dados reais')
check(all('id_produtora' in p for p in detail['produtoras']),'produtoras clicáveis por ID')
similar=get('/api/similares/27205')
check(similar['similares'][0]['id_filme']==604 and similar['similares'][0]['palavras_em_comum']==3,'Consulta 5 coincide com a evidência da Parte 3')
check(all(len(r['palavras_compartilhadas'])==r['palavras_em_comum'] and r['id_filme']!=27205 for r in similar['similares']),'motivos da similaridade e exclusão da referência')
check(get('/api/elenco')['itens'][0]['ator_atriz']=='Henry Cavill','Consulta 2 preservada')
genres=get('/api/generos')['itens']
check(genres[0]['genero']=='Guerra' and genres[0]['total_filmes']==62,'Consulta 3 preservada')
studios=get('/api/produtoras')['itens']
check(studios[0]['produtora']=='Tokuma Shoten' and studios[0]['qtd_filmes']==10,'Consulta 4 preservada')
chosen=get(f'/api/escolher?atores={actor_id}&generos=28')['filme']
check(chosen['id_filme'] in {r['id_filme'] for r in actors['itens']},'escolha aleatória respeita filtros')
again=get(f'/api/escolher?atores={actor_id}&generos=28&excluir={chosen["id_filme"]}')['filme']
check(again is None or again['id_filme']!=chosen['id_filme'],'escolha seguinte não repete filme excluído')
shuffle1=get('/api/catalogo?ordem=surpresa&semente=123&por_pagina=24')['itens']
shuffle2=get('/api/catalogo?ordem=surpresa&semente=123&por_pagina=24&pagina=2')['itens']
check(len({r['id_filme'] for r in shuffle1+shuffle2})==48,'ordenação variada estável entre páginas')
check(len(get('/api/catalogo?ids=12&ids=27205')['itens'])==2,'lista pessoal busca somente IDs salvos')
check(get('/api/catalogo?busca=%27%20OR%201%3D1--')['total_filmes']==0,'entrada tratada como texto, não SQL')
check(client.get('/api/catalogo?ano_min=2020&ano_max=2000').status_code==422,'intervalo inválido rejeitado')
check(client.get('/api/catalogo?ordem=DROP%20TABLE').status_code==422,'ordenação limitada às opções permitidas')
check(client.get('/api/filmes/999999999').status_code==404,'filme inexistente retorna 404')
check(client.get('/').status_code==200,'interface servida pela aplicação')
print(f'\n{checks} verificações concluídas contra o MySQL real.',flush=True)
