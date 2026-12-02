# Queryboxd

## Pré-requisitos

- Python 3.10+
- MySQL com o banco `recomendacao_filmes_parte2` criado e populado

## Instalação e execução

1. Crie e ative o ambiente virtual:
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate        # Linux / macOS
   # .venv\Scripts\activate         # Windows
   ```

2. Instale as dependências:
   ```bash
   pip install -r requirements.txt
   ```

3. Crie um arquivo `.env` na raiz do projeto com os dados do seu MySQL:
   ```env
   DB_HOST=127.0.0.1
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=sua_senha
   DB_NAME=recomendacao_filmes_parte2
   ```

4. Inicie a aplicação:
   ```bash
   uvicorn main:app --reload
   ```

5. Acesse `http://127.0.0.1:8000` no navegador.
