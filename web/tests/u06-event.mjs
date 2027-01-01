// Run from the web directory: node --test tests/u06-event.mjs
import assert from 'node:assert/strict';
import { test, after, beforeEach } from 'node:test';
import { createServer } from 'vite';
const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null } });
after(() => server.close());
const core = name => server.ssrLoadModule('/src/core/' + name + '.ts');
const { isEventActive, loadEventBest, saveEventBest, EVENT_KEY } = await core('event');
const { TIDE_TRIAL: def, startTideTrial } = await core('eventLevels');
const { LEVELS } = await core('levels');
const { saveProgress, loadProgress, freshProgress } = await core('progress');
const id = def.id, lv = def.levelId, start = +new Date(2027, 1, 5), end = +new Date(2027, 1, 19);
const data = new Map();
beforeEach(() => {
  data.clear();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,v), removeItem: k => data.delete(k),
  }});
});
test('local calendar boundaries and clock changes', () => {
  for (const [t, ok] of [[start-1,false],[start,true],[end-1,true],[end,false],[end+1,false],[start,true]]) {
    assert.equal(isEventActive(def, new Date(t)), ok);
    assert.equal(!!startTideTrial(true,t), ok);
  }
  assert.equal(startTideTrial(false,start), null);
  assert.equal(isEventActive({...def, endAt:'2027-02-30'},start),false);
  assert.equal(isEventActive({...def, startAt:def.endAt},start),false);
  assert.equal(isEventActive(def,NaN),false);
});
test('fixed layout, independent game objects, no campaign registration', () => {
  assert.ok(!LEVELS.some(l => l.id === lv));
  const a = startTideTrial(true,start).game, b = startTideTrial(true,end-1).game;
  assert.notEqual(a,b);
  const layout = g => g.field.map(col => col.map(block => block?.kind));
  assert.deepEqual(layout(a),layout(b));
  assert.deepEqual(a.boosts,b.boosts);
  assert.equal(a.boosts.length,5);
});
test('fresh install, old save, repeated attempts, independent records, data reset', () => {
  assert.equal(loadEventBest(id,lv),0);
  const old = {unlocked:24,best:{'4-6':1000},storySeen:{prologue:true}};
  saveProgress(old);
  const before = data.get('crystalroute.progress.v1');
  for (const n of [9,3,20,20,5]) saveEventBest(id,lv,n);
  saveEventBest(id,'evt_other',25);
  saveEventBest('event_other',lv,30);
  assert.equal(loadEventBest(id,lv),20);
  assert.equal(loadEventBest(id,'evt_other'),25);
  assert.equal(loadEventBest('event_other',lv),30);
  assert.equal(data.get('crystalroute.progress.v1'),before);
  assert.deepEqual(loadProgress(),old);
  saveProgress({...old,unlocked:3});
  assert.equal(loadEventBest(id,lv),20);
  data.clear();
  assert.deepEqual(loadProgress(),freshProgress());
  assert.equal(loadEventBest(id,lv),0);
});
test('no write before settlement or after energy loss', () => {
  const run = startTideTrial(true,start);
  assert.equal(run.finish(true).status,'skipped');
  for(let i=0;i<130*30;i++) run.game.tick(1/30,{moveX:0,moveY:0});
  assert.equal(run.game.phase,'settled');
  assert.ok(run.game.breakableRemaining()>0);
  assert.equal(run.finish(true).status,'skipped');
  assert.equal(data.size,0);
});
test('invalid inputs and malformed saves never overwrite history', () => {
  for(const n of [-1,NaN,Infinity,0.2,2**54,'88']) assert.equal(saveEventBest(id,lv,n),null);
  for(const k of ['','constructor','__proto__','toString']) assert.equal(saveEventBest(k,lv,5),null);
  for(const raw of ['{','null','[]','{"bad":{"id":-1}}']) {
    data.set(EVENT_KEY,raw);
    assert.equal(loadEventBest(id,lv),0);
    assert.equal(saveEventBest(id,lv,42),null);
    assert.equal(data.get(EVENT_KEY),raw);
  }
});
test('storage unavailable or full', () => {
  saveEventBest(id,lv,42);
  localStorage.setItem = () => {throw Error('quota')};
  assert.equal(saveEventBest(id,lv,55),null);
  assert.equal(loadEventBest(id,lv),42);
  localStorage.getItem = () => {throw Error('blocked')};
  assert.equal(loadEventBest(id,lv),0);
  assert.equal(saveEventBest(id,lv,55),null);
});

test('actual clear after entry, no campaign mutation, reopen same event', async () => {
  const { pilot } = await import('./t40-pilot.mjs');
  const { CONFIG } = await core('config');
  saveProgress({unlocked:1,best:{prologue:123},storySeen:{prologue:true}});
  const old=data.get('crystalroute.progress.v1');
  const run=startTideTrial(true,end-1);
  const result=pilot(run.game,CONFIG);
  assert.equal(result.clear,true);
  assert.equal(startTideTrial(true,end),null);
  assert.equal(run.finish(false).status,'skipped');
  assert.equal(loadEventBest(id,lv),0);
  assert.deepEqual(run.finish(true),{status:'saved',best:result.score});
  assert.equal(loadEventBest(id,lv),result.score);
  assert.equal(data.get('crystalroute.progress.v1'),old);
});
