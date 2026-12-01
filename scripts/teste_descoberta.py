"""Regras das perguntas novas e seleção limitada no MySQL real."""
import sys
from pathlib import Path
sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from fastapi.testclient import TestClient
from main import app

c=TestClient(app)
checks=[]
def get(path):
    r=c.get(path)
    assert r.status_code==200,(path,r.status_code,r.text[:200])
    return r.json()
def check(value,label):
    assert value,label
    checks.append(label)
    print('PASS',label,flush=True)

any1=get('/api/descoberta?semente=123')
any2=get('/api/descoberta?semente=321')
check(any1['quantidade']==30 and len(any1['itens'])==30,'tanto faz seleciona 30 filmes')
check(any1['randomizado'] is True,'tanto faz ativa seleção aleatória')
ids1=[f['id_filme'] for f in any1['itens']]
ids2=[f['id_filme'] for f in any2['itens']]
check(len(set(ids1))==30,'nenhum filme repetido na seleção')
check(ids1!=ids2,'uma nova seleção aleatória muda os resultados')
check(ids1==[f['id_filme'] for f in get('/api/descoberta?semente=123')['itens']],'semente reproduz a seleção')
small=get('/api/descoberta?atores=5292&generos=28&semente=123')
check(small['quantidade']==7 and not small['randomizado'],'conjunto pequeno mantém todos os sete filmes compatíveis')
specific=get('/api/descoberta?generos=28&clima=intenso&duracao_max=120&ano_min=2015&exposicao=conhecidos&semente=123')
check(0<specific['quantidade']<=30,'cinco respostas combinadas encontram filmes reais')
check(all('Ação' in f['generos'] and 0<f['duracao']<=120 and f['data_lancamento'][:4]>='2015' and f['quantidade_votos']>=10000 for f in specific['itens']),'gênero, duração, época e popularidade respeitados')
quiet=get('/api/descoberta?clima=leve&exposicao=descobertas&semente=123')
check(bool(quiet['itens']),'clima leve e títulos menos votados têm resultados')
check(all(any(g in ['Comédia','Animação'] for g in f['generos']) and 1<=f['quantidade_votos']<=1000 for f in quiet['itens']),'clima e exposição utilizam gêneros e votos reais')
empty=get('/api/descoberta?busca=qwertyzzxyzsemfilme')
check(empty['quantidade']==0 and empty['itens']==[],'busca vazia não inventa sugestões nem ignora escolhas')
daily=get('/api/destaque')
check(daily['filme']['id_filme']==get('/api/destaque')['filme']['id_filme'],'recomendação de hoje permanece estável no dia')
check(daily['filme']['nota']>=6 and daily['filme']['quantidade_votos']>=1000,'destaque diário tem base de avaliações')
check(c.get('/api/descoberta?clima=invalido').status_code==422,'clima inválido rejeitado')
check(c.get('/api/descoberta?exposicao=invalida').status_code==422,'exposição inválida rejeitada')
check(get('/api/resumo')['total_filmes']==1995,'banco preservado')
print(f'\n{len(checks)} verificações da descoberta aprovadas.',flush=True)
