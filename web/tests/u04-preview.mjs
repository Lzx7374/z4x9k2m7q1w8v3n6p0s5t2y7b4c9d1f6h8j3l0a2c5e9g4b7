// Vite dev-only harness: no registration in the main game or APK.
import { TIDE_TRIAL as def, startTideTrial } from '../src/core/eventLevels';
import { canEnterEvent, loadEventBest } from '../src/core/event';
import { Renderer } from '../src/render/renderer';
import { Hud } from '../src/ui/hud';
import { Keyboard } from '../src/input/keyboard';
import { Sfx } from '../src/audio/sfx';
const el = selector => document.querySelector(selector);
const renderer = new Renderer();
await renderer.init(el('#app'));
const hud = new Hud(document.body), kb = new Keyboard(), sfx = new Sfx();
const date = () => new Date(2027,1,Number(el('#day').value));
let run, paused = false;
function menu(message) {
  run = null;
  kb.clear();
  hud.setPaused(false);
  hud.setVisible(false);
  el('main').hidden = false;
  if (message) el('#outcome').textContent = message;
  const ready = canEnterEvent(def,el('#pass').checked,date());
  el('#best').textContent = '试玩最佳：' + loadEventBest(def.id,def.levelId);
  el('#begin').disabled = !ready;
  el('#begin').textContent = ready ? '开始挑战' : '当前不可进入';
}
function start() {
  run = startTideTrial(el('#pass').checked,date());
  if (!run) return menu();
  paused = false;
  kb.clear();
  hud.setPaused(false);
  hud.setLevelName('晶潮试航 · 试玩');
  hud.setVisible(true);
  el('main').hidden = true;
  renderer.reset(run.game.level);
}
function pause() {
  if (!run) return;
  kb.clear();
  paused = !paused;
  hud.setPaused(paused);
}
el('#day').onchange = el('#pass').onchange = () => menu();
el('#begin').onclick = start;
kb.mouseEnabled = !hud.isTouch;
hud.onModeChange = m => { kb.mouseEnabled = m==='pc'; };
kb.onSweep = hud.onTouchSweep = () => { if (!paused) run?.game.trySweep(); };
kb.onDash = hud.onTouchDash = () => { if (!paused) run?.game.tryDash(); };
kb.onPause = hud.onTouchPause = hud.onResume = pause;
kb.onRestart = hud.onRestart = () => { if (run) start(); };
hud.onExitToMenu = () => menu('已退出，本局不计分。');
hud.onSoundToggle = () => { sfx.muted = !sfx.muted; hud.setSoundMuted(sfx.muted); };
document.addEventListener('visibilitychange',()=>{ if(document.hidden && !paused) pause(); });
kb.attach();
menu();
let last = performance.now();
function frame(now) {
  const dt = Math.min(.05,(now-last)/1000);
  last = now;
  if (run && !paused) {
    const g = run.game;
    g.tick(dt,{moveX:kb.moveX || hud.joyX,moveY:kb.moveY || hud.joyY});
    for (const event of g.consumeEvents()) {
      renderer.handleEvent(event,g);
      hud.handleEvent(event);
      sfx.handleEvent(event,1);
    }
    renderer.render(g,dt);
    hud.update(g);
    if (g.result) {
      const result = run.finish(g.energy.current > 0 && g.breakableRemaining()===0);
      const label = {saved:'清场',unavailable:'成绩无法保存',skipped:'未计入最佳'}[result.status];
      menu(label+' · 本局 '+g.score+' 分 · '+g.result.tiersReached+'/3 档');
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
