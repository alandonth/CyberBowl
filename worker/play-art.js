// Keep the browser script as text so Worker bundling cannot inject server-only helpers.
export const PLAY_ART_SCRIPT = `
function drawPlayArt(canvas, play, defense) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const formations = [
    {from:[48,45], route:[[31,45],[20,34],[20,17]], cover:[7,23,29,19], defenders:[[20,31],[33,23],[65,26]]},
    {from:[48,45], route:[[65,45],[76,34],[76,17]], cover:[60,23,29,19], defenders:[[31,26],[63,23],[76,31]]},
    {from:[72,35], route:[[72,25],[60,18],[41,18]], cover:[24,15,49,15], defenders:[[29,23],[49,19],[69,24]]},
    {from:[72,35], route:[[72,21],[60,11],[44,7]], cover:[14,5,68,13], defenders:[[22,13],[48,9],[74,13]]}
  ];
  const ink=defense?'#82ddff':'#ff886f';
  const helmet=defense?'#d5f6ff':'#ffe0ad';
  function rect(color,x,y,w,h) {
    ctx.fillStyle=color;
    ctx.fillRect(x,y,w,h);
  }
  function player(x,y,color,cap) {
    rect('#09151b',x-4,y-4,8,9);
    rect(cap,x-2,y-4,4,3);
    rect(color,x-4,y-1,8,3);
    rect(color,x-2,y+2,4,2);
    rect(cap,x-3,y+4,2,1);
    rect(cap,x+1,y+4,2,1);
  }
  function path(points,color,width=2) {
    for(let i=1;i<points.length;i++){
      const [x,y]=points[i-1], [endX,endY]=points[i];
      const steps=Math.max(Math.abs(endX-x),Math.abs(endY-y));
      for(let step=0;step<=steps;step++){
        rect(color,Math.round(x+(endX-x)*step/steps),Math.round(y+(endY-y)*step/steps),width,width);
      }
    }
  }
  rect('#071a21',0,0,96,54);
  for(let y=5;y<54;y+=8) {
    rect(y%16===5?'#194437':'#163b34',4,y,88,8);
    rect('#528275',4,y,88,1);
    rect('#528275',30,y+3,3,1);
    rect('#528275',63,y+3,3,1);
  }
  rect('#8ab4a0',4,4,1,47);
  rect('#8ab4a0',91,4,1,47);
  rect('#b1b888',5,36,86,1);

  if(play==='punt'||play==='fieldGoal'){
    const gold='#ffdd75';
    const kickingFieldGoal=play==='fieldGoal';
    const trajectory=kickingFieldGoal?[[40,42],[44,31],[49,21],[54,10]]:[[32,43],[42,28],[53,17],[64,13],[76,15]];
    if(kickingFieldGoal){
      rect('#224c3e',5,5,86,8);
      rect(gold,40,5,2,12);
      rect(gold,65,5,2,12);
      rect(gold,40,15,27,2);
      rect(gold,52,17,3,8);
      player(47,44,'#ae8353','#ffe0ad');
    }else{
      [[52,29],[23,23],[76,22]].forEach(([x,y])=>player(x,y,'#6293a7','#91b8c3'));
    }
    [[29,35],[40,35],[53,35]].forEach(([x,y])=>player(x,y,'#aa7453','#ffe0ad'));
    path(trajectory,gold,1);
    const [ballX,ballY]=trajectory.at(-1);
    rect('#a75629',ballX-2,ballY-1,5,3);
    rect('#fff5e7',ballX,ballY,2,1);
    const kickerX=kickingFieldGoal?35:27;
    player(kickerX,45,gold,'#ffe0ad');
    path([[kickerX+1,47],[kickerX+5,43]],'#fff5e7');
    return;
  }

  const {from,route,cover,defenders}=formations[play];
  if(defense){
    const [x,y,w,h]=cover;
    rect('#2b5d71',x,y,w,h);
    for(let dx=x;dx<x+w;dx+=4){
      rect(ink,dx,y,2,1);
      rect(ink,dx,y+h-1,2,1);
    }
    rect(ink,x,y,1,h);
    rect(ink,x+w-1,y,1,h);
  }

  const points=defense
    ? [[defenders[1][0],defenders[1][1]+6],[defenders[1][0],defenders[1][1]], [cover[0]+Math.floor(cover[2]/2),cover[1]+2]]
    : [from,...route];
  const [tipX,tipY]=points.at(-1);
  const [tailX,tailY]=points.at(-2);
  const dx=Math.sign(tipX-tailX),dy=Math.sign(tipY-tailY);
  const backX=tipX-dx*4,backY=tipY-dy*4;
  path(points,ink);
  path([[backX+dy*2,backY-dx*2],[tipX,tipY],[backX-dy*2,backY+dx*2]],ink);

  [[38,39],[48,39],[58,39],[72,35],[48,45]].forEach(([x,y])=>player(x,y,defense?'#b86e65':ink,defense?'#d6a898':helmet));
  defenders.forEach(([x,y])=>player(x,y,defense?ink:'#6293a7',defense?helmet:'#91b8c3'));
  if(!defense&&play>=2)rect('#ffdd81',56,39,3,2);
}
`;
