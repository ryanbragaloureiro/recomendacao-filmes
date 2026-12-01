"""Integração: recomendações explicáveis e paginação sem corte global."""
import sys
from pathlib import Path
sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from fastapi.testclient import TestClient
from main import app
from db import executar_select
c=TestClient(app)
def get(path):
    r=c.get(path)
    assert r.status_code==200,(r.status_code,r.text[:250])
    return r.json()
a=get('/api/recomendacoes/27205')
assert a['total_filmes']>30 and len(a['itens'])==24 and a['tem_mais']
print('PASS catálogo de conexões ultrapassa 30 sem corte global',flush=True)
itens=[];pagina=1
while True:
    d=get(f'/api/recomendacoes/27205?pagina={pagina}&por_pagina=60')
    itens.extend(d['itens'])
    if not d['tem_mais']:break
    pagina+=1
ids=[m['id_filme'] for m in itens]
assert len(ids)==len(set(ids))==a['total_filmes'] and 27205 not in ids
assert ids[:24]==[m['id_filme'] for m in a['itens']]
assert all(m['conexoes']['palavras']>0 or m['conexoes']['dimensoes']>=2 for m in itens)
assert [m['conexoes']['afinidade'] for m in itens]==sorted([m['conexoes']['afinidade'] for m in itens],reverse=True)
print(f'PASS {len(ids)} conexões paginadas sem duplicatas, referência excluída e afinidade ordenada',flush=True)
for m in itens[:4]:
    for tabela,coluna,key in [('Associado_a','id_palavra_chave','palavras'),('Possui','id_genero','generos'),('Atua','id_pessoa','atores'),('Produzido_por','id_produtora','produtoras')]:
        n=executar_select(f'SELECT COUNT(*) n FROM {tabela} r JOIN {tabela} c ON r.{coluna}=c.{coluna} WHERE r.id_filme=%s AND c.id_filme=%s',[27205,m['id_filme']])[0]['n']
        assert n==m['conexoes'][key]
assert all(any(m['conexoes'][k]>0 for m in itens) for k in ['palavras','generos','atores','produtoras'])
print('PASS os quatro motivos conferem com as relações reais do banco',flush=True)
assert c.get('/api/recomendacoes/2147483647').status_code==404
assert c.get('/api/recomendacoes/27205?pagina=0').status_code==422
assert not get(f'/api/recomendacoes/27205?pagina={a["total_filmes"]+1}')['itens']
print('PASS referência inválida, paginação inválida e fim da lista',flush=True)
assert get('/api/similares/27205')['similares'][0]['palavras_em_comum']==3
print('PASS Consulta 5 original preservada nas fichas',flush=True)
