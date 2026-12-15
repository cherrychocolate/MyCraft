import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import '../static/runtime-engine.js';
import '../static/timetable-engine.js';
import '../static/graphics.js';
import '../static/service-surfaces.js';

const render=globalThis.ServiceSurfaces.render;
const date='2026-12-15', clock='09:00';
const app=template=>({name:template,template,nodes:[{atomId:'O03'}]});
const run=(...widgets)=>({date,clock,status:'ready',route:'today',widgets});
const current={temperature_2m:18,weather_code:1,time:'2026-12-15T09:00',is_day:1};
const occurrences=Array.from({length:6},(_,index)=>({id:'event-'+index,date,title:'Event '+index,start:String(10+index)+':00',end:String(10+index)+':30',status:'normal'}));

test('weather app and widgets share optical v2 with explicit mock and loading semantics',()=>{
 const s={...run({id:'w'},{id:'f',kind:'forecast'},{id:'h',kind:'hourly'}),weatherSource:'模拟数据',weather:{current,location:{name:'上海'},daily:{time:[date]},hourly:{time:['2026-12-15T08:00','2026-12-15T09:00'],temperature_2m:[15,18]}}};
 const html=render(app('weather'),s);
 assert.equal((html.match(/data-design-system="optical-v2"/g)||[]).length,4);
 assert.match(html,/standard-widget-value">18</);
 assert.match(html,/模拟天气/);
 assert.match(html,/data-arg="weather-hourly"/);
 assert.match(html,/data-arg="weather-daily"/);
 assert.doesNotMatch(html,/datetime="2026-12-15T08:00"/);
 assert.match(render(app('weather'),{...s,route:'weather-hourly'}),/data-focus-scroll="weather-hourly"/);
 assert.match(render(app('weather'),{...s,route:'weather-daily'}),/data-focus-scroll="weather-daily"/);
 const empty=render(app('weather'),run({id:'w'}));
 assert.match(empty,/暂无天气数据/);
 assert.doesNotMatch(empty,/NaN°|undefined°/);
});
test('calendar shows true count, compact boards and no writes while reading a live calendar',()=>{
 const s={...run({id:'next',kind:'schedule',size:'medium'},{id:'day',kind:'schedule',size:'large'}),calendarMode:'live',calendar:occurrences};
 const html=render(app('calendar'),s);
 assert.equal((html.match(/data-design-system="optical-v2"/g)||[]).length,3);
 assert.match(html,/6 项安排/);
 assert.match(html,/aria-label="下一项日程"/);
 assert.match(html,/aria-label="今日日程"/);
 assert.doesNotMatch(html,/DAILY \/ PLANNER|日程管理|data-action="add-task"/);
 const board=html.match(/<article[^>]+data-widget="day"[\s\S]*?<\/article>/)[0];
 assert.equal((board.match(/<li\b/g)||[]).length,6);
 assert.equal((board.match(/tabindex="0"/g)||[]).length,1);
 assert.doesNotMatch(board,/<button\b/);
});
test('source-pinned prompts on both runtimes carry the same Optical V2 constraints',()=>{
 for(const rel of ['../model_gateway.py','../../lego-os-online/src/prompts.mjs']){
   const text=readFileSync(new URL(rel,import.meta.url),'utf8');
   assert.match(text,/Optical V2 标准服务：沿用统一中性透光材质/);
   assert.match(text,/看板每卡一个默认焦点，只放摘要/);
 }
});

test('standard calendar presents the nearest meeting once without invented location',()=>{
 const html=render(app('calendar'),{...run(),calendarMode:'live',calendar:occurrences.slice(0,1)});
 assert.equal((html.match(/data-action="detail"/g)||[]).length,1);
 assert.doesNotMatch(html,/地点未填写/);
});
test('01 uses the same atmospheric sky on the window and primary widget',()=>{
 for(const [hour,code,day,mood] of [[12,1,1,'day'],[18,1,1,'evening'],[22,0,0,'night'],[12,95,1,'storm']]){
  const daily={time:[date],temperature_2m_min:[12],temperature_2m_max:[23],sunrise:[date+'T06:00'],sunset:[date+'T18:00']};
  const html=render(app('weather'),{...run({id:'w'}),weather:{daily,current:{...current,time:date+'T'+hour+':00',weather_code:code,is_day:day}}});
  assert.equal((html.match(/class="atmo-hero"/g)||[]).length,2);
  assert.ok(html.includes('data-mood="'+mood+'"'));
  assert.match(html,/beeper-sky arc/);
  assert.match(html,/class="atmo-day"/);
  assert.doesNotMatch(html,/temperature-trend/);
 }
});
