"""Pacote para o grupo: código e cartazes já guardados, sem credenciais."""
import json
import zipfile
from pathlib import Path

root=Path(__file__).resolve().parents[1]
output=root.parent/'output'
output.mkdir(exist_ok=True)
dest=output/'ENTREPLANOS_APLICACAO.zip'
excluded={'.git','.venv','venv','__pycache__','.pytest_cache','.local','test-results','playwright-report'}
files=[]
for file in root.rglob('*'):
    rel=file.relative_to(root)
    if not file.is_file() or any(part in excluded for part in rel.parts):
        continue
    if file.name=='.env' or file.suffix.lower() in {'.ini','.log','.pid','.pyc','.tmp'}:
        continue
    files.append(file)
with zipfile.ZipFile(dest,'w',zipfile.ZIP_DEFLATED) as archive:
    for file in files:
        archive.write(file,Path('entreplanos')/file.relative_to(root))
with zipfile.ZipFile(dest) as archive:
    names=archive.namelist()
    assert not any('/.env' in n and not n.endswith('.env.example') for n in names)
    assert not any('/.git/' in n or '/.local/' in n or '/.venv/' in n for n in names)
    assert archive.testzip() is None
print(f'Pacote pronto: {dest}\nArquivos: {len(files)}\nTamanho: {dest.stat().st_size/1024/1024:.2f} MB')
