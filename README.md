# CineExplorer — Exploração e Recomendação de Filmes

Aplicação web somente leitura construída com **Python + FastAPI**, **SQL puro (`mysql-connector-python`)** e front-end leve em **HTML, CSS, JavaScript puro e Chart.js**, conectada ao banco de dados MySQL já populado `recomendacao_filmes_parte2`.

---

## Arquitetura do Projeto

```text
.
├── db.py                # Pool de conexões MySQL (via .env) e executor de prepared statements
├── queries.py           # 5 consultas principais em SQL puro + consultas auxiliares
├── main.py              # API FastAPI (/api/*) e servidor dos arquivos estáticos (/)
├── requirements.txt     # Dependências Python
├── .env.example         # Modelo de variáveis de ambiente
├── .gitignore
├── README.md
└── static/
    ├── index.html       # Interface com 5 abas, modal de detalhes e visualizador de SQL
    ├── styles.css       # Tema escuro editorial inspirado em cinema
    └── app.js           # Consumo da API via fetch, renderização e gráficos Chart.js
```

### Principais características técnicas
- **Zero ORM**: todas as consultas utilizam SQL puro com `mysql-connector-python` e prepared statements (`%s`).
- **Somente leitura**: apenas comandos `SELECT`; nenhuma tabela é criada ou alterada pela aplicação.
- **Execução unificada**: o próprio FastAPI serve a API REST em `/api/*` e a interface estática em `/`.
- **Recurso didático**: cada aba possui o botão recolhível **"Ver SQL executado"** exibindo a consulta SQL utilizada.

---

## Pré-requisitos

- **Python 3.10+**
- **MySQL 8.4** em execução com o banco `recomendacao_filmes_parte2` já criado e populado.

---

## Instalação e Execução

1. **Crie e ative um ambiente virtual (opcional, mas recomendado):**
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate        # Linux / macOS
   # .venv\Scripts\activate         # Windows
   ```

2. **Instale as dependências:**
   ```bash
   pip install -r requirements.txt
   ```

3. **Configure as credenciais do banco de dados:**
   Copie o arquivo `.env.example` para `.env` e informe suas credenciais do MySQL:
   ```bash
   cp .env.example .env
   ```
   Edite o `.env`:
   ```env
   DB_HOST=127.0.0.1
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=sua_senha_aqui
   DB_NAME=recomendacao_filmes_parte2
   ```

4. **Inicie o servidor:**
   ```bash
   uvicorn main:app --reload
   ```

5. **Acesse no navegador:**
   - Interface web: [http://127.0.0.1:8000](http://127.0.0.1:8000)
   - Documentação interativa da API (Swagger): [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)

---

## Endpoints da API

| Endpoint | Descrição |
| --- | --- |
| `GET /api/resumo` | KPIs gerais do banco (totais de registros e média global) |
| `GET /api/filtros` | Lista de gêneros e países de origem disponíveis para filtros |
| `GET /api/catalogo` | **Consulta 1** — Catálogo geral com `LEFT JOIN`, `COALESCE`, busca, filtro e paginação |
| `GET /api/elenco` | **Consulta 2** — Elenco principal filtrado por gênero e ordem no elenco |
| `GET /api/generos` | **Consulta 3** — Estatísticas agregadas por gênero (`GROUP BY` / `HAVING`) |
| `GET /api/produtoras` | **Consulta 4** — Produtoras de elite acima da média global (subconsulta) |
| `GET /api/similares/{id_filme}` | **Consulta 5** — Recomendador por similaridade temática (palavras-chave em comum) |
| `GET /api/filmes/busca?q=...` | Autocomplete rápido de filmes por título |
| `GET /api/filmes/{id_filme}` | Ficha completa de um filme (sinopse, elenco, gêneros, produtoras e palavras-chave) |
