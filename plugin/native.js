(function(){'use strict';
  // Functions passed to callCommand must be self-contained: R7 serializes them.
  function snapshot(api){try{var d=api.GetDocument(),range=d.Document.IsTextSelectionUse()?d.GetRangeBySelect():null,ps=d.GetAllParagraphs();return {ok:true,text:ps.map(function(p){return p.GetText()}).join('\n'),selection:range&&d.Document.IsTextSelectionUse()?(range.GetText()||''):'',selectionKey:JSON.stringify(ps.filter(function(p){return p.Paragraph.Selection&&p.Paragraph.Selection.Use;}).map(function(p){return [p.Paragraph.Get_Id(),p.Paragraph.Selection.StartPos,p.Paragraph.Selection.EndPos];})),title:typeof d.GetTitle==='function'?d.GetTitle():''};}catch(e){return {ok:false,error:String(e)};}}
  function selection(){try{var d=Api.GetDocument();return {ok:true,hasSelection:!!(d.Document.IsTextSelectionUse()&&(d.GetRangeBySelect().GetText()||'').trim())};}catch(e){return {ok:false,error:String(e)};}}
  function pageSettings(api){try{
    var d=api.GetDocument(),sections=d.GetSections(),range=d.Document.IsTextSelectionUse()?d.GetRangeBySelect():null,paragraphs=range?range.GetAllParagraphs():[],current=paragraphs[0],active=0;
    var result=sections.map(function(section,index){var raw=section.ToJSON(),j=typeof raw==='string'?JSON.parse(raw):raw,size=j.pgSz||{},m=j.pgMar||{},toMm=function(v){return Number(v)*25.4/1440;},margin=function(v){var n=toMm(v);return Number.isFinite(n)&&n>=0?n:20;},w=toMm(size.w),h=toMm(size.h);
      if(!(w>0&&h>0))throw Error('Размер страницы недоступен');
      if(current&&typeof current.GetSection==='function'){var selected=current.GetSection();if(selected&&selected.Section===section.Section)active=index;}
      return {widthMm:w,heightMm:h,marginsMm:{left:margin(m.left),right:margin(m.right),top:margin(m.top),bottom:margin(m.bottom)},sectionIndex:index};});
    return {ok:true,sections:result,activeSection:active};
  }catch(e){return {ok:false,error:'Не удалось прочитать формат страниц: '+String(e)};}}
  function apply(){try{
    var q=Asc.scope.aiAssistant,d=Api.GetDocument(),logic=d.Document,text=d.GetAllParagraphs().map(function(p){return p.GetText()}).join('\n');
    if(q.action!=='insert'&&text!==q.documentText)return {ok:false,mutated:false,error:'Исходный документ изменился. Восстановите источник или создайте новый запрос.'};
    if(q.action==='replace'){
      var range=d.GetRangeBySelect(),selected=range&&logic.IsTextSelectionUse()?range.GetText():'';
      var key=JSON.stringify(d.GetAllParagraphs().filter(function(p){return p.Paragraph.Selection&&p.Paragraph.Selection.Use;}).map(function(p){return [p.Paragraph.Get_Id(),p.Paragraph.Selection.StartPos,p.Paragraph.Selection.EndPos];}));
      if(q.scope==='selection'&&(selected!==q.source||key!==q.selectionKey))return {ok:false,mutated:false,error:'Исходный фрагмент изменился. Результат можно вставить отдельно.'};
      if(logic.Document_Is_SelectionLocked?.(AscCommon.changestype_Paragraph_Content)){
        return {ok:false,mutated:false,error:'Редактирование исходной области заблокировано.'};
      }
      var images=d.GetAllImages?.()||[];
      var drawings=d.GetAllDrawingObjects?.()||[];
      if(images.length||drawings.length){
        // Edit only text runs. Keep image elements, paragraph anchors and wrapper objects in place.
        var targets=q.scope==='selection'?range.GetAllParagraphs():d.GetAllParagraphs();
        var spans=[];
        var textTypes=new Set([para_Text,para_Space,para_Tab]);
        for(var item of targets){
          var paragraph=item.Paragraph, ps=paragraph.Selection;
          if(q.scope==='selection'&&!ps?.Use)continue;
          var first=q.scope==='selection'?Math.min(ps.StartPos,ps.EndPos):0;
          var last=q.scope==='selection'?Math.max(ps.StartPos,ps.EndPos):paragraph.Content.length-1;
          for(var r=first;r<=last;r++){
            var run=paragraph.Content[r];
            if(run?.GetType?.()!==para_Run||!Array.isArray(run.Content))continue;
            var rs=run.Selection;
            if(q.scope==='selection'&&(r===first||r===last)&&!rs?.Use){
              return {ok:false,mutated:false,error:'Не удалось точно определить границу выделенного текста. Результат можно вставить отдельно.'};
            }
            var begin=q.scope==='selection'&&rs?.Use?Math.min(rs.StartPos,rs.EndPos):0;
            var end=q.scope==='selection'&&rs?.Use?Math.max(rs.StartPos,rs.EndPos):run.Content.length;
            for(var i=begin;i<end;){
              if(!textTypes.has(run.Content[i]?.Type)){i++;continue;}
              var at=i++;
              while(i<end&&textTypes.has(run.Content[i]?.Type))i++;
              spans.push({run,at,length:i-at});
            }
          }
        }
        if(!spans.length)return {ok:false,mutated:false,error:'В исходной области нет текста для замены.'};
        var remaining=q.text.match(/\S+\s*/gu)||[], total=spans.reduce((sum,span)=>sum+span.length,0);
        var consumed=0, previous=0;
        var replacements=spans.map(function(span){
          consumed+=span.length;
          var next=Math.round(remaining.length*consumed/total);
          var value=remaining.slice(previous,next).join('').replace(/\r?\n/g,' ');
          previous=next;
          return {...span,value};
        });
        logic.StartAction(AscDFH.historydescription_Document_InsertContent ?? AscDFH.historydescription_Document_AddSectionBreak);
        try{
          for(var span of replacements.reverse()){
            span.run.RemoveFromContent(span.at,span.length);
            if(span.value)span.run.AddText(span.value,span.at);
          }
          logic.RemoveSelection();
          logic.Recalculate?.();
          logic.UpdateSelection?.();
        }finally{logic.FinalizeAction();}
        return {ok:true};
      }
      if(q.scope==='document'){
        // Keep complex non-drawing structures intact.
        for(var i=0;i<d.GetElementsCount();i++){
          var el=d.GetElement(i);
          if(el.GetClassType()!=='paragraph')return {ok:false,mutated:false,error:'Есть таблицы или сложные объекты. Результат можно вставить отдельно.'};
          for(var j=0;j<el.GetElementsCount();j++){
            if(el.GetElement(j).GetClassType()!=='run')return {ok:false,mutated:false,error:'Есть поля, ссылки или сложные объекты. Результат можно вставить отдельно.'};
          }
        }
        if(typeof logic.SelectAll!=='function')return {ok:false,mutated:false,error:'Эта версия Р7 не поддерживает замену всего документа.'};
        logic.SelectAll();
      }
    }
    if(q.action==='insert'){
      if(logic.IsTextSelectionUse())return {ok:false,mutated:false,error:'Снимите выделение перед вставкой'};
      if(logic.GetDocPosType()===docpostype_DrawingObjects){
        var picks=logic.DrawingObjects?.selectedObjects;
        var drawing=picks?.length===1&&picks[0].isImage?.()?picks[0].parent:null;
        if(!q.image||!drawing?.Is_Inline?.()||!drawing.Get_ParentParagraph?.()||typeof drawing.GoTo_Text!=='function'){
          return {ok:false,mutated:false,error:'Снимите выделение объекта и установите текстовый курсор в месте вставки.'};
        }
        // InsertContent removes any active selection, including a selected inline drawing.
        logic.RemoveSelection();
        drawing.GoTo_Text(false);
      }
      if(logic.IsSelectionUse()||logic.GetDocPosType()===docpostype_DrawingObjects||
        !logic.GetCurrentParagraph(undefined,undefined,{CheckDocContent:true})){
        return {ok:false,mutated:false,error:'Установите текстовый курсор в месте вставки.'};
      }
    }
    if(q.image){
      if(typeof logic.AddInlineImage!=='function')return {ok:false,mutated:false,error:'Эта версия Р7 не поддерживает вставку изображения на место курсора.'};
      if(logic.Document_Is_SelectionLocked?.(AscCommon.changestype_Paragraph_Content))return {ok:false,mutated:false,error:'Вставка в это место документа заблокирована.'};
      var imageIds=function(){return d.GetAllImages().map(function(i){return i.Drawing.Get_Id?.()||i.Drawing.Id;});};
      var before=new Set(imageIds());
      logic.AddInlineImage(q.image.width/36000,q.image.height/36000,q.image.data);
      var after=new Set(imageIds());
      if(after.size!==before.size+1||[...before].some(function(id){return !after.has(id);})){
        return {ok:false,error:'Р7 не подтвердил добавление отдельного изображения. Проверьте документ перед повтором.'};
      }
      return {ok:true};
    }
    if(typeof d.InsertContent!=='function')return {ok:false,mutated:false,error:'API вставки отсутствует'};
    var content=[];
    q.text.split(/\r?\n/).forEach(function(line){var p=Api.CreateParagraph();p.AddText(line);content.push(p);});
    if(!d.InsertContent(content))return {ok:false,error:'Р7 не подтвердил вставку.'};
    return {ok:true};
  }catch(e){return {ok:false,error:'Ошибка вставки. Проверьте документ; при частичной вставке используйте Ctrl+Z. '+String(e)};}}
  // The single-image loader invokes the editor's global insertion callback.
  // Use its separate batch path to populate the cache without inserting anything.
  function preloadImage(src){
    var loader=parent.Asc?.editor?.ImageLoader||parent.editor?.ImageLoader;
    if(typeof loader?.LoadImagesWithCallback!=='function'){
      return Promise.reject(Object.assign(Error('Р7 не поддерживает загрузку изображения для вставки.'),{noMutation:true}));
    }
    return new Promise(function(resolve,reject){
      var deadline=Date.now()+10000,timer;
      function fail(){
        clearTimeout(timer);
        reject(Object.assign(Error('Р7 не загрузил изображение. Повторите вставку.'),{noMutation:true}));
      }
      function check(){
        clearTimeout(timer);
        var cached=loader.map_image_index[src];
        if(cached?.Image?.complete&&cached.Image.naturalWidth>0){resolve();return;}
        if(cached?.Image===null){delete loader.map_image_index[src];fail();return;}
        if(Date.now()>=deadline){fail();return;}
        timer=setTimeout(check,50);
      }
      try{
        if(!loader.map_image_index[src])loader.LoadImagesWithCallback([src],check);
        check();
      }catch(e){fail();}
    });
  }
  var commandQueue=Promise.resolve();
  function command(fn,recalculate,payload){
    var run=function(){return new Promise(function(resolve,reject){
      var timer=setTimeout(function(){reject(Error('Р7 не подтвердил операцию. Проверьте документ перед повтором.'));},20000);
      if(payload)Asc.scope.aiAssistant=payload;
      try{Asc.plugin.callCommand(new Function("return JSON.stringify(("+fn.toString()+")());"),false,!!recalculate,function(value){clearTimeout(timer);try{value=JSON.parse(value);}catch(_){}if(!value||!value.ok)reject(Object.assign(Error(value&&value.error||'Р7 не вернул результат'),{noMutation:value?.mutated===false}));else resolve(value);});}catch(e){clearTimeout(timer);reject(e);}
    });};
    var result=commandQueue.then(run,run);commandQueue=result.catch(function(){});return result;
  }
  function format(q) {
    if (q.action === 'capture') return command(window.AIFormatCommand, false, q);
    const theme = parent.Common?.Utils?.ThemeColor;
    const themeFills = {};
    for (const style of [q.profile.body, ...q.profile.headings]) {
      if (style.themeColor === undefined || themeFills[style.themeColor]) continue;
      const entry = theme?.getEffectColors?.()?.find(color => color.effectId === style.themeColor);
      if (!entry) return Promise.reject(Object.assign(Error('Цвет темы недоступен в Р7.'), {noMutation:true}));
      const color = parent.AscFormat.CreateUnifillFromAscColor(theme.getRgbColor(entry)).fill.color;
      themeFills[style.themeColor] = {id:color.color.id, mods:color.Mods.Mods.map(({name,val})=>({name,val}))};
    }
    return command(window.AIFormatCommand, true, {...q,themeFills});
  }

  function checkpoint() {
    const api = parent.Asc?.editor, history = parent.AscCommon?.History;
    if (!history || !api?.WordControl?.m_oLogicDocument) return null;
    return {document:api.WordControl.m_oLogicDocument, points:history.Points.slice(0,history.Index+1)};
  }

  function restoreCheckpoint(target) {
    const api = parent.Asc?.editor, history = parent.AscCommon?.History;
    if (!target || !history || target.document !== api?.WordControl?.m_oLogicDocument ||
        target.points.some((point,i)=>history.Points[i]!==point)) {
      throw Error('Состояние документа больше недоступно в истории отмены Р7.');
    }
    if (!parent.AscCommon.CollaborativeEditing.Is_SingleUser()) throw Error('Восстановление доступно только в локальном документе.');
    const destination = target.points.length - 1;
    while (history.Index !== destination) {
      const previous = history.Index;
      if (previous > destination && history.Can_Undo()) api.Undo();
      else if (previous < destination && history.Can_Redo()) api.Redo();
      if (history.Index !== previous + (previous > destination ? -1 : 1) && history.Index !== destination)
        throw Error('Р7 не смог восстановить выбранное состояние. Проверьте документ.');
    }
  }

  // Read directly: even a read-only callCommand can truncate the editor's redo branch.
  async function readDocument(read) {
    const value = read(parent.Asc.editor);
    if (!value.ok) throw Error(value.error);
    return value;
  }
  function captureImageCursor(){
    const logic=parent.Asc?.editor?.WordControl?.m_oLogicDocument;
    const manager=logic?.CollaborativeEditing?.m_aDocumentPositions;
    if(!manager||logic.GetDocPosType()!==parent.docpostype_Content)throw Error('Установите текстовый курсор в документе или выберите область изображения.');
    const position=logic.GetContentPosition(logic.IsTextSelectionUse(),true);
    if(position.length<2)throw Error('Не удалось сохранить место курсора.');
    const {Class:run,Position:offset}=position.at(-1);
    manager.Add_DocumentPosition(position);
    return {logic,manager,position,before:run.Content?.[offset-1],after:run.Content?.[offset]};
  }
  function releaseImageCursor(target){
    target?.manager.Remove_DocumentPosition(target.position);
  }
  async function insertImageAtCursor(target,image,guard){
    await preloadImage(image.data);
    const api=parent.Asc.editor, control=api.WordControl, logic=control.m_oLogicDocument;
    if(!guard()||target.logic!==logic)throw Error('Исходное место вставки больше недоступно.');
    const {manager,position}=target;
    manager.Update_DocumentPosition(position);
    const last=position.at(-1), run=last?.Class;
    if(position[0]?.Class!==logic||position.some(part=>part.Deleted)||
      !parent.AscCommonWord?.CanUpdatePosition?.(run?.GetParagraph?.(),run)){
      throw Error('Фрагмент с исходным курсором изменился. Выберите новое место вставки.');
    }
    // Runs may be edited locally without a collaboration notification for each character.
    if(target.before||target.after){
      const after=run.Content?.indexOf(target.after)??-1, before=run.Content?.indexOf(target.before)??-1;
      if(after>=0)last.Position=after;
      else if(before>=0)last.Position=before+1;
      else throw Error('Исходное место курсора больше недоступно. Выберите новое место вставки.');
    }
    const saved=logic.SaveDocumentState(false);
    const x=control.m_dScrollX,y=control.m_dScrollY;
    try{
      logic.RemoveSelection();
      logic.SetDocPosType(parent.docpostype_Content);
      logic.SetContentPosition(position,0,0);
      if(logic.Document_Is_SelectionLocked?.(parent.AscCommon.changestype_Paragraph_Content))throw Error('Вставка в исходное место заблокирована.');
      const ids=()=>api.GetDocument().GetAllImages().map(item=>item.Drawing.Get_Id?.()||item.Drawing.Id);
      const before=new Set(ids());
      try{
        logic.AddInlineImage(image.width,image.height,image.data);
        const after=ids();
        if(after.length!==before.size+1||after.filter(id=>!before.has(id)).length!==1)
          throw Error('Р7 не подтвердил вставку изображения.');
      }catch(error){error.uncertain=true;throw error;}
    }finally{
      try{
        logic.LoadDocumentState(saved);
        logic.UpdateSelection?.();
        if(control.m_dScrollX!==x)control.m_oScrollHorApi?.scrollToX(x);
        if(control.m_dScrollY!==y)control.m_oScrollVerApi?.scrollToY(y);
      }catch(error){console.warn('Не удалось восстановить текущую позицию курсора.',error);}
      finally{
        for(const point of [saved.Pos,saved.StartPos,saved.EndPos,saved.AnchorPos]){
          if(point)manager.Remove_DocumentPosition(point);
        }
      }
    }
  }

  function captureStyleSelection(snapshot) {
    const logic=parent.Asc?.editor?.WordControl?.m_oLogicDocument;
    if(logic?.IsTextSelectionUse()&&typeof logic.GetSelectionState==='function'){
      Object.defineProperty(snapshot,'styleSelection',{value:{logic,state:logic.GetSelectionState()}});
    }
  }

  async function applyWithSelection(q,anchor) {
    if(q.image)await preloadImage(q.image.data);
    if(q.action!=='replace'||q.scope!=='selection'||!anchor)return command(apply,true,q);
    const logic=parent.Asc?.editor?.WordControl?.m_oLogicDocument;
    if(logic!==anchor.logic)throw Object.assign(Error('Исходный документ закрыт.'),{noMutation:true});
    const current=logic.GetSelectionState();
    try{
      logic.SetSelectionState(anchor.state);
      return await command(apply,true,q);
    }catch(error){
      if(error.noMutation){
        logic.SetSelectionState(current);
        logic.UpdateSelection?.();
      }
      throw error;
    }
  }

  function clearTextSelection(){
    const logic=parent.Asc?.editor?.WordControl?.m_oLogicDocument;
    if(logic?.IsTextSelectionUse()){
      logic.RemoveSelection();
      logic.UpdateSelection?.();
    }
  }
  window.R7Native={clearTextSelection,captureStyleSelection,captureImageCursor,releaseImageCursor,insertImageAtCursor,preloadImage:preloadImage,selection:function(){var logic=parent.Asc?.editor?.WordControl?.m_oLogicDocument;if(logic&&typeof logic.IsTextSelectionUse==='function'&&typeof logic.GetSelectedText==='function'){return Promise.resolve({ok:true,hasSelection:!!(logic.IsTextSelectionUse()&&(logic.GetSelectedText()||'').trim())});}return command(selection,false);},format:format,checkpoint:checkpoint,restoreCheckpoint:restoreCheckpoint,pageSettings:function(){return readDocument(pageSettings);},snapshot:function(){return readDocument(snapshot);},apply:applyWithSelection};
})();

