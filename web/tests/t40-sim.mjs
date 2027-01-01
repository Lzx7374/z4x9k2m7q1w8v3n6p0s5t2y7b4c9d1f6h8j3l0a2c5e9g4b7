import { createServer } from 'vite';
import { pilot } from './t40-pilot.mjs';
import { readFileSync } from 'node:fs';
const server = await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null}});
const core = name => server.ssrLoadModule('/src/core/' + name + '.ts');
try {
  const { LEVELS, TUTORIAL_STEPS } = await core('levels');
  const { TIDE_LEVEL, eventRandom } = await core('eventLevels');
  const { Game } = await core('game');
  const { CONFIG } = await core('config');
  const { connectivityOK } = await core('grid');
  const { STORIES } = await core('story');
  const batch = JSON.parse(readFileSync(new URL('../../资料/U05-候选关卡.json',import.meta.url),'utf8'));
  const levels = [...LEVELS, TIDE_LEVEL, ...batch];
  if (new Set(levels.map(l=>l.id)).size!==levels.length) throw Error('Duplicate ID');
  const runs=[];
  for (const level of levels) {
    for(const delta of [0,1,2]) {
      const seed=(level.layout.seed ?? 1)+delta;
      const g=new Game(eventRandom(seed),level);
      const connected=connectivityOK(g.field);
      const counts = ['stubborn','starCore','dazzle'].map(kind=>g.field.flat().filter(b=>b?.kind===kind).length);
      counts.push(g.boosts.length);
      runs.push({id:level.id,seed,connected,counts,...pilot(g,CONFIG)});
    }
  }
  console.log(JSON.stringify({levels,STORIES,TUTORIAL_STEPS,CONFIG,runs}));
} finally { await server.close(); }
