"""Create an offline browser fixture for checking layout when localhost is unavailable."""
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1] / 'www'
out = root.parent / '.cache'
out.mkdir(exist_ok=True)
def read(name):
    return (root / name).read_text(encoding='utf-8')

data = {'./'+p.relative_to(root).as_posix(): json.loads(p.read_text(encoding='utf-8'))
        for p in root.glob('articles/*.json')}
html = read('index.html').replace('href="./','href="../www/').replace(
    '<script type="module" src="./app.js"></script>', '')
js = 'const data='+json.dumps(data)+'; window.fetch=async url=>({ok:true,json:async()=>data[url]});\n'
js += read("reader_core.js").replace('export ','') + read('landscape.js').replace('export ','')
for module in ('memory_core.js', 'app.js'):
    js += '\n' + '\n'.join(line for line in read(module).splitlines()
                           if not line.startswith('import ')).replace('export ', '')
js = js.replace(
    "'./art/creeper.png'","'../www/art/creeper.png'").replace("if('serviceWorker' in navigator","if(false")
js += """
setTimeout(()=>{
    const mode=location.hash.slice(1);
    if(mode=='tap'||mode=='wordbook') $(".term[data-key=hiss]").click();
    if(mode=='tap') $('#explain').click();
    if(mode=='archive'||mode=='settings') $('#'+mode).click();
    if(mode=='wordbook') {dismiss(); $('#book').click();}
    if(mode=='bilingual') change('bilingual',true);
},100);
"""
(out/'preview.html').write_text(html.replace('</body>','<script type="module">'+js+'</script></body>'),encoding="utf-8")
