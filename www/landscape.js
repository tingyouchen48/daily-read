// A deterministic pixel landscape for articles without commissioned cover art.
export function landscape({category, title}) {
  let seed = [...title].reduce((n,c)=> (n*31+c.charCodeAt(0))>>>0, 1);
  function rand() {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const palette = {
    AI:['#1c1946','#8854b9','#ffad96','#704382','#412f6a','#201c48'],
    Challenge:['#172038','#685e95','#ffca80','#465676','#274454','#132735'],
    Gaming:['#103748','#287887','#f6b97e','#356770','#194250','#0a232d'],
    Hardware:['#321a45','#bf4a60','#ffcf7b','#b74b4f','#682946','#301834'],
    Tech:['#111f43','#156284','#7dffe2','#227886','#154462','#0a1e38']
  }[category];
  const canvas = document.createElement('canvas');
  canvas.width=450; canvas.height=150;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = ctx.createLinearGradient(0,0,0,113);
  palette.slice(0,3).forEach((c,i)=>ctx.fillStyle.addColorStop(i/2,c));
  ctx.fillRect(0,0,450,150);
  ctx.fillStyle='#fffdce';
  for(let i=0;i<115;i++) ctx.fillRect(rand()*450|0,rand()*65|0,1,1);
  const sun = Math.round(155+rand()*140);
  for(let y=-27;y<=27;y++) {
    const dx = Math.sqrt(27**2-y*y)|0;
    if(y<8 || y%4) ctx.fillRect(sun-dx,69+y,dx*2,1);
  }
  for(let i=0;i<3;i++) {
    const phase=rand()*9;
    ctx.fillStyle=palette[i+3];
    let drift=0;
    for(let x=0;x<450;x++) {
      drift = drift*.94 + rand()*3-1.5;
      const y = Math.floor(88+i*18 - Math.abs(x-sun)*.15 + drift +
        9*Math.sin(phase+x/37)+5*Math.cos(phase+x/16));
      ctx.fillRect(x,y,1,150-y);
      if(i && rand() < .23) {
        const height = Math.round((rand()*.7+.4)*i*(6+Math.abs(x-sun)*.07));
        for(let j=0;j<height;j++) {
          const w = Math.floor(j*.18);
          ctx.fillRect(x-w,y-height+j,w*2+1,1);
        }
      }
    }
  }
  return canvas.toDataURL();
}
