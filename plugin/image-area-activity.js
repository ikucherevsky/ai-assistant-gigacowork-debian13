(() => {
  function mount(frame, working) {
    const doc = frame.ownerDocument;
    const reduced = doc.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const id = 'field' + crypto.randomUUID().replaceAll('-', '');
    Object.assign(frame.style, {
      background: 'linear-gradient(135deg,rgba(227,239,253,.68),rgba(245,249,255,.48))',
      border: '1px solid #1673de', borderRadius: '4px', overflow: 'hidden',
      boxShadow: 'inset 0 0 22px rgba(211,230,252,.2)'
    });
    frame.innerHTML = `<svg data-generation-field="true" aria-hidden="true" style="position:absolute;inset:0;width:100%;height:100%"><defs><pattern id="${id}base" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="3.5" cy="3.5" r=".9" fill="#4679b1" fill-opacity=".65"/></pattern><pattern id="${id}light" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="3.5" cy="3.5" r="1.15" fill="#116bd0" fill-opacity=".95"/></pattern><linearGradient id="${id}wave"><stop offset="0" stop-color="black"/><stop offset=".35" stop-color="black"/><stop offset=".5" stop-color="white"/><stop offset=".65" stop-color="black"/><stop offset="1" stop-color="black"/>${reduced?'':`<animateTransform attributeName="gradientTransform" type="translate" from="-1 0" to="1 0" dur="3.2s" repeatCount="indefinite"/>`}</linearGradient><mask id="${id}mask"><rect width="100%" height="100%" fill="url(#${id}wave)"/></mask></defs><rect width="100%" height="100%" fill="url(#${id}base)"/><rect width="100%" height="100%" fill="url(#${id}light)" mask="url(#${id}mask)"/></svg>`;
    const label = doc.createElement('span');
    label.dataset.generationStage = 'true';
    Object.assign(label.style, { position:'absolute', left:'10px', right:'10px', bottom:working?'14px':'7px',
      overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', font:'10px Segoe UI,Arial,sans-serif',
      letterSpacing:'.35px', color:'#265c96', textShadow:'0 1px 2px rgba(255,255,255,.9)' });
    frame.append(label);
    const size = doc.createElement('span');
    Object.assign(size.style,{position:'absolute',top:'2px',left:'3px',color:'#164e80',
      background:'rgba(255,255,255,.92)',borderRadius:'3px',padding:'0 2px',whiteSpace:'nowrap',
      font:'10px Segoe UI,Arial,sans-serif',pointerEvents:'none'});
    frame.append(size);
    if (!working) return { label, size };

    const bar = doc.createElement('div'), fill = doc.createElement('div');
    bar.dataset.generationProgress = 'true';
    bar.setAttribute('role','progressbar');
    bar.setAttribute('aria-label','Генерация изображения');
    Object.assign(bar.style, { position:'absolute', left:'10px', right:'10px', bottom:'7px', height:'2px',
      borderRadius:'2px', background:'rgba(79,133,192,.16)', overflow:'hidden' });
    Object.assign(fill.style, { width:'28%', height:'100%', borderRadius:'inherit',
      background:'linear-gradient(90deg,transparent,#337fd0,transparent)', opacity:'.85' });
    bar.append(fill);
    frame.append(bar);
    if (!reduced) fill.animate([{ transform:'translateX(-120%)' }, { transform:'translateX(380%)' }],
      { duration:2100, easing:'ease-in-out', iterations:Infinity });
    frame.dataset.imageGenerating = 'true';
    return { label, bar, size };
  }

  function update(activity, stage) {
    const { label, bar } = activity;
    activity.stage = stage || '';
    label.textContent = activity.stage;
    if(stage)bar?.setAttribute('aria-valuetext', stage + '; точный процент не предоставляется генератором');
  }

  function fit({label,bar,size,stage}, box, pixelsWide, pixelsHigh) {
    const dimensions = box.w.toFixed(1)+' × '+box.h.toFixed(1)+' мм';
    const compact = pixelsWide < 120 || pixelsHigh < 43;
    size.textContent = compact ? Math.round(box.w)+'×'+Math.round(box.h) : dimensions;
    size.style.fontSize = (compact ? 8 : 10)+'px';
    size.hidden = pixelsWide < 29 || pixelsHigh < 11;
    label.textContent = compact && stage ? (bar ? 'Генерация' : 'Область') : stage || '';
    label.style.left = label.style.right = compact ? '2px' : '10px';
    label.style.fontSize = compact ? '8px' : '10px';
    label.style.bottom = compact ? '2px' : bar ? '14px' : '7px';
    label.hidden = pixelsWide < 65 || pixelsHigh < 24;
    if(bar)bar.hidden = compact;
    label.parentElement.title = [stage,dimensions].filter(Boolean).join(' · ');
  }
  window.AIImageAreaActivity = { mount, update, fit };
})();
