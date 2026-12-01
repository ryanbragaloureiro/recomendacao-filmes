# Consultas e funcionalidades da Parte 4

Este projeto parte do CineExplorer de `ryanbragaloureiro/recomendacao-filmes`.
O servidor FastAPI, a conexão MySQL e as consultas SQL originais foram aproveitados.
A interface passa a se chamar Entreplanos.

## Onde estão as cinco consultas

| Parte 3 | Funcionalidade no Entreplanos | Arquivo |
|---|---|---|
| 1. Catálogo com gêneros e produtoras | Explorar, busca, filtros e Minha lista | `queries.SQL_CATALOGO_BASE` + `discovery.catalogo` |
| 2. Elenco principal por gênero | Descobrir → Pelo elenco | `queries.consultar_elenco_por_genero` |
| 3. Agregação por gênero | Descobrir → Gêneros bem avaliados | `queries.consultar_estatisticas_generos` |
| 4. Produtoras acima da média global | Descobrir → Pelos estúdios | `queries.consultar_produtoras_elite` |
| 5. Similaridade por palavras-chave | Ficha de qualquer filme → Se você gostou deste… | `queries.consultar_filmes_similares` |

## Adaptações em relação à Parte 3

- A Consulta 1 continua com as junções internas de gênero e externas de produtora.
  Primeiro são selecionados e paginados IDs de filmes no MySQL; depois a consulta
  original recupera suas combinações de gênero e produtora. O agrupamento por ID
  gera um cartão por filme, sem perder os gêneros e as produtoras. O servidor não
  precisa recuperar o catálogo inteiro para cada página.
- A Consulta 2 recebe gênero e posição máxima de elenco como parâmetros. A opção
  padrão continua sendo Aventura e posições 0–3. Acrescentou-se o ID da pessoa
  ao resultado para permitir navegação. Selecionar uma pessoa abre uma busca
  adicional por todos os seus filmes no gênero, sem limitar sua posição no elenco.
- A Consulta 3 mantém o mínimo de 50 filmes. Acrescentou-se o ID do gênero para
  abrir seus filmes. A média é simples, não ponderada pelo número de votos.
- A Consulta 4 mantém o mínimo de dez filmes e a comparação com a média global.
  O ID da produtora permite explorar seus filmes. Não significa que cada filme
  da produtora esteja acima da média.
- A Consulta 5 recebe o ID do filme escolhido, em vez de usar somente 27205.
  A ordenação continua sendo quantidade de palavras-chave em comum, nota e ID.
  A interface exibe também os termos compartilhados e exclui a referência.
- As consultas recebem os valores por parâmetros do driver, não por concatenação
  de entradas do usuário no SQL. Os campos e critérios de ordenação vêm de listas
  definidas no código.

## Filtros dependentes

As condições se aplicam ao mesmo filme. Um ator ter um filme de ação e outro
de comédia não faz o primeiro pertencer aos dois gêneros.

Valores de uma mesma faceta (gênero, ator ou produtora) são combinados com OR;
facetas diferentes e duração/ano/nota/votos são combinados com AND.
Cada lista de opções aplica os demais filtros, excluindo apenas a seleção da
própria faceta para permitir acrescentar alternativas. As contagens usam
`COUNT(DISTINCT f.id_filme)`. A pesquisa de atores e produtoras também respeita
as demais facetas. Opções com zero filmes não são oferecidas.

## Extras

- Descoberta guiada por cinco perguntas: gênero, clima, duração, época e exposição
  (sucessos conhecidos ou títulos menos votados). Todas oferecem "Tanto faz".
  O clima é uma aproximação baseada nos gêneros: leve = Comédia/Animação;
  intenso = Ação/Thriller/Mistério/Terror; emocionante = Drama/Romance.
  Esses grupos se combinam com o gênero escolhido, não o substituem.
  Conhecidos considera pelo menos 10.000 votos; descobertas, de 1 a 1.000.
- O endpoint `/api/descoberta` seleciona até 30 filmes. Se houver mais que isso,
  ou se todas as escolhas estiverem abertas, usa uma ordem pseudoaleatória
  por semente. Nunca remove critérios para preencher a seleção.
  As recomendações são exibidas na própria aba Descobrir e permanecem nela
  ao navegar entre abas. Não alteram os filtros do Explorar.
- O destaque inicial é uma recomendação diária estável no horário de Brasília,
  selecionada entre filmes com pelo menos mil votos e nota igual ou superior a 6.
- Escolha aleatória dentro dos filtros, sem repetir os IDs excluídos na sessão.
- Carregamento progressivo de 24 filmes, com ordem determinística entre páginas.
- Minha lista em localStorage, até 200 IDs, sem gravar preferências no MySQL.
- Navegação pelas pessoas, gêneros e produtoras da ficha; semelhantes em cada ficha.
- Interface responsiva, navegação por teclado, diálogos nativos, mensagens de erro,
  respeito à preferência do sistema por movimento reduzido e retorno à posição
  do catálogo ao fechar a ficha. O X e o Escape de uma recomendação retornam à
  ficha anterior; a ficha de origem fecha para o catálogo.

## Imagens e banco

O esquema relacional não foi alterado. Os dados das fichas, contagens, filtros
e recomendações vêm do MySQL. O arquivo `static/data/midia.json` é um catálogo
auxiliar de caminhos públicos de cartazes e fundos, extraídos dos JSONs já coletados.
O servidor usa o domínio fixo do TMDB e guarda imagens em `static/posters/`
por uma fila de cache independente. Enquanto uma imagem não está no cache,
o navegador é redirecionado ao endereço público para não bloquear as consultas.
Na falta de imagem ou internet, uma capa local aparece com o título do filme
mantido no cartão. Nenhum token de API é necessário para servir esse manifesto.

As imagens não tornam as informações do catálogo atuais: o recorte de dados
continua sendo o coletado em novembro de 2026.

## Roteiro de demonstração

1. Abrir Explorar: Interestelar aparece uma vez com todos os seus gêneros.
2. Selecionar Ação e buscar Denzel Washington nos atores. Selecioná-lo.
3. Mostrar os filtros escolhidos, remover Ação e explorar os gêneros compatíveis.
4. Abrir um filme; mostrar sinopse, elenco e produtoras clicáveis.
5. Salvar em Minha lista e recarregar para mostrar a persistência no navegador.
6. Descobrir: mostrar gêneros e produtoras com médias e contagens (Consultas 3 e 4).
7. Pelo elenco: selecionar um gênero, abrir um artista (Consulta 2).
8. Buscar A Origem em Quero algo parecido e abrir a aba Filmes parecidos.
   Mostrar os motivos de conexão e carregar mais filmes ao rolar a página.
   Na ficha de um filme, mostrar também a Consulta 5 original por palavras-chave.
9. Fazer as cinco perguntas e mostrar as sugestões dentro de Descobrir.
   Voltar ao Explorar para mostrar que os filtros anteriores foram preservados.
10. Mostrar a versão mobile e o painel de filtros.

## Recomendações ampliadas e estados independentes

Explorar e Minha lista guardam seus próprios filtros, ordenação e buscas de
artistas e produtoras durante a navegação. As perguntas e as conexões de
Descobrir também mantêm resultados separados.

`/api/recomendacoes/{id_filme}` amplia a ideia da Consulta 5 sem substituir
o SQL original usado na ficha. Subconsultas com JOIN e GROUP BY contam as
palavras-chave, gêneros, pessoas do elenco e produtoras compartilhados.
UNION ALL reúne esses quatro sinais sem multiplicar linhas entre relações.
Um candidato precisa de uma palavra-chave ou ao menos duas dessas dimensões.
O próprio filme de referência é excluído.

A pontuação dá cinco pontos por palavra-chave (até cinco), dois por gênero
(até três), dois por artista (até cinco) e um por produtora (até três).
Esses tetos limitam a influência de elencos e listas de créditos extensos;
não limitam o número de filmes. No empate usam-se palavras-chave em comum,
quantidade de votos, nota e ID. É uma heurística de afinidade pelos metadados,
não uma medida de gosto pessoal. Os cartões informam as contagens reais.

Todos os candidatos elegíveis podem ser percorridos, em páginas de 24 filmes,
com ordem estável. O questionário continua com sua seleção de até 30 sugestões.
