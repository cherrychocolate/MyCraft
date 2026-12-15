"""Optional offline cache. Artillery Passage by David Fletcher (CC BY 4.0).
Streaming conversion: https://willeastcott.github.io/splat-walk/
Run with Python 3 and curl. Publish the manifest last.
"""
import pathlib,subprocess,concurrent.futures
d=pathlib.Path(__file__).resolve().parent/'static/street-local'
def fetch(f,url=None):
 p=d/f;p.parent.mkdir(parents=True,exist_ok=True)
 if p.is_file():return
 subprocess.run(['curl','-fsSL','--max-time','180','--retry','2',url or 'https://willeastcott.github.io/splat-walk/scene/'+f,'-o',str(p)+'.part'],check=True)
 pathlib.Path(str(p)+'.part').replace(p)
fetch('playcanvas.js','https://cdn.jsdelivr.net/npm/playcanvas@2.23.3/build/playcanvas.mjs')
with concurrent.futures.ThreadPoolExecutor(6) as pool:
 list(pool.map(fetch,[f'0_{i}/{file}' for i in range(5) for file in 'meta.json means_l.webp means_u.webp scales.webp quats.webp sh0.webp shN_centroids.webp shN_labels.webp'.split()]))
fetch('lod-meta.json')
print(sum(p.stat().st_size for p in d.rglob('*')))
