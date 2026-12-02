import argparse
import os
import socket
import subprocess
import sys
import threading
import venv
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    os.chdir(ROOT)
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    if sys.version_info < (3, 10):
        raise SystemExit("Instale Python 3.10 ou superior para iniciar o site.")
    if sys.prefix == sys.base_prefix:
        folder = ROOT / ".venv"
        executable = folder / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
        if not executable.exists():
            print("Preparando o ambiente Python...", flush=True)
            venv.create(folder, with_pip=True)
        raise SystemExit(subprocess.call([str(executable), str(Path(__file__)), *sys.argv[1:]]))
    try:
        import mysql.connector
        import uvicorn
        from dotenv import load_dotenv
    except ImportError:
        print("Instalando dependências...", flush=True)
        subprocess.run([sys.executable, "-m", "pip", "install", "-r", str(ROOT / "requirements.txt")], check=True)
        import uvicorn
        from dotenv import load_dotenv
    load_dotenv(ROOT / ".env")
    helper = ROOT.parent / "output/parte2/iniciar_mysql.py"
    if not os.getenv("DB_HOST") and helper.exists():
        subprocess.run([sys.executable, str(helper)], check=True)
    from backend.db import ErroBancoDados, executar_select_um

    try:
        count = executar_select_um("SELECT COUNT(*) total FROM Filme")["total"]
    except ErroBancoDados as exc:
        raise SystemExit("Não foi possível conectar ao banco. Configure o arquivo .env.\n" + str(exc))
    port = args.port
    with socket.socket() as s:
        if s.connect_ex(("127.0.0.1", port)) == 0:
            print(f"A porta {port} já está em uso. Abra http://127.0.0.1:{port}.")
            return
    url = f"http://127.0.0.1:{port}"
    print(f"\nQUERYBOXD - {count} filmes no MySQL\nAbra {url}\nCtrl+C encerra o servidor.\n", flush=True)
    if not args.no_browser:
        threading.Timer(1.5, lambda: webbrowser.open(url)).start()
    uvicorn.run("main:app", host="127.0.0.1", port=port, log_level="warning")


if __name__ == "__main__":
    main()
