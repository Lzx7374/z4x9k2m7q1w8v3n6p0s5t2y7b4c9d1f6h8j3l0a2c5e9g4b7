// Drive only public game inputs. Never edit blocks, scores, energy or position.
export function pilot(g, config) {
  const cell = config.field.cell;
  const events = new Set();
  const p = g.player;
  const eligible = b => b && !b.indestructible && b.hardness <= p.purifyLevel;
  function next(x, y) {
    const queue = [[x,y,null]], seen = new Set([x*g.rows+y]);
    for (const [c,r,first] of queue) {
      let hits = 0;
      for (let i=c-g.sweepRadius(); i<=c+g.sweepRadius(); i++) {
        for (let j=r-g.sweepRadius(); j<=r+g.sweepRadius(); j++) {
          if (eligible(g.field[i]?.[j])) hits++;
        }
      }
      if (hits && (p.sweepCharges || g.energy.overloadRemaining)) return first ?? 'sweep';
      for (const [a,b] of [[c+1,r],[c,r+1],[c-1,r],[c,r-1]]) {
        if (a<0 || a>=g.cols || b<0 || b>=g.rows || seen.has(a*g.rows+b)) continue;
        seen.add(a*g.rows+b);
        const block = g.field[a][b], step = first ?? [a,b];
        if (eligible(block)) return step;
        if (!block) queue.push([a,b,step]);
      }
    }
    return null;
  }
  function tick(moveX=0,moveY=0,dt=1/60) {
    g.tick(dt,{moveX,moveY});
    for (const e of g.consumeEvents()) events.add(e.type);
  }
  let idle = 0;
  while (g.phase==='playing' && g.time<600 && idle<600) {
    const x=Math.floor(p.x/cell), y=Math.floor(p.y/cell);
    const target=next(x,y);
    if (!target) { idle++; tick(); continue; }
    idle=0;
    if (target==='sweep') { g.trySweep(); tick(); continue; }
    const [a,b]=target;
    for(let n=0;n<150 && g.phase==='playing';n++) {
      const dx=(a+0.5)*cell-p.x, dy=(b+0.5)*cell-p.y;
      const dist=Math.hypot(dx,dy);
      if (dist<0.001) break;
      tick(dx,dy,Math.min(1/60,dist/config.player.speed));
    }
  }
  return {clear:g.phase==='settled' && !g.breakableRemaining(), score:g.score, seconds:+g.time.toFixed(2),
    energy:+g.energy.current.toFixed(2), rank:p.purifyLevel, tiers:g.result?.tiersReached ?? null,
    left:g.breakableRemaining(), events:[...events]};
}
