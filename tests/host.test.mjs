import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {randomUUID} from 'node:crypto';
import {start} from '../server/main.mjs';import {createHostHooks} from '../server/host-tools.mjs';
import {z} from 'zod/v4';
import '../plugin/format-model.js';
for (const backend of ['multitool', 'gigacowork']) test(`${backend}: tool callbacks in another workspace use only the assigned session`, async () => {
  const app = await start({ port: 0, backend });
  const folder = await mkdtemp(join(tmpdir(), 'r7-host-workspaces-'));
  const listenerSlot = {};
  const chat = 'office-session';
  let owner, other, prompted;
  const prompt = new Promise(resolve => { prompted = resolve; });
  try {
    owner = await createHostHooks({ directory: folder, client: { session: {
      async create() { return { data: { id: chat } }; },
      async promptAsync() { prompted(); return { response: { ok: true } }; }
    } } }, () => app, { listenerSlot });
    other = await createHostHooks({ directory: join(folder, 'other'), client: {} }, () => app, { listenerSlot });
    await owner.listenAutomatically();
    const panel = app.store.pair({ panelId: randomUUID(), title: 'Вопросы' });
    const task = app.store.task(panel, { scenario: 'questions', scope: 'document', text: '8 книг.', prompt: 'Сколько?' });
    await Promise.race([prompt, new Promise((_,reject) => {
      const deadline=setTimeout(()=>reject(Error(backend+' did not receive the prompt')),4000);
      deadline.unref();
    })]);
    assert.equal(task.state, 'working');
    const invoke = async (name,args,sessionID=chat) =>
      JSON.parse(await other.tool[name].execute(args,{sessionID}));
    assert.equal((await invoke('r7_ai_host_get_task',{taskId:task.id},'another-chat')).ok,false);
    assert.equal((await invoke('r7_ai_host_get_task',{taskId:randomUUID()})).ok,false);
    const read=await invoke('r7_ai_host_get_task',{taskId:task.id});
    assert.equal(read.id,task.id,read.error);
    assert.equal(read.text,'8 книг.');
    assert.equal((await invoke('r7_ai_host_submit_result',{
      taskId:task.id,result:{kind:'text',text:'8 книг.'}
    })).delivered,true);
    assert.equal(task.state,'ready');
    await owner.dispose();
    owner=undefined;
    assert.equal((await invoke('r7_ai_host_get_task',{taskId:task.id})).ok,false);
  }finally{
    await other?.dispose();
    await owner?.dispose();
    await app.close();
    await rm(folder,{recursive:true,force:true});
  }
});

test('stalled embedded listener moves an old queued task to an actionable error', async () => {
  const app = await start({ port: 0, ensureListener: async () => {} });
  try {
    const panel = app.store.pair({ panelId: randomUUID(), title: 'Вопросы' });
    const create = () => app.store.task(panel, { scenario: 'questions', scope: 'document', text: '8 книг.', prompt: 'Сколько?' });
    const task = create();
    const read = async () => (await fetch(app.url + '/tasks/' + task.id, {
      headers: { Authorization: 'Bearer ' + panel.pluginToken }
    })).json();
    assert.equal((await read()).state, 'queued');
    task.created -= 60000;
    const expired = await read();
    assert.equal(expired.state, 'failed');
    assert.match(expired.error, /не забрал задачу/);
    assert.equal(create().state, 'queued');
  } finally { await app.close(); }
});

test('MultiTool reports rejected prompts and assistant timeouts, then answers the next task', async () => {
  const app = await start({ port: 0 });
  const folder = await mkdtemp(join(tmpdir(), 'r7-multitool-timeout-'));
  const chat = 'multitool-office';
  let hooks, prompts = 0;
  const delay = () => new Promise(resolve => setTimeout(resolve, 50));
  async function until(check) {
    for (let i = 0; i < 100; i++) {
      if (check()) return;
      await delay();
    }
    assert.fail('Timed out waiting for the task transition');
  }
  try {
    hooks = await createHostHooks({ directory: folder, client: { session: {
      async create() { return { data: { id: chat } }; },
      async promptAsync() {
        prompts++;
        if (prompts === 1) return { error: { name: 'ProviderAuthError', data: {} } };
        return { response: { ok: true } };
      }
    } } }, () => app);
    await hooks.listenAutomatically();
    const panel = app.store.pair({ panelId: randomUUID(), title: 'Вопросы' });
    const task = () => app.store.task(panel, { scenario: 'questions', scope: 'document', text: 'В зале было 8 книг.', prompt: 'Сколько книг?' });
    const rejected = task();
    await until(() => rejected.state === 'failed');
    assert.match(rejected.error, /отклонил доступ к модели/);
    const timedOut = task();
    await until(() => prompts === 2);
    const emitTimeout = (sessionID, created) => hooks.event({ event: { type: 'message.updated', properties: { info: {
      role: 'assistant', sessionID, time: { created }, error: { name: 'MessageAbortedError', data: { message: 'Timed out after 90 seconds' } }
    } } } });
    await emitTimeout('some-other-chat', Date.now());
    await emitTimeout(chat, 0);
    assert.equal(timedOut.state, 'working');
    await emitTimeout(chat, Date.now());
    assert.equal(timedOut.state, 'failed');
    assert.match(timedOut.error, /служебн.*таймауту/i);
    const snapshot=await (await fetch(app.url+'/tasks/'+timedOut.id,{headers:{Authorization:'Bearer '+panel.pluginToken}})).json();
    assert.deepEqual(snapshot.diagnostics.map(item=>item.stage),['claimed','prompt_started','prompt_accepted','assistant_started','assistant_error']);
    assert.equal(snapshot.claim,undefined);
    const next = task();
    await until(() => prompts === 3);
    const reply = JSON.parse(await hooks.tool.r7_ai_host_submit_result.execute(
      { taskId: next.id, result: { kind: 'text', text: 'В зале было 8 книг.' } }, { sessionID: chat }));
    assert.equal(reply.delivered, true, reply.error);
    assert.equal(next.state, 'ready');
    const finished=await (await fetch(app.url+'/tasks/'+next.id,{headers:{Authorization:'Bearer '+panel.pluginToken}})).json();
    assert.deepEqual(finished.diagnostics.map(item=>item.stage),['claimed','prompt_started','prompt_accepted','result_submitted','result_saved']);
  } finally {
    await hooks?.dispose();
    await app.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test('office session denies other tools and reports generator errors to R7 without prompting', async () => {
  const app = await start({ port: 0 });
  const folder = await mkdtemp(join(tmpdir(), 'r7-office-permissions-'));
  const serviceId = 'office-chat';
  let hooks, permissions;
  let prompted = 0;
  const rejected = [];
  try {
    hooks = await createHostHooks({
      directory: folder,
      client: {
        session: {
          async create({ body }) {
            permissions = body.permission;
            return { data: { id: serviceId } };
          },
          async promptAsync() { prompted++; return { response: { ok: true } }; }
        },
        permission: { async reply(request) { rejected.push(request); } }
      }
    }, () => app);
    await hooks.listenAutomatically();
    assert.deepEqual(permissions[0], { permission: '*', pattern: '*', action: 'deny' });
    assert.ok(permissions.some(rule => rule.permission === 'gigachat_image' && rule.action === 'allow'));
    assert.ok(!permissions.some(rule => rule.permission === 'bash' && rule.action === 'allow'));
    const session = app.store.pair({ panelId: randomUUID(), title: 'Презентация' });
    async function image() {
      const before = prompted;
      const task = app.store.task(session, { scenario: 'image', scope: 'document', text: '', prompt: 'Книга' });
      for (let i = 0; i < 60 && prompted === before; i++) await new Promise(resolve => setTimeout(resolve, 100));
      assert.equal(prompted, before + 1);
      assert.equal(task.state, 'working');
      return task;
    }
    const first = await image();
    await hooks.event({ event: { type: 'permission.asked', properties: { id: 'other', sessionID: 'different-chat' } } });
    assert.equal(first.state, 'working');
    assert.equal(rejected.length, 0);
    const toolError = (start, error = 'The operation was aborted due to timeout', id=randomUUID()) => ({ event: { type: 'message.part.updated', properties: {
      part: { id, sessionID: serviceId, type: 'tool', tool: 'gigachat_image',
        state: { status: 'error', error, time: { start } } }
    } } });
    await hooks.event(toolError(0));
    assert.equal(first.state, 'working');
    await hooks.event(toolError(Date.now()));
    assert.equal(first.state, 'failed');
    assert.match(first.error, /Генератор изображений не успел ответить/);
    const idle = {event:{type:'session.idle',properties:{sessionID:serviceId}}};
    const connectionError='fetch failed: Connect Timeout Error (attempted address: gateway:443, timeout: 20000ms)';
    const recovering=await image();
    const beforeRetry=prompted;
    const firstAttempt=toolError(Date.now(),connectionError);
    await hooks.event(firstAttempt);
    await hooks.event(firstAttempt);
    assert.equal(recovering.state,'working');
    assert.match(recovering.progress.at(-1).message,/Автоматически повторяем один раз/);
    assert.equal(prompted,beforeRetry);
    const toolReply=JSON.parse(await hooks.tool.r7_ai_host_fail_task.execute(
      {taskId:recovering.id,reason:connectionError},{sessionID:serviceId}));
    assert.equal(toolReply.retryScheduled,true);
    await Promise.all([hooks.event(idle),hooks.event(idle)]);
    await hooks.event(firstAttempt);
    assert.equal(prompted,beforeRetry+1);
    const submitted=JSON.parse(await hooks.tool.r7_ai_host_submit_result.execute({
      taskId:recovering.id,result:{kind:'image',data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/sQAAAAASUVORK5CYII='}
    },{sessionID:serviceId}));
    assert.equal(submitted.ok,true,submitted.error);
    assert.equal(recovering.state,'ready');
    const repeated=await image();
    const attempts=prompted;
    await hooks.event(toolError(Date.now(),connectionError));
    await hooks.event(idle);
    await hooks.event(toolError(Date.now(),connectionError));
    await hooks.event(idle);
    assert.equal(prompted,attempts+1);
    assert.equal(repeated.state,'failed');
    assert.match(repeated.error,/Не удалось подключиться к шлюзу генерации/);
    const second = await image();
    await hooks.event(toolError(Date.now(), 'HTTP 429 {"error":{"code":"image_daily_limit","reset_at":"2026-11-27T21:00:00.000Z","limit":40}}'));
    assert.equal(second.state, 'failed');
    assert.match(second.error, /суточный лимит в 40 генераций.*28 ноября.*00:00 по Москве/);
    const third = await image();
    await hooks.event({ event: { type: 'permission.asked', properties: { id: 'office-request', sessionID: serviceId } } });
    assert.equal(third.state, 'failed');
    assert.deepEqual(rejected.map(({ path, body }) => [path.requestID, body.reply]), [['office-request', 'reject']]);
  } finally {
    await hooks?.dispose();
    await app.close();
    await rm(folder, { recursive: true });
  }
});

test('встроенный Host забирает задачу и доставляет результат через MCP при сбое внутреннего HTTP',async()=>{
  const app=await start({port:0}),folder=await mkdtemp(join(tmpdir(),'r7-ai-host-test-'));let hooks;
  const fetchHttp=globalThis.fetch;
  globalThis.fetch=(url,options)=>{
    const target=new URL(url);
    if(target.origin===app.url&&(target.pathname==='/mcp'||target.pathname.startsWith('/host/'))) {
      return Promise.reject(Error('Внутренний HTTP недоступен'));
    }
    return fetchHttp(url,options);
  };
  try{const prompts=[];hooks=await createHostHooks({directory:folder,client:{session:{promptAsync:async request=>{prompts.push(request);return {response:{ok:true}};}}}},()=>app);
    for(const tool of Object.values(hooks.tool))assert.doesNotThrow(()=>z.toJSONSchema(z.object(tool.args)),'Host tools must use compatible Zod 4 schemas');
    const s=app.store.pair({panelId:randomUUID(),title:'Исходная вкладка'}),other=app.store.pair({panelId:randomUUID(),title:'Другая вкладка'});
    const t=app.store.task(s,{scenario:'summary',scope:'document',text:'Данные для суммаризации'});
    const qa=app.store.pair({panelId:randomUUID(),title:'Изолированный QA',testing:true});
    const qaTask=app.store.task(qa,{scenario:'summary',scope:'document',text:'Тестовый ответ доставляет SDK, а не реальная модель'});
    const pending=await(await fetchHttp(app.url+'/host/pending',{headers:{Authorization:'Bearer '+app.hostToken}})).json();
    assert.ok(pending.some(p=>p.id===t.id));assert.ok(!pending.some(p=>p.id===qaTask.id),'Live host must not consume test fixtures');
    const context={sessionID:'host-chat'};await hooks.tool.r7_ai_host_listen.execute({},context);
    for(let n=0;n<40&&!prompts.length;n++)await new Promise(r=>setTimeout(r,100));assert.equal(prompts.length,1);assert.match(prompts[0].body.parts[0].text,/Исходная вкладка/);
    const got=JSON.parse(await hooks.tool.r7_ai_host_get_task.execute({},context));assert.equal(got.id,t.id);assert.equal(got.text,'Данные для суммаризации');assert.equal(got.mcpToken,undefined);assert.equal(got.claim,undefined);
    await hooks.tool.r7_ai_host_progress.execute({taskId:t.id,message:'Готовлю краткий ответ'},context);
    await hooks.tool.r7_ai_host_submit_result.execute({taskId:t.id,result:{kind:'text',text:'Краткий ответ'}},context);
    assert.equal(app.store.find(s,t.id).state,'ready');assert.equal(other.tasks.length,0);assert.equal(t.progress[0].message,'Готовлю краткий ответ');
    assert.equal((await fetchHttp(app.url+'/host/pending')).status,401);
  }finally{globalThis.fetch=fetchHttp;await hooks?.event({event:{type:'session.deleted',properties:{info:{id:'host-chat'}}}});await app.close();await rm(folder,{recursive:true});}
});

test('format: явная схема, JSON ошибки MCP и исправленный ответ в той же задаче',async()=>{
  const app=await start({port:0}),folder=await mkdtemp(join(tmpdir(),'r7-format-host-'));let hooks;
  try{
    let prompts=0;
    hooks=await createHostHooks({directory:folder,client:{session:{promptAsync:async()=>{prompts++;return {response:{ok:true}};}}}},()=>app);
    const schema=z.toJSONSchema(z.object(hooks.tool.r7_ai_host_submit_result.args));
    assert.ok(schema.properties.result.properties.profile.properties.body.properties.font);
    const s=app.store.pair({panelId:randomUUID(),title:'QA format'}),profile=globalThis.AIFormat.profile('academic','forest'),sourceBlocks=[{type:'paragraph',text:'Текст без изменения фактов'}];
    const t=app.store.task(s,{scenario:'format',scope:'document',text:'Текст без изменения фактов',formatting:{profile,sourceBlocks,protectedIds:[],allowStructure:true}}),ctx={sessionID:'format-chat'};
    await hooks.tool.r7_ai_host_listen.execute({},ctx);for(let i=0;i<40&&!prompts;i++)await new Promise(r=>setTimeout(r,100));assert.equal(prompts,1);
    const task=JSON.parse(await hooks.tool.r7_ai_host_get_task.execute({},ctx));assert.deepEqual(task.resultContract.resultTemplate.profile,profile);
    // Actual SDK validation returns plain text; the host must not JSON.parse it blindly.
    const bad=JSON.parse(await hooks.tool.r7_ai_host_submit_result.execute({taskId:t.id,result:{kind:'formatted',profile:{body:{size:'large'}},blocks:sourceBlocks}},ctx));
    assert.equal(bad.ok,false);assert.match(bad.error,/size|number/);assert.doesNotMatch(bad.error,/not valid JSON/);assert.equal(t.state,'working');
    const wrong=JSON.parse(await hooks.tool.r7_ai_host_submit_result.execute({taskId:t.id,result:{kind:'text',text:'Заголовки готовы'}},ctx));assert.equal(wrong.ok,false);assert.match(wrong.error,/структурированный/);
    const blocks=[{type:'heading',level:1,text:'Заголовок'},{type:'paragraph',text:'Текст без изменения фактов'}];
    const ok=JSON.parse(await hooks.tool.r7_ai_host_submit_result.execute({taskId:t.id,result:{kind:'formatted',profile:{headings:[{level:1,underline:true}]},blocks}},ctx));
    assert.equal(ok.ok,true);assert.equal(t.state,'ready');assert.equal(t.result.profile.body.font,'Times New Roman');assert.equal(t.result.profile.headings.length,9);assert.equal(t.result.profile.headings[0].underline,true);assert.deepEqual(t.result.blocks,blocks);
  }finally{await hooks?.event({event:{type:'session.deleted',properties:{info:{id:'format-chat'}}}});await app.close();await rm(folder,{recursive:true});}
});
