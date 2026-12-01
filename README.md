# Queryboxd

Aplicação de descoberta de filmes para Banco de Dados I (ICP489/UFRJ), baseada
no CineExplorer do repositório `ryanbragaloureiro/recomendacao-filmes`.
Mantém FastAPI, MySQL e SQL puro; usa as cinco consultas da Parte 3 com parâmetros.

## Abrir no computador da Georgia

1. Dê dois cliques em **INICIAR.cmd** nesta pasta.
2. Aguarde a mensagem com o endereço e mantenha o terminal aberto.
3. Abra **http://127.0.0.1:8000**. Para encerrar, pressione Ctrl+C no terminal.

O iniciador encontra a configuração local já existente em
`../output/parte2/.local/cliente.ini` e inicia aquela instância MySQL na porta 3307.
Nenhuma senha precisa ser copiada para o projeto. Não apague nem mova a pasta
`output/parte2/ferramentas`, que contém o servidor e os dados.

Se o duplo clique não funcionar, abra o PowerShell nesta pasta e execute:

```powershell
.\.venv\Scripts\python.exe iniciar.py
```

## Instalar em outro computador

É necessário Python 3.10+ e um MySQL com o banco `recomendacao_filmes_parte2`
importado. O código não inclui nem recria os dados do banco.

1. Extraia ou clone esta pasta.
2. Copie `.env.example` para `.env` e preencha os dados do MySQL **desse computador**.
3. Dê dois cliques em `INICIAR.cmd`. Na primeira execução são criados o ambiente
   virtual e as dependências; essa etapa precisa de internet.

Configuração manual alternativa:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe iniciar.py
```

Para outras plataformas: `python3 -m venv .venv`, `.venv/bin/pip install -r requirements.txt`
e `.venv/bin/python iniciar.py`.

O arquivo `.env` deve conter DB_HOST, DB_PORT, DB_USER, DB_PASSWORD e DB_NAME.
Não envie senhas ao GitHub. `127.0.0.1` aponta sempre para o próprio computador.
Os arquivos originais do MySQL não devem ser copiados enquanto o servidor roda;
use uma exportação SQL para transferir o banco.

## O que está implementado

- **Explorar:** um cartão por filme, busca por título, ordenação, filtros de gênero,
  ator, produtora, período, duração, nota, votos e ausência de produtora.
- **Filtros dependentes:** opções e contagens se adaptam às escolhas anteriores.
  A pesquisa do ator continua restrita aos filmes compatíveis. Valores da mesma
  categoria são alternativas (OR); categorias diferentes se combinam (AND).
- **Carregamento progressivo:** 24 filmes por página, paginação no MySQL,
  carregamento de imagens sob demanda e botão alternativo para carregar mais.
- **Descobrir:** cinco perguntas, seleção aleatória, busca por filme de referência,
  gêneros bem avaliados, produtoras acima da média e elenco principal por gênero.
- **Ficha:** sinopse, metadados, elenco, gêneros e produtoras clicáveis e oito
  recomendações com palavras-chave compartilhadas.
- **Minha lista:** IDs salvos no navegador, sem cadastro e sem alterar o banco.
- Recomendações na própria aba Descobrir, com até 30 filmes selecionados sem
  repetições e sem modificar os filtros do Explorar. O questionário inclui clima
  e preferência por títulos conhecidos ou menos votados, além de gênero, duração
  e época; cada pergunta tem a opção "Tanto faz".
- Destaque diário e navegação encadeada: fechar um semelhante volta ao filme
  anterior; os controles de fechar permanecem fixos nos diálogos.
- Layout responsivo, efeitos discretos, respeito ao movimento reduzido do sistema, suporte
  a teclado, tratamento de erros e capas alternativas.

O mapa das consultas e as adaptações estão em **CONSULTAS_E_FUNCIONALIDADES.md**.
Não foi adicionado um painel técnico ao fluxo do usuário; médias e contagens
aparecem nos caminhos de descoberta.

## Cartazes e funcionamento sem internet

`static/data/midia.json` contém caminhos públicos de cartazes e fundos do TMDB,
extraídos dos JSONs já coletados. O esquema do banco não foi alterado.
Na primeira visualização, imagens ainda não guardadas são exibidas pelo domínio
público do TMDB enquanto uma fila limitada prepara o cache em segundo plano.
Assim, downloads de cartazes não ocupam os trabalhadores das consultas SQL.
As cópias locais ficam em `static/posters/`.
Depois, essas imagens continuam disponíveis sem internet. Imagens ainda não
guardadas usam uma capa alternativa; o catálogo e suas consultas continuam locais.

Para reconstruir o manifesto com outra coleta:

```powershell
.\.venv\Scripts\python.exe scripts/preparar_midia.py --origem CAMINHO_DOS_JSONS
```

Dados e imagens: [TMDB](https://www.themoviedb.org/). This product uses the TMDB API
but is not endorsed or certified by TMDB. A coleta é de novembro de 2026;
o site não promete informações atualizadas sobre estreias ou streaming.

## Estrutura

```text
main.py        API FastAPI e entrega da interface
db.py          Conexão MySQL com parâmetros e pool
queries.py     Cinco consultas originais e fichas
discovery.py   Filtros, paginação por filme e escolha aleatória
media.py       Imagens do TMDB com cache local
iniciar.py     Inicialização e verificação do ambiente
INICIAR.cmd    Atalho para Windows
static/        Interface, imagens e manifesto público
scripts/       Preparação de mídia e testes
```

## Testar

Com o MySQL iniciado e configurado:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe scripts/teste_integracao.py
```

Para o teste de navegador, inicie o site, instale Google Chrome no caminho
padrão do Windows e execute `scripts/teste_navegador.py` com o mesmo Python.
Ele usa um navegador em segundo plano e salva as capturas em `test-results/`.

## APIs

`/api/catalogo`, `/api/filtros`, `/api/escolher`, `/api/elenco`, `/api/generos`,
`/api/produtoras`, `/api/descoberta`, `/api/destaque`, `/api/similares/{id}`, `/api/filmes/busca`, `/api/filmes/{id}`,
`/api/resumo`. Documentação interativa: **/docs**.

Os únicos comandos de dados da aplicação são SELECT. Ela não usa JSON como
substituto do MySQL. Somente os caminhos das imagens são auxiliares ao banco.
