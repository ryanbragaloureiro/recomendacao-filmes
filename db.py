"""
Módulo de conexão com o banco de dados MySQL (somente leitura).

Lê as credenciais do arquivo .env utilizando python-dotenv, gerencia um pool
de conexões com mysql-connector-python e executa consultas SQL puras usando
prepared statements com placeholders %s.
"""

from __future__ import annotations

import datetime
import configparser
import os
import threading
from decimal import Decimal
from pathlib import Path
from typing import Any, Sequence

import mysql.connector
from dotenv import load_dotenv
from mysql.connector import Error as MySQLError
from mysql.connector import pooling

# Carrega as variáveis de ambiente a partir do arquivo .env na raiz do projeto
RAIZ_PROJETO = Path(__file__).resolve().parent
load_dotenv(dotenv_path=RAIZ_PROJETO / ".env")


class ErroBancoDados(Exception):
    """Exceção personalizada para falhas de conexão ou execução no MySQL."""


_pool_lock = threading.Lock()
_connection_pool: pooling.MySQLConnectionPool | None = None


def _obter_configuracao_db() -> dict[str, Any]:
    """Monta o dicionário de configuração do MySQL relendo o arquivo .env."""
    load_dotenv(dotenv_path=RAIZ_PROJETO / ".env", override=False)
    local = configparser.ConfigParser()
    caminho = Path(os.getenv('DB_CONFIG_FILE', str(RAIZ_PROJETO.parent / 'output/parte2/.local/cliente.ini')))
    if caminho.is_file() and not os.getenv('DB_HOST'):
        local.read(caminho, encoding='utf-8')
    existente = dict(local['client']) if local.has_section('client') else {}

    porta_str = os.getenv("DB_PORT", existente.get('port', '3306')).strip()
    try:
        porta = int(porta_str)
    except ValueError as exc:
        raise ErroBancoDados(
            f"Valor inválido para DB_PORT no .env: '{porta_str}'. Informe um número inteiro."
        ) from exc

    return {
        "host": os.getenv("DB_HOST", existente.get('host', '127.0.0.1')).strip(),
        "port": porta,
        "user": os.getenv("DB_USER", existente.get('user', 'root')).strip(),
        "password": os.getenv("DB_PASSWORD", existente.get('password', '')),
        "database": os.getenv("DB_NAME", "recomendacao_filmes_parte2").strip(),
        "charset": "utf8mb4",
        "autocommit": True,
        "connection_timeout": 5,
    }


def _obter_pool() -> pooling.MySQLConnectionPool:
    """Inicializa (de forma preguiçosa e thread-safe) e retorna o pool de conexões."""
    global _connection_pool

    if _connection_pool is not None:
        return _connection_pool

    with _pool_lock:
        if _connection_pool is None:
            config = _obter_configuracao_db()
            try:
                _connection_pool = pooling.MySQLConnectionPool(
                    pool_name="cineexplorer_pool",
                    pool_size=8,
                    pool_reset_session=True,
                    **config,
                )
            except MySQLError as exc:
                detalhe = f"({exc.errno}) {exc.msg}" if exc.errno else str(exc)
                dica_senha = (
                    " Atenção: DB_PASSWORD ainda está com o valor de exemplo 'sua_senha_aqui'."
                    if config["password"] == "sua_senha_aqui"
                    else ""
                )
                raise ErroBancoDados(
                    f"Não foi possível conectar ao MySQL em {config['host']}:{config['port']} "
                    f"(usuário '{config['user']}', banco '{config['database']}'): {detalhe}.{dica_senha}"
                ) from exc

    return _connection_pool


def _validar_somente_select(sql: str) -> None:
    """Garante em tempo de execução que apenas consultas SELECT sejam executadas."""
    sql_limpo = sql.lstrip()
    if not sql_limpo.upper().startswith("SELECT"):
        raise ValueError("Operação bloqueada: esta aplicação permite apenas consultas SELECT.")


def _normalizar_valor(valor: Any) -> Any:
    """Converte tipos retornados pelo driver MySQL para formatos compatíveis com JSON."""
    if isinstance(valor, (bytes, bytearray)):
        return valor.decode("utf-8", errors="replace")
    if isinstance(valor, Decimal):
        return int(valor) if valor == valor.to_integral_value() else float(valor)
    if isinstance(valor, (datetime.datetime, datetime.date)):
        return valor.isoformat()
    return valor


def executar_select(
    sql: str,
    params: Sequence[Any] | None = None,
) -> list[dict[str, Any]]:
    """
    Executa uma consulta SELECT usando prepared statement (%s) e retorna uma lista de dicionários.
    """
    _validar_somente_select(sql)

    conexao = None
    cursor = None
    try:
        pool = _obter_pool()
        conexao = pool.get_connection()
        # prepared=True garante o uso de prepared statements reais no servidor MySQL
        cursor = conexao.cursor(prepared=True)
        cursor.execute(sql, tuple(params) if params is not None else ())

        colunas = list(cursor.column_names)
        linhas = cursor.fetchall()
        return [
            {col: _normalizar_valor(val) for col, val in zip(colunas, linha)}
            for linha in linhas
        ]
    except ErroBancoDados:
        raise
    except MySQLError as exc:
        raise ErroBancoDados(
            f"Erro ao executar consulta no MySQL ({exc.errno}): {exc.msg}"
        ) from exc
    finally:
        if cursor is not None:
            cursor.close()
        if conexao is not None:
            conexao.close()


def executar_select_um(
    sql: str,
    params: Sequence[Any] | None = None,
) -> dict[str, Any] | None:
    """Executa uma consulta SELECT e retorna apenas o primeiro registro (ou None)."""
    resultados = executar_select(sql, params)
    return resultados[0] if resultados else None
