"""Extrai apenas referências públicas de imagens dos JSONs já coletados."""
import argparse
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('--origem', type=Path, default=root.parent / 'output/parte2/dados/filmes')
args = parser.parse_args()
manifest = {}
for file in args.origem.glob('*.json'):
    movie = json.loads(file.read_text(encoding='utf-8'))
    manifest[str(movie['id'])] = {'poster': movie.get('poster_path'), 'backdrop': movie.get('backdrop_path')}
target = root / 'static/data/midia.json'
target.parent.mkdir(exist_ok=True)
target.write_text(json.dumps(manifest, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
print(f'Referências de imagens preparadas: {len(manifest)} filmes.')
