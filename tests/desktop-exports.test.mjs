import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import JSZip from 'jszip';
import { presentation } from '../server/presentation.mjs';
import { Store } from '../server/store.mjs';

test('PowerPoint export uses a white background without decorative shapes', async () => {
  const zip = await JSZip.loadAsync(await presentation([{title:'Проверка',bullets:['Первый тезис']}]));
  const slide = await zip.file('ppt/slides/slide1.xml').async('string');
  assert.match(slide, /<p:bg>[\s\S]*?<a:srgbClr val="FFFFFF"/);
  assert.doesNotMatch(slide, /16665B|F5F7F5/);
  assert.match(slide, /Первый тезис/);
});

test('the text style option is stored only for the style scenario', () => {
  const store = new Store();
  const input = {scope:'document',text:'Исходный документ',style:'poetic'};
  const style = store.task(store.pair({panelId:randomUUID(),title:'Стиль'}),{...input,scenario:'style'});
  const summary = store.task(store.pair({panelId:randomUUID(),title:'Сводка'}),{...input,scenario:'summary'});
  assert.equal(style.style,'poetic');
  assert.equal(summary.style,undefined);
});

test('a fresh panel session can export a recovered presentation without rerunning the model', async () => {
  const {start}=await import('../server/main.mjs');
  const app=await start({port:0,verifyPeer:async()=>true});
  try {
    async function post(path,body,token){
      return fetch(app.url+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
    }
    const pair=await (await post('/pair',{panelId:randomUUID(),title:'Презентация'})).json();
    const result={kind:'slides',slides:[{title:'Восстановлено',bullets:['Тезис']}]};
    assert.equal((await post('/results/draft',{result})).status,401);
    const draftResponse=await post('/results/draft',{result},pair.pluginToken);
    assert.equal(draftResponse.status,200);
    const draft=await draftResponse.json();
    assert.equal(app.worker.pending().length,0);
    const exported=await fetch(app.url+'/tasks/'+draft.id+'/export',{headers:{Authorization:'Bearer '+pair.pluginToken}});
    assert.equal(exported.status,200);
    const zip=await JSZip.loadAsync(await exported.arrayBuffer());
    assert.match(await zip.file('ppt/slides/slide1.xml').async('string'),/Восстановлено/);
  }finally{await app.close();}
});
