# Atualizar o repositório do grupo

A versão Entreplanos foi desenvolvida a partir de
https://github.com/ryanbragaloureiro/recomendacao-filmes, na branch local
`feat/entreplanos`. O acesso conectado disponível durante o trabalho tinha
permissão de leitura e não permitia enviar commits para o repositório original.

## Pelo pacote ZIP

1. O responsável pelo repositório deve usar uma cópia limpa e criar uma branch.
2. Copiar os arquivos da pasta `entreplanos` do ZIP para a raiz dessa cópia,
   preservando `.git` e as credenciais locais de seu próprio `.env`.
3. Configurar o MySQL e seguir o README para executar e testar.
4. Revisar `git diff`, adicionar os arquivos, fazer commit e enviar a branch.

Os cartazes em `static/posters/` ficam no ZIP para ajudar na demonstração sem
internet, mas são ignorados pelo Git. O manifesto público em
`static/data/midia.json` deve ser versionado.

## Pelo patch

O arquivo `ENTREPLANOS_ALTERACOES.patch` contém as mudanças de código e os
novos arquivos, incluindo o manifesto de imagens. Em uma cópia limpa da base:

```powershell
git switch -c feat/entreplanos
git apply --check CAMINHO/ENTREPLANOS_ALTERACOES.patch
git apply CAMINHO/ENTREPLANOS_ALTERACOES.patch
git diff --stat
```

Depois de revisar e testar:

```powershell
git add .
git commit -m "Implementa descoberta e filtros dependentes no Entreplanos"
git push -u origin feat/entreplanos
```

O ZIP e o patch não incluem senha, arquivo `.env`, dados internos do MySQL ou
chave da API TMDB. O destinatário precisa de uma cópia do banco ou acesso a um
servidor MySQL configurado. Não foram criadas novas tabelas.
