"""Optional asset authoring only. The web app uses the checked-in PNGs."""
from pathlib import Path
from PIL import Image, ImageDraw

def make_icon(size):
    scale = 48
    img = Image.new("RGBA", (48*scale, 48*scale))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((0, 0, 48*scale-1, 48*scale-1), radius=11*scale, fill="#081411")
    def curve(a, b, c):
        return [tuple((6 + (1-t)**2*x + 2*t*(1-t)*y + t*t*z)*scale
                      for x,y,z in zip(a,b,c)) for t in (i/100 for i in range(101))]
    for sign in (1,-1):
        for poly in [curve((2,8),(9,7),(16.7,12)) + curve((16.7,31),(9,26),(2,27)),
                     curve((10,3),(15,4),(18,8)) + curve((18,10),(15,7),(10,6))]:
            draw.polygon([((x if sign>0 else 48*scale-x),y) for x,y in poly],fill="#72e8be")
    img.resize((size,size), Image.Resampling.LANCZOS).save(
        Path(__file__).resolve().parents[1]/f"www/icons/icon-{size}.png")

for size in (192, 512):
    make_icon(size)
