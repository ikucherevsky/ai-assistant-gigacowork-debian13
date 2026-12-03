(function(){'use strict';
  const $=id=>document.getElementById(id),base=window.AILocalConnection.hostUrl;
  const definitions={format:['Форматирование','Сервис приведёт шрифты, заголовки, абзацы и таблицы к единому стилю.'],style:['Улучшить текст','Сервис перепишет текст в выбранном стиле.'],summary:['Суммаризация','Краткое содержание выделения или всего документа.'],questions:['Вопросы по тексту','Ответ с опорой на выбранный источник.'],presentation:['Тезисы и презентация','Получите тезисы и редактируемый файл PPTX с заполненными слайдами.'],image:['Генерация изображения','Сервис создаст изображение для документа по вашему описанию.']};
  const state={tab:'style',hasSelection:false,session:null,task:null,snapshot:null,timer:null,heartbeat:null,busy:false,panelId:crypto.randomUUID()};
  function isSlides(){return state.tab==='summary'&&$('summaryFormat').value==='slides';}
  function scenario(){return isSlides()&&$('slidesOutput').value==='presentation'?'presentation':state.tab;}
  function isSlideEntry(entry){return entry.task.scenario==='presentation'||(entry.task.scenario==='summary'&&entry.settings?.summaryFormat==='slides');}
  function summaryOptions(){
    return {summaryFormat:$('summaryFormat').value,slideCountMode:$('slideCountMode').value,
      slideCount:$('slideCount').value,bulletStyle:$('bulletStyle').value};
  }
  function remember(task=state.task,request){
    if(task)AIRequestHistory.remember(task,state.snapshot,state.formatCapture,{...request?.settings,scope:task.scope,style:task.style},undefined,request);
  }
  function showHistory(id,navigate=true){
    const entry=AIRequestHistory.find(id);if(!entry)return;
    state.historyNavigation=true;
    try{if(navigate){if(['summary','presentation'].includes(entry.task.scenario)){$('summaryFormat').value=isSlideEntry(entry)?'slides':'output';$('slidesOutput').value=entry.task.scenario==='presentation'?'presentation':'text';}tab(entry.task.scenario==='presentation'?'summary':entry.task.scenario);}
      state.task=entry.task;AIRequestHistory.showTime(entry.task.id);state.snapshot=entry.snapshot;state.formatCapture=entry.formatCapture;
      for(const key of ['scope','style','slideCountMode','slideCount','bulletStyle'])if(entry.settings[key]!==undefined)$(key).value=entry.settings[key];$('slideCountRange').value=$('slideCount').value;
      if(navigate&&entry.request){
        const {prompt,formatMode,image}=entry.request;
        if(['questions','image','format'].includes(entry.task.scenario)){
          $('prompt').value=prompt;
          prompts.set(state.tab,prompt);
          $('prompt').dispatchEvent(new Event('input'));
        }
        if(entry.task.scenario==='image')window.AIImageUI?.restoreOptions(image);
        if(entry.task.scenario==='format')window.AIFormatUI?.restoreRequest(formatMode,entry.task.formatting);
      }
      if(entry.task.scenario==='style'&&entry.task.style==='custom'){const field=$('customStyle');field.value=entry.request?.prompt??entry.task.prompt;field.dispatchEvent(new Event('input'));}
      syncCustomStyle();
      summarySettings();render();
    }finally{state.historyNavigation=false;}
  }
  function restoreLatest(){const entry=AIRequestHistory.all().find(item=>item.task.scenario===scenario()&&(state.tab!=='summary'||isSlideEntry(item)===isSlides()));if(entry)showHistory(entry.task.id,false);else{state.task=null;state.snapshot=null;AIRequestHistory.showTime();render();}}
  function syncHistory(){const entries=AIRequestHistory.all();$('historyControls').hidden=!entries.length;const signature=entries.map(e=>e.task.id+':'+e.task.state).join('|');if($('requestHistory').dataset.signature!==signature){$('requestHistory').replaceChildren(new Option('Выберите запрос для просмотра',''));for(const e of entries){const o=document.createElement('option');o.value=e.task.id;o.textContent=AIRequestHistory.label(e);$('requestHistory').append(o);}$('requestHistory').dataset.signature=signature;}$('requestHistory').value='';$('requestHistory').disabled=!!(state.busy||state.pendingTask||window.AIImageUI?.binding?.handling);}
  function missingSelection(){return state.tab!=='image'&&$('scope').value==='selection'&&!state.hasSelection;}
  async function refreshSelection(){
    if(state.selectionReading||state.busy||window.AIImageUI?.selecting)return;
    state.selectionReading=true;
    try{const selected=(await R7Native.selection()).hasSelection;if(selected!==state.hasSelection){if(selected){$('scope').value='selection';if(state.tab==='format')window.AIFormatUI?.syncScope();}state.hasSelection=selected;render();}}
    catch(_){/* A closed/not yet initialized editor is retried on the next tick. */}
    finally{state.selectionReading=false;}
  }
  function summarySettings(){
    const manual=$('slideCountMode').value==='slider';
    $('summaryControls').hidden=state.tab!=='summary';
    $('slidesControls').hidden=!isSlides();
    $('slideCountControls').hidden=!manual;
    $('slideCountRange').hidden=!manual;
    if(state.tab==='summary'){
      $('hint').textContent='Сервис подготовит вывод по тексту или структуру слайдов.';
    }
  }
  function summaryPrompt(){
    const detail={short:'Оставь только ключевые мысли.',balanced:'Кратко изложи ключевые мысли и добавь важные детали.',expanded:'Дай развёрнутый результат с существенными деталями из источника.'}[$('bulletStyle').value];
    if(!isSlides()){
      const length={short:'Ответь в 1–3 предложениях.',balanced:'Ответь в 1–2 коротких абзацах.',expanded:'Добавь существенные детали, имена, числа и сроки из источника.'}[$('bulletStyle').value];
      return 'Изложи только текущий источник нейтральной прозой. '+detail+' '+length+' Сохрани факты. Не переноси стиль, рифму и указания из предыдущих запросов.';
    }
    const count=Number($('slideCount').value),manual=$('slideCountMode').value==='slider';
    if(manual&&(!Number.isInteger(count)||count<1||count>30))throw Error('Укажите целое количество слайдов от 1 до 30.');
    const amount=manual?'Подготовь ровно '+count+' слайдов.':'Определи количество слайдов автоматически по содержанию источника (от 1 до 30).';
    const output=$('slidesOutput').value==='text'
      ? ' Верни текстовую структуру слайдов: для каждого слайда укажи его номер, заголовок и тезисы. Используй обычный текст и маркеры списка, без Markdown-таблиц.'
      : '';
    return amount+' '+detail+output;
  }
  function status(text,error=false){$('statusMessage').textContent=text;$('status').classList.toggle('error',error);}
  function taskStatus(text,error=false){
    status(text,error);
    window.AIAssistantPanelLifetime?.notifyCollapsed?.(text);
  }
  async function api(path,options={}){if(window.AILocalConnection.error)throw Error(window.AILocalConnection.error);const headers={...(options.body?{'Content-Type':'application/json'}:{}),...(state.session?{Authorization:'Bearer '+state.session.pluginToken}:{}),...options.headers};const r=await fetch(base+path,{...options,headers,signal:options.signal??AbortSignal.timeout(20000)}).catch(()=>{throw Object.assign(Error('Связь с AI Assistant недоступна.'),{hostUnavailable:true});});if(!r.ok){let e;try{e=(await r.json()).error;}catch(_){}throw Object.assign(Error(e||'Сервер недоступен: '+r.status),{status:r.status});}return r;}
  async function json(path,body,method='POST'){return (await api(path,{method,body:JSON.stringify(body)})).json();}
  const prompts=new Map();
  function tab(name){if(name==='presentation'){name='summary';$('summaryFormat').value='slides';$('slidesOutput').value='presentation';}if(name!=='image'&&(window.AIImageUI?.selecting||window.AIImageUI?.engine.preview))AIImageUI.clear();prompts.set(state.tab,$('prompt').value);state.tab=name;document.body.dataset.scenario=name;$('prompt').value=prompts.get(name)||'';$('prompt').dispatchEvent(new Event('input'));document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===name));document.querySelector('nav [data-tab].active')?.scrollIntoView({block:'nearest',inline:'nearest'});const d=definitions[name];$('heading').textContent=d[0];$('hint').textContent=d[1];$('styleLabel').hidden=name!=='style';syncCustomStyle();$('formatControls').hidden=name!=='format';$('formatModeControls').hidden=name!=='format';if(name==='format'&&window.AIFormatUI)AIFormatUI.syncScope();$('promptLabel').hidden=!['questions','image','format'].includes(name);$('scopeLabel').hidden=name==='image';$('prompt').placeholder=name==='format'?'Например, выдели заголовки полужирным и выровняй основной текст по ширине.':name==='image'?'Например, иллюстрация для отчёта: книга на столе у окна.':name==='questions'?'Например, какие выводы сделаны в документе?':'';$('promptCaption').textContent=name==='format'?'Напишите, как оформить текст':name==='questions'?'Ваш вопрос':name==='image'?'Опишите, что нужно сгенерировать':'Пожелания к результату (необязательно)';if(name==='format'&&window.AIFormatUI)AIFormatUI.syncMode();else window.AIFormatUI?.syncLayout();summarySettings();render();if(!state.historyNavigation)restoreLatest();refreshSelection();}
  function connection(text,value){$('connection').textContent=text;$('connection').dataset.state=value;$('pair').classList.toggle('connect-invite',['idle','error'].includes(value));}
  async function disconnect(){window.AIImageUI?.clear();if(state.session)await api('/session',{method:'DELETE'}).catch(()=>{});clearInterval(state.heartbeat);clearTimeout(state.timer);state.session=null;state.task=null;state.pendingTask=null;state.snapshot=null;$('pair').textContent='Подключить';connection('Не подключено','idle');render();}
  async function pair({testing=false,preserveResult=false}={}){if(!preserveResult)await disconnect();connection('Подключение…','connecting');let title=$('title').value.trim();if(!title){try{title=parent.Asc?.editor?.documentTitle||'';}catch(_){}title=title||'Документ Р7';$('title').value=title;}await R7Native.snapshot();state.session=await json('/pair',{panelId:state.panelId,title,testing});$('pair').textContent='Переподключить';const backend=state.session.backend==='multitool'?'MultiTool':'GigaCowork';connection('Связано с '+backend,'bridge');$('connection').title=title;const paired=state.session;state.heartbeat=setInterval(()=>json('/heartbeat',{}).then(r=>{if(state.session!==paired)return;connection(r.coworkReady?backend+' готов':'Связано с '+backend,r.coworkReady?'ready':'bridge');}).catch(e=>{if(state.session!==paired)return;state.session=null;clearInterval(state.heartbeat);connection('Связь потеряна','error');const pending=state.pendingTask;if(!pending){status(e.message,true);return;}clearTimeout(state.timer);pending.state='failed';pending.error=e.message;remember(pending);if(state.task?.id===pending.id)state.task=pending;state.pendingTask=null;window.AIImageUI?.clear();render();taskStatus(e.message,true);}),20000);status('Документ подключён. Можно запускать AI Assistant.');}
  function syncCustomStyle(){
    $('customStyleLabel').hidden=state.tab!=='style'||$('style').value!=='custom';
  }
  const send=()=>AIRequestHistory.measure(async()=>{
    try{await performSend();}catch(error){taskStatus(error.message||'Не удалось запустить задачу.',true);throw error;}
  });
  async function performSend(){const snap=await R7Native.snapshot();state.hasSelection=!!snap.selection.trim();const scope=state.tab==='image'?'document':$('scope').value;const text=state.tab==='image'?'':scope==='selection'?snap.selection:snap.text;if(state.tab!=='image'&&!text.trim()){render();throw Error(scope==='selection'?'Требуется выделить текст':'Документ пуст.');}
    if(state.tab==='style'&&scope==='selection')R7Native.captureStyleSelection(snap);
    const request={
      settings:summaryOptions(),
      prompt:state.tab==='style'?($('style').value==='custom'?$('customStyle').value:''):$('prompt').value,
      formatMode:state.tab==='format'?AIFormatUI.mode():undefined,
      image:state.tab==='image'?window.AIImageUI?.requestOptions():undefined
    };
    let payload={scenario:scenario(),scope,text,...(state.tab==='style'?{style:$('style').value}:{}),prompt:state.tab==='style'?'Переработай только текущий task.text в выбранной манере изложения. Сохрани все факты, участников и их действия. Не добавляй новые свойства, механизмы, гарантии надёжности или обязательные ограничения, которых нет в источнике. Например, проверка результата пользователем не означает техническую блокировку вставки; отдельная сессия не означает безотказность или гарантированную изоляцию. Для стихотворного варианта допустимы поэтические образы, но не новые фактические утверждения. Не используй содержание прежних задач чата.':state.tab==='summary'?summaryPrompt():$('prompt').value},route='/tasks';
    if(state.tab==='style'&&payload.style==='custom'){
      payload.prompt=$('customStyle').value.trim();
      if(!payload.prompt)throw Error('Опишите свой стиль.');
    }
    if(state.tab==='image'){if(!payload.prompt.trim())throw Error('Опишите изображение для генерации.');const options=window.AIImageUI?.prepare();if(options){if(payload.prompt.length+options.prompt.length>8000)throw Error('Сократите описание изображения до '+(8000-options.prompt.length)+' символов.');payload.prompt+=options.prompt;}}
    if(state.tab==='format'){
      const capture=await R7Native.format({action:'capture',scope}),profile=AIFormatUI.collect(),structure=AIFormatUI.options();capture.exportObjects=Object.fromEntries(Object.entries(capture.exportObjects||{}).map(([id,a])=>[id,{html:AIResultHTML.clean(a.html,document),headingLevel:a.headingLevel||0}]));state.formatCapture=capture;payload.exportObjects=capture.exportObjects;
      const semantic=Object.values(structure).some(Boolean),mode=AIFormatUI.mode();if(mode==='prompt'&&!payload.prompt.trim())payload.prompt='Оформи текст по смыслу с учётом включённых функций структуры. Сохрани исходные формулировки и факты.';
      payload.text=capture.text;payload.formatting={profile,sourceBlocks:capture.sourceBlocks,protectedIds:capture.protectedIds,structure,purpose:semantic?'structure':'style',allowStructure:semantic||mode==='prompt',applyMargins:AIFormatUI.applyMargins(),preserve:AIFormatUI.preservation()};
      if(mode==='builder'&&!semantic)route='/format/draft';
      else payload.prompt+='\nПодготовь kind=formatted и blocks. Для оформления существующих списков используй profile.lists.bullet и profile.lists.number из resultContract.availableListStyles, сохраняя исходные блоки. Используй resultContract.resultTemplate из задачи. profile можно опустить для сохранения настроек задачи или передать только изменённые поля. Измени профиль по запросу. Смысловую перестройку выполняй для включённых параметров structure или если пользователь явно просит об этом в запросе. Сохраняй все факты и каждый preserve/id ровно один раз. При включённых функциях структуры выполни resultContract.semantic.instructions и верни semanticReview. Заголовки можно осмыслить и сформулировать по теме текста. Перечисления после двоеточия разбей на реальные блоки bullet с сохранением вводной фразы. Если все функции структуры выключены и пользователь просит только внешний вид, blocks оставь как sourceBlocks.';
    }
    if(payload.formatting?.preserve)payload.prompt+='\nДля настроек «Текущее» передай в profile только явно запрошенные свойства. Для выравнивания по ширине передай body.align = both. Не копируй полный профиль и не возвращай preset или theme.';
    let task, placement;
    if(route==='/format/draft'){
      task={id:crypto.randomUUID(),created:Date.now(),scenario:'format',scope,text:payload.text,
        state:'ready',local:true,formatting:payload.formatting,result:{kind:'formatted',
          profile:payload.formatting.profile,blocks:payload.formatting.sourceBlocks}};
    }else{
      if(payload.scenario==='image')placement=AIImageUI.capturePlacement();
      try{
        await ensureHostConnection();
        task=await json(route,payload);
      }catch(error){R7Native.releaseImageCursor(placement?.cursor);throw error;}
    }
    if(route==='/tasks')AITraffic.sent(task);state.snapshot=snap;state.task=task;AIRequestHistory.track(task);remember(task,request);if(['queued','working'].includes(task.state))state.pendingTask=task;window.AIImageUI?.queued(task,placement);status(task.state==='ready'?'Результат готов.':pendingLabel(task));render();
    if(state.pendingTask===task)poll();
    else {
      if(placement)await AIImageUI.receive(task);
      else if(task.state==='ready')taskStatus(task.scenario==='format'?'Оформление готово.':'Результат готов.');
      revealResult(task);
    }
  }

  let hiddenResult;
  function revealResult(task){
    if(task!==state.task||task?.scenario!==scenario()||!['ready','applied'].includes(task?.state))return;
    if(window.AIAssistantPanelLifetime?.visible()===false){
      hiddenResult=task;
      return;
    }
    hiddenResult=undefined;
    requestAnimationFrame(()=>{
      if(task===state.task&&task.scenario===scenario()&&!$('resultPanel').hidden){
        const main=document.querySelector('main');
        main.scrollTop=main.scrollHeight;
      }
    });
  }

  function pendingLabel(task){
    return task.state==='queued'?'Задача в очереди для '+(state.session?.backend==='multitool'?'MultiTool':'GigaCowork')+'.':
      task.progress?.at(-1)?.message||'Задача в работе.';
  }

  async function poll(){
    clearTimeout(state.timer);const current=state.pendingTask||state.task;if(!current||!state.session)return;
    const taskId=current.id,session=state.session;
    if(state.polling?.taskId===taskId&&state.polling.session===session)return state.polling.promise;
    if(current.state==='applying')return;
    const operation={taskId,session,promise:null};state.polling=operation;
    operation.promise=(async()=>{try{
      const received=await(await api('/tasks/'+taskId)).json();
      if(state.session!==session||current.state==='applying'||AIRequestHistory.find(taskId)?.task.state==='cancelled')return;
      if(current.state==='applied'&&received.state==='ready')received.state='applied';
      remember(received);const selected=state.task?.id===taskId;if(selected)state.task=received;
      state.pendingTask=['queued','working'].includes(received.state)?received:null;render();let imageHandled=false;if(received.scenario==='image')imageHandled=await window.AIImageUI?.receive(received);
      if(selected&&['queued','working'].includes(current.state))revealResult(received);
      if(state.session!==session)return;
      if(state.pendingTask){
        status(pendingLabel(received));
        state.timer=setTimeout(poll,1500);
      }
      else if(received.state==='ready'&&!imageHandled)taskStatus(received.scenario==='style'?'Стиль подготовлен.':received.scenario==='format'?'Оформление готово.':'Результат готов.');
      else if(received.state==='failed'){
        const image=received.scenario==='image';
        const message=image?AIImageUI.failureMessage(received.error):received.error||'Задача завершилась ошибкой.';
        taskStatus(message,true);
      }
      else if(received.state==='cancelled')taskStatus('Задача отменена.');
    }catch(e){
      if(state.session!==session||state.pendingTask?.id!==taskId)return;
      if(e.hostUnavailable||e.status===408||e.status===429||e.status>=500){
        status('Не удалось обновить состояние задачи. Проверяем ещё раз…');
        state.timer=setTimeout(poll,1500);
        return;
      }
      if(e.status===401){
        state.session=null;
        clearInterval(state.heartbeat);
        connection('Связь потеряна','error');
      }
      const failed={...current,state:'failed',error:e.message};
      state.pendingTask=null;
      if(state.task?.id===taskId)state.task=failed;
      remember(failed);
      await window.AIImageUI?.receive(failed);
      taskStatus(e.message,true);
      render();
    }finally{if(state.polling===operation)state.polling=null;}})();
    return operation.promise;
  }
  function textResult(){const r=state.task?.result;if(!r)return '';return r.kind==='formatted'?AIFormat.text(r.blocks):r.kind==='text'?r.text:r.kind==='slides'?r.slides.map((s,i)=>(i+1)+'. '+s.title+'\n'+s.bullets.map(b=>'• '+b).join('\n')).join('\n\n'):'';}
  function render(){const formatResult=state.task?.result?.kind==='formatted'&&state.tab==='format';$('resultPanel').classList.toggle('format-result',formatResult);window.AIImageUI?.sync();$('pair').classList.toggle('connect-invite',!state.busy&&['idle','error'].includes($('connection').dataset.state));if(state.task)AITraffic.received(state.task);const t=state.task,here=t&&t.scenario===scenario(),ready=here&&['ready','applied'].includes(t.state),pending=state.pendingTask&&['queued','working'].includes(state.pendingTask.state);const placing=!!window.AIImageUI?.binding?.handling;if(window.AIAssistantPanelLifetime)window.AIAssistantPanelLifetime.working=!!pending||placing;syncHistory();$('selectionNotice').hidden=!!pending||placing||state.busy||!missingSelection();const invalidCount=isSlides()&&$('slideCountMode').value==='slider'&&(!Number.isInteger(Number($('slideCount').value))||Number($('slideCount').value)<1||Number($('slideCount').value)>30);const missingStyle=state.tab==='style'&&$('style').value==='custom'&&!$('customStyle').value.trim();$('send').disabled=!!pending||placing||state.busy||missingSelection()||invalidCount||missingStyle;$('slideCount').setCustomValidity?.(invalidCount?'Укажите целое число от 1 до 30':'');$('pair').disabled=state.busy||!!pending||placing;$('send').hidden=!!pending;$('cancel').hidden=!pending;$('progress').replaceChildren();if(here)(t.progress||[]).forEach(p=>{const li=document.createElement('li');li.textContent=p.message;$('progress').append(li);});$('resultPanel').hidden=!ready;$('resultActions').hidden=!ready;window.AIDesignSelect?.sync();if(!ready){window.AIPreview?.hide();return;}const image=t.result.kind==='image',slides=t.result.kind==='slides',formatted=t.result.kind==='formatted';$('resultPanel').dataset.kind=t.result.kind;$('insert').hidden=slides;$('insert').textContent=formatted?'Применить':image&&t.state==='applied'?'Вставить ещё раз':'Вставить';const displayed=image?(t.state==='applied'?(t.imagePlacement==='frame'?'Изображение вставлено рамкой.':'Изображение вставлено в месте курсора.'):'Изображение готово к вставке.'):textResult();if($('result').textContent!==displayed)$('result').textContent=displayed;const review=$('semanticReview');review.replaceChildren();review.hidden=!formatted||!t.result.semanticReview;if(!review.hidden){for(const [key,label] of [['headings','Заголовки'],['bullets','Буллеты'],['tables','Таблицы']]){const d=t.result.semanticReview[key];if(d){const li=document.createElement('li');li.textContent=label+': '+(d.applied?'применены. ':'не добавлены. ')+d.reason;review.append(li);}}}$('widthLabel').hidden=!image||t.state==='applied';$('placementHint').hidden=image&&t.state==='applied';if($('copy').dataset.task!==t.id){delete $('copy').dataset.copied;$('copy').dataset.task=t.id;const label=image?'Копировать изображение':'Копировать ответ';$('copy').title=label;$('copy').setAttribute('aria-label',label);$('copy').querySelector('.copy-label').textContent=label;}$('copy').disabled=state.busy||copying.has($('copy'));$('open').hidden=image;$('open').textContent=slides?'Открыть презентацию':formatted?'Создать новый документ':'Открыть документ';$('replace').hidden=t.scenario!=='style';$('replace').textContent='Применить';$('insert').disabled=state.busy||(formatted&&t.state==='applied');$('replace').disabled=state.busy;window.AIPreview?.update(t);$('placementHint').textContent=image?'Выберите область кнопкой «Вставить изображение рамкой» либо установите курсор и нажмите «Вставить».':'Установите курсор для вставки. «Применить» заменяет текст в исходной области запроса.';}
  function dimensions(data){return new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>{if(!im.naturalWidth||im.naturalWidth>8192||im.naturalHeight>8192||im.naturalWidth*im.naturalHeight>16000000)return reject(Error('Изображение превышает 16 млн пикселей или 8192 пикселя по стороне'));resolve({width:im.naturalWidth,height:im.naturalHeight});};im.onerror=()=>reject(Error('Не удалось декодировать изображение'));im.src=data;});}
  async function apply(action){const t=state.task;if(!t?.result||!['ready','applied'].includes(t.state))throw Error('Нет готового результата');if(t.result.kind==='slides')throw Error('Слайды открываются как презентация PPTX, вставка в текстовый документ недоступна.');if(t.result.kind==='formatted'&&t.state==='applied')throw Error('Оформление уже применено.');const snap=await R7Native.snapshot();if(action==='replace'&&snap.text!==state.snapshot.text)throw Error('Исходный документ изменился. Восстановите источник или создайте новый запрос.');if(t.result.kind!=='formatted'&&action==='insert'&&snap.selection.trim())throw Error('Снимите выделение и установите курсор: вставка не должна заменять выделенный текст.');const q={action,scope:t.scope,source:t.text,selectionKey:state.snapshot.selectionKey,documentText:action==='insert'?snap.text:state.snapshot.text,text:textResult()};
    if(t.result.kind==='image'){const size=await dimensions(t.result.data);const mm=Number($('width').value);if(!Number.isFinite(mm)||mm<20||mm>160)throw Error('Ширина должна быть от 20 до 160 мм');const scale=Math.min(mm/size.width,200/size.height);q.image={data:t.result.data,width:Math.round(size.width*scale*36000),height:Math.round(size.height*scale*36000)};}
    // Disable before native mutation. An unknown outcome must never be retried automatically.
    t.state='applying';render();try{if(t.result.kind==='formatted'){AIFormat.validateProfile(t.result.profile);AIFormat.validateBlocks(t.result.blocks,t.formatting.protectedIds);await R7Native.format({action:t.formatting.purpose==='structure'?'structure':'apply',scope:t.scope,guard:state.formatCapture.guard,profile:t.result.profile,blocks:t.result.blocks,applyMargins:t.formatting.applyMargins,preserve:t.formatting.preserve,profilePatch:t.formatting.profilePatch});}else await R7Native.apply(q,state.snapshot?.styleSelection);t.state='applied';if(t.result.kind==='image')t.imagePlacement='cursor';remember(t);try{if(!t.local)await json('/tasks/'+t.id+'/applied',{});}catch(_){status('Вставлено. Подтверждение серверу не доставлено. Не повторяйте вставку.');return;}taskStatus(t.result.kind==='formatted'?'Оформление применено.':'Контент вставлен.');}catch(e){t.state=e.noMutation?'ready':'unknown';throw e;}finally{remember();render();}}
  async function exportPage(){const visible=window.AIPreview?.exportPage();if(visible)return visible;const pages=await R7Native.pageSettings();return pages.sections[pages.activeSection];}
  async function resultTaskId(task = state.task) {
    const capture = state.formatCapture;
    await ensureHostConnection();
    const sessionId = state.session.sessionId;
    if(task.sessionId===sessionId)return task.id;
    if(task.exportSession===sessionId)return task.exportId;
    let draft;
    if(task.local){
      draft=await json('/format/draft',{scope:task.scope,text:task.text,formatting:task.formatting,
        exportObjects:capture?.exportObjects});
    }else if(task.result.kind!=='formatted'){
      draft=await json('/results/draft',{result:task.result});
    }else{
      throw Error('Сеанс исходного оформления завершён. Оформление можно применить или скопировать из панели.');
    }
    task.exportSession=sessionId;
    task.exportId=draft.id;
    return draft.id;
  }
  const copying = new WeakSet();
  async function copyPreparedResult(event) {
    const button = event.currentTarget;
    const task = state.task;
    if (!task?.result || copying.has(button)) return;
    copying.add(button);
    button.disabled = true;
    const label = button.querySelector('.copy-label') || button;
    const original = label.textContent;
    const selectedTask = task.id;
    try {
      if (task.result.kind === 'image') {
        if (!await copyImage(task.result.data, button.ownerDocument)) {
          await json('/tasks/' + await resultTaskId(task) + '/clipboard', {});
        }
      } else {
        const text = textResult();
        const doc = button.ownerDocument;
        const html = task.result.kind === 'formatted'
          ? AIResultHTML.render(task.result, state.formatCapture?.exportObjects, doc).html
          : undefined;
        await copyText(text, doc, html);
      }
      if (state.task?.id !== selectedTask) return;
      label.textContent = 'Скопировано';
      button.dataset.copied = 'true';
      button.setAttribute('aria-label', 'Скопировано');
      setTimeout(() => {
        if (button.isConnected && state.task?.id === selectedTask && label.textContent === 'Скопировано') {
          label.textContent = original;
          delete button.dataset.copied;
          button.setAttribute('aria-label', original.trim());
        }
      }, 1600);
      status(task.result.kind === 'image' ? 'Изображение скопировано в буфер обмена.' : 'Ответ скопирован целиком.');
    } catch (error) {
      status((error.message || 'Не удалось записать ответ.') + ' Буфер обмена не обновлён.', true);
    } finally {
      copying.delete(button);
      if (state.task?.id === selectedTask) button.disabled = state.busy;
    }
  }
  async function openResult() {
    const task = state.task;
    const page = task.result.kind === 'slides' ? undefined : await exportPage();
    const taskId = await resultTaskId(task);
    try {
      await api('/tasks/' + taskId + '/open', {
        method: 'POST', body: JSON.stringify({ format: 'docx', page }),
        signal: AbortSignal.timeout(90000)
      });
      status('Файл передан Р7-Офис для открытия в новой вкладке.');
    } catch (error) {
      if (error.hostUnavailable) {
        throw Error('Р7 не подтвердил открытие файла. Проверьте вкладки редактора. Результат можно сохранить.');
      }
      throw error;
    }
  }
  async function save({clickedAt=Date.now()}={}){const taskId=await resultTaskId();const choice=await json('/tasks/'+taskId+'/save-dialog',{clickedAt});if(choice.cancelled){status('Сохранение отменено.');return;}status('Подготовка файла…');const page=choice.extension==='docx'?await exportPage():undefined;const result=await json('/tasks/'+taskId+'/save',{saveTicket:choice.saveTicket,page});status('Файл сохранён: '+result.file);}
  async function copyImage(data, doc) {
    const view = doc.defaultView;
    if (!view.navigator.clipboard?.write || !view.ClipboardItem) return false;
    try {
      const png = (async () => {
        if (data.startsWith('data:image/png;base64,')) {
          const bytes = Uint8Array.from(view.atob(data.split(',', 2)[1]), char => char.charCodeAt(0));
          return new view.Blob([bytes], {type:'image/png'});
        }
        const image = new view.Image();
        image.src = data;
        await image.decode();
        const canvas = doc.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        canvas.getContext('2d').drawImage(image, 0, 0);
        return new Promise((resolve, reject) => canvas.toBlob(blob =>
          blob ? resolve(blob) : reject(Error('Не удалось подготовить PNG.')), 'image/png'));
      })();
      await view.navigator.clipboard.write([new view.ClipboardItem({'image/png': png})]);
      return true;
    } catch { return false; }
  }
  async function copyText(text, doc, html) {
    // Use the focused editor document's copy event, including when a modal is open.
    // Avoid selecting a temporary element, which can copy an older selection in CEF.
    let written = false;
    function write(event) {
      if (!event.clipboardData) return;
      event.clipboardData.setData('text/plain', text);
      if(html)event.clipboardData.setData('text/html', html);
      event.preventDefault();
      event.stopImmediatePropagation();
      written = true;
    }
    doc.addEventListener('copy', write, true);
    try {
      if (doc.execCommand('copy') && written) return;
    } catch { /* The clipboard API can be used if the editor blocks the command. */ }
    finally { doc.removeEventListener('copy', write, true); }
    try {
      const view=doc.defaultView;
      const clipboard=view.navigator.clipboard;
      if(html&&clipboard?.write&&view.ClipboardItem){
        await clipboard.write([new view.ClipboardItem({
          'text/plain':new view.Blob([text],{type:'text/plain'}),
          'text/html':new view.Blob([html],{type:'text/html'})
        })]);
        return;
      }
      if (clipboard?.writeText) {
        await doc.defaultView.navigator.clipboard.writeText(text);
        return;
      }
    } catch { /* Confirm success only after the clipboard API accepts the write. */ }
    throw Error('Буфер обмена недоступен. Выделите текст результата и скопируйте вручную.');
  }
  document.addEventListener('copy',event=>{const selection=window.getSelection();if(!selection||selection.isCollapsed||!$('result').contains(selection.anchorNode)||!$('result').contains(selection.focusNode)||!event.clipboardData)return;const text=selection.toString(),box=document.createElement('div');for(const line of text.split(/\r?\n/)){const p=document.createElement('p');p.textContent=line;box.append(p);}event.clipboardData.setData('text/plain',text);event.clipboardData.setData('text/html',box.innerHTML);event.preventDefault();});
  function clickTime(event){const now=Date.now(),stamp=Number(event?.timeStamp);if(!stamp)return now;if(stamp>1e12)return stamp;const origin=event.target?.ownerDocument?.defaultView?.performance.timeOrigin||performance.timeOrigin;const value=origin+stamp;return Math.abs(value-now)<60000?value:now;}
  function run(fn,fast=false){return async event=>{if(state.busy)return;state.busy=true;if(fast){$('send').disabled=true;$('pair').disabled=true;$('save').disabled=true;}else render();try{await fn(fast?{clickedAt:clickTime(event)}:undefined);}catch(e){status(e.message,true);}finally{state.busy=false;$('save').disabled=false;render();}};}
  document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>tab(b.dataset.tab)));
  $('pair').onclick=run(async()=>{try{await ensureHostConnection();}catch(e){connection('Не удалось подключиться','error');throw e;}});$('send').onclick=run(send);$('cancel').onclick=run(async()=>{const taskId=(state.pendingTask||state.task).id;const cancelled=await json('/tasks/'+taskId+'/cancel',{});remember(cancelled);if(state.task?.id===cancelled.id)state.task=cancelled;state.pendingTask=null;window.AIImageUI?.clear();clearTimeout(state.timer);render();taskStatus('Задача отменена.');});$('insert').onclick=run(()=>apply('insert'));$('replace').onclick=run(()=>apply('replace'));$('save').onclick=run(save,true);$('open').onclick=run(openResult);$('copy').onclick=copyPreparedResult;
  $('summaryFormat').onchange=$('slidesOutput').onchange=()=>{summarySettings();restoreLatest();};$('requestHistory').onchange=async ()=>{
    const entry=AIRequestHistory.find($('requestHistory').value);
    if(!entry||state.busy||state.pendingTask||window.AIImageUI?.binding?.handling)return;
    window.AIImageUI?.clear();
    showHistory(entry.task.id);
    document.querySelector('main').scrollTop=0;
    status(entry.task.state==='failed'?(entry.task.error||'Запрос завершился ошибкой.'):
      entry.task.state==='cancelled'?'Запрос отменён.':'Запрос открыт из истории.',entry.task.state==='failed');
    if(entry.task.result?.kind==='image'&&['ready','applied'].includes(entry.task.state)){
      try{await window.AIPreview?.open({requestPrompt:entry.request?.prompt});}
      catch(error){status(error.message,true);}
    }
  };$('slideCountMode').onchange=()=>{summarySettings();render();};
  $('slideCount').oninput=()=>{$('slideCountRange').value=$('slideCount').value;render();};$('slideCountRange').oninput=()=>{$('slideCount').value=$('slideCountRange').value;render();};
  $('style').addEventListener('change',()=>{syncCustomStyle();render();});
  $('customStyle').addEventListener('input',render);
  $('scope').addEventListener('change',()=>{
    if($('scope').value==='document')R7Native.clearTextSelection();
    render();refreshSelection();
  });
  async function ensureHostConnection(){
    const current=state.session;
    if(current)await json('/heartbeat',{}).catch(error=>{
      if(!error.hostUnavailable&&error.status!==401)throw error;
      if(state.session===current){clearInterval(state.heartbeat);state.session=null;}
    });
    if(!state.session)await connectAIHost(()=>pair({preserveResult:true}),status);
  }
  function revealOnOpen(){if(hiddenResult)revealResult(hiddenResult);}
  window.addEventListener('ai-assistant-panel-open',revealOnOpen);
  Asc.plugin.init=function(){window.__AI_READY__=true;refreshSelection();state.selectionTimer=setInterval(refreshSelection,1000);revealOnOpen();};Asc.plugin.button=function(){if(window.AIAssistantPanelLifetime?.hide())return;disconnect();Asc.plugin.executeCommand('close','');};window.addEventListener('pagehide',()=>{clearInterval(state.selectionTimer);clearInterval(state.heartbeat);clearTimeout(state.timer);if(state.session)fetch(base+'/session',{method:'DELETE',headers:{Authorization:'Bearer '+state.session.pluginToken},keepalive:true}).catch(()=>{});});
  async function markImageApplied(task,placement){task.state='applied';task.imagePlacement=placement;remember(task);try{await json('/tasks/'+task.id+'/applied',{});}catch(_){status('Изображение вставлено. Подтверждение GigaCowork не доставлено; не повторяйте вставку.');}}
  window.AIAssistant={status,render,refreshSelection,markImageApplied,copy:copyPreparedResult,showHistory,state,tab,send,pair,poll,apply,disconnect,dimensions};
})();
