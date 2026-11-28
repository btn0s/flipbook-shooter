// The program canvas uses a 1280 × 720 design grid.
export function graphics(ctx, game, state, cut, time, replayTime, camera, mode, who, map) {
  const ivory = '#fffaf0', amber = '#edd098';
  const name = id => id === 'usa' ? 'USA' : 'Opposition';
  ctx.save();
  ctx.scale(ctx.canvas.width / 1280, ctx.canvas.height / 720);
  function type(value, x, y, size, weight = 500, color = ivory, align = 'left') {
    ctx.font = weight + ' ' + size + 'px "Helvetica Neue", Arial, sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.shadowColor = '#000b';
    ctx.shadowBlur = 3;
    ctx.fillText(String(value), x, y);
    ctx.shadowBlur = 0;
  }
  function wash(x, y, w, h) {
    const grad = ctx.createLinearGradient(x,y,x+w,y);
    grad.addColorStop(0,'#10120fe8'); grad.addColorStop(1,'#10120f00');
    ctx.fillStyle = grad; ctx.fillRect(x,y,w,h);
  }
  if (cut.tag === 'open' || cut.tag === 'final') {
    const final = cut.tag === 'final';
    wash(0,365,830,355);
    type(final ? 'FINAL SCORE' : 'SEARCH AND DESTROY',48,522,15,700,amber);
    type(final ? name(state.winner) + ' wins' : map.name,45,599,73,650);
    type(final ? 'USA   '+state.score.usa+'   /   '+state.score.opposition+'   Opposition' : '2 vs 2    ·    First to four rounds',49,642,22);
    ctx.restore();return;
  }
  const replay = cut.tag === 'replay';
  const score = replay ? game.rounds[state.round-1].score : state.score;
  const sec = Math.max(0,Math.ceil((state.until-game.zero-replayTime*1000)/1000));
  const clock = sec/60|0;
  wash(0,16,295,74);
  type('USA',28,49,19,600);
  type(score.usa+'  –  '+score.opposition,112,49,24,700,ivory,'center');
  type('Opposition',164,49,19,600);
  const status = replay ? 'Replay' : state.phase==='result' ? 'Round end' : state.phase==='planted' ? 'Site '+state.bomb.site : clock+':'+String(sec%60).padStart(2,'0');
  type('Round '+state.round+'    /    '+status,28,74,15,500,amber);
  const player=state.players.find(p=>p.id===who);
  if(player && mode!=='wide') {
    wash(0,623,275,72);
    type(game.name[who],28,658,32,650);
    type(name(player.team)+(mode==='pov'?'    ·    '+player.hp+' HP':''),29,682,15);
  }
  const actor=state.players.find(p=>p.alive && p.useAt!=null);
  if(actor && !replay){
    const plant=state.phase==='live';
    type(game.name[actor.id]+(plant?' planting':' defusing'),640,575,20,600,ivory,'center');
    const progress=Math.max(0,Math.min(1,(game.zero+replayTime*1000-actor.useAt)/(plant?3000:5000)));
    ctx.fillStyle='#161815aa';ctx.fillRect(572,585,136,3);ctx.fillStyle=amber;ctx.fillRect(572,585,progress*136,3);
  } else if(cut.tag==='result') type(name(state.winner)+' wins the round',640,565,28,600,ivory,'center');
  const recent=game.kills.filter(k=>k.r===state.round && k.t<=replayTime && replayTime-k.t<2.8).slice(-2);
  recent.forEach((k,i)=>type(game.name[k.src]+'  ›  '+game.name[k.dst],1252,48+i*24,17,550,ivory,'right'));
  ctx.restore();
}
