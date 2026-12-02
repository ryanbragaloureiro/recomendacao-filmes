from __future__ import annotations

import configparser
import datetime
import os
import threading
from decimal import Decimal
from pathlib import Path
from typing import Any, Sequence

from dotenv import load_dotenv
from mysql.connector import Error as MySQLError
from mysql.connector import pooling

RAIZ_PROJETO = Path(__file__).resolve().parent.parent
load_dotenv(dotenv_path=RAIZ_PROJETO / ".env")


class ErroBancoDados(Exception):
    pass


_pool_lock = threading.Lock()
_connection_pool: pooling.MySQLConnectionPool | None = None


def _obter_configuracao_db() -> dict[str, Any]:
    load_dotenv(dotenv_path=RAIZ_PROJETO / ".env", override=False)
    local = configparser.ConfigParser()
    caminho = Path(os.getenv("DB_CONFIG_FILE", str(RAIZ_PROJETO.parent / "output/parte2/.local/cliente.ini")))
    if caminho.is_file() and not os.getenv("DB_HOST"):
        local.read(caminho, encoding="utf-8")
    existente = dict(local["client"]) if local.has_section("client") else {}

    porta_str = os.getenv("DB_PORT", existente.get("port", "3306")).strip()
    try:
        porta = int(porta_str)
    except ValueError as exc:
        raise ErroBancoDados(f"Valor inválido para DB_PORT: '{porta_str}'.") from exc

    return {
        "host": os.getenv("DB_HOST", existente.get("host", "127.0.0.1")).strip(),
        "port": porta,
        "user": os.getenv("DB_USER", existente.get("user", "root")).strip(),
        "password": os.getenv("DB_PASSWORD", existente.get("password", "")),
        "database": os.getenv("DB_NAME", "recomendacao_filmes_parte2").strip(),
        "charset": "utf8mb4",
        "autocommit": True,
        "connection_timeout": 5,
    }


def _obter_pool() -> pooling.MySQLConnectionPool:
    global _connection_pool

    if _connection_pool is not None:
        return _connection_pool

    with _pool_lock:
        if _connection_pool is None:
            config = _obter_configuracao_db()
            try:
                _connection_pool = pooling.MySQLConnectionPool(
                    pool_name="queryboxd_pool",
                    pool_size=8,
                    pool_reset_session=True,
                    **config,
                )
            except MySQLError as exc:
                detalhe = f"({exc.errno}) {exc.msg}" if exc.errno else str(exc)
                raise ErroBancoDados(
                    f"Não foi possível conectar ao MySQL em {config['host']}:{config['port']} "
                    f"(usuário '{config['user']}', banco '{config['database']}'): {detalhe}."
                ) from exc

    return _connection_pool


def _validar_somente_select(sql: str) -> None:
    if not sql.lstrip().upper().startswith("SELECT"):
        raise ValueError("Apenas consultas SELECT são permitidas.")


def _normalizar_valor(valor: Any) -> Any:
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
    _validar_somente_select(sql)

    conexao = None
    cursor = None
    try:
        pool = _obter_pool()
        conexao = pool.get_connection()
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
        raise ErroBancoDados(f"Erro ao executar consulta no MySQL ({exc.errno}): {exc.msg}") from exc
    finally:
        if cursor is not None:
            cursor.close()
        if conexao is not None:
            conexao.close()


def executar_select_um(
    sql: str,
    params: Sequence[Any] | None = None,
) -> dict[str, Any] | None:
    resultados = executar_select(sql, params)
    return resultados[0] if resultados else None
