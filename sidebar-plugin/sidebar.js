(function () {
  'use strict';
  const guid = 'asc.{B23577B0-9BD5-45E7-A218-1D2F22057BF4}';
  const id = 'left-btn-ai-assistant-host';
  const owner = 'AI_ASSISTANT_HOST_SIDEBAR';
  let host, button, timer;
  const animations = new Map();

  function context() {
    const controller = (host.DE || host.PE)?.getController('Common.Controllers.Plugins');
    const app = controller?.getApplication();
    const model = app?.getCollection('Common.Collections.Plugins')?.findWhere({guid});
    const left = app?.getController('LeftMenu');
    return {controller, model, left};
  }

  function running() {
    const frame = host.document.querySelector('#current-plugin-frame iframe');
    return !!frame?.src.toUpperCase().includes('B23577B0-9BD5-45E7-A218-1D2F22057BF4');
  }

  function open() {
    const {controller, model, left} = context();
    if (!model || button.disabled) return;
    const lifetime = host.AIAssistantPanelLifetime;
    if (lifetime && (lifetime.visible() ? lifetime.hide() : lifetime.show())) {
      sync();
      return;
    }
    if (running()) {
      const menu = left?.leftMenu;
      if (!menu) return;
      if (menu.btnPlugins.pressed) menu.close();
      else {
        left.tryToShowLeftMenu();
        menu.btnPlugins.toggle(true);
        menu.onBtnMenuClick(menu.btnPlugins);
      }
    } else controller.api.asc_pluginRun(guid, 0, '');
    sync();
  }

  function sync() {
    const doc = host.document, anchor = doc.getElementById('left-btn-plugins');
    const {controller, model, left} = context();
    if (!anchor || !controller?.api || !model || !left?.leftMenu) {
      if (button) button.hidden = true;
      syncAnimations([]);
      return;
    }
    if (!button?.isConnected) {
      doc.getElementById(id)?.remove();
      button = doc.createElement('button');
      button.id = id;
      button.type = 'button';
      button.className = 'btn btn-category';
      button.title = 'AI Assistant';
      button.setAttribute('aria-label', 'AI Assistant');
      const icon = doc.createElement('img');
      icon.src = new URL('assets/icon-designer.png', new URL(model.get('baseUrl'), host.location.href)).href;
      icon.alt = '';
      icon.width = icon.height = 24;
      icon.style.cssText = 'display:block;margin:auto;pointer-events:none';
      button.append(icon);
      button.addEventListener('click', open);
      anchor.after(button);
    }
    button.hidden = false;
    button.disabled = !!left.leftMenu.btnPlugins.isDisabled() || !model.get('visible');
    const active = host.AIAssistantPanelLifetime?.visible() ?? (running() && !!left.leftMenu.btnPlugins.pressed);
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    const working = !!host.AIAssistantPanelLifetime?.working;
    if (button.getAttribute('aria-busy') !== String(working)) {
      button.setAttribute('aria-busy', String(working));
      button.title = working ? 'AI Assistant — задача выполняется' : 'AI Assistant';
      button.setAttribute('aria-label', button.title);
    }
    const icons = [button.firstElementChild, ...doc.querySelectorAll(
      '.ai-assistant-host-orb, button.btn-toolbar img[src*="B23577B0-9BD5-45E7-A218-1D2F22057BF4" i]'
    )];
    syncAnimations(working && !host.matchMedia('(prefers-reduced-motion: reduce)').matches ? icons : []);
  }

  function syncAnimations(icons) {
    for (const [icon, animation] of animations) {
      if (icons.includes(icon)) continue;
      animation.cancel();
      animations.delete(icon);
    }
    for (const icon of icons) {
      if (animations.has(icon)) continue;
      // The ribbon's icon fills its slot at rest. Leave room for perspective during the turn.
      const scale = icon.closest('button.btn-toolbar') ? 'scale(.8) ' : '';
      const animation = icon.animate(
        [0, 360].map(angle => ({ transform: scale + 'perspective(75px) rotateY(' + angle + 'deg)' })),
        { duration: 1500, iterations: Infinity }
      );
      const running = animations.values().next().value;
      if (running?.startTime != null) animation.startTime = running.startTime;
      animations.set(icon, animation);
    }
  }

  function dispose() {
    clearInterval(timer);
    syncAnimations([]);
    button?.remove();
    if (host?.[owner]?.dispose === dispose) delete host[owner];
  }

  window.Asc.plugin.init = function () {
    host = window.parent;
    try {
      host[owner]?.dispose();
      host[owner] = {dispose};
      sync();
      timer = setInterval(function () {
        try { sync(); } catch (_) { dispose(); }
      }, 500);
    } catch (_) { dispose(); }
  };
  window.addEventListener('unload', dispose, {once: true});
})();
