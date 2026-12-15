/* The paired connector only acknowledges actions after this OS applies them. */
(() => {
  if (location.origin !== 'http://127.0.0.1:8910') return;

  const clientId = crypto.randomUUID();
  window.BeeperContextId = clientId;
  const originalApp = osApp;
  const originalLaunch = osLaunch;
  osApp = () => {
    const app = osInstance(osActive);
    if (app?.doc.template !== 'beeper-composition') return originalApp();
    const installed = osInstalled().filter(entry => app.doc.appIds.includes(entry.id));
    return `<section class="meeting-app"><header><h1>${esc(app.doc.name)}</h1></header>
      <div class="meeting-list">${installed.map(entry =>
        `<button data-launch="${esc(entry.id)}">${esc(entry.release.name)}</button>`).join('') ||
        '<p>组合中的应用当前不可用</p>'}</div></section>`;
  };
  osLaunch = async id => {
    const app = osInstance(id);
    if (app?.doc.template !== 'beeper-composition') return originalLaunch(id);
    osActive = id;
    osPage = 'app';
    osOverlay = null;
    app.s.status = 'ready';
    renderOS();
  };
  function previewComposition({name, apps}) {
    modal(esc(name), `<section class="meeting-install"><ul>${apps.map(app =>
      `<li>${esc(app.name)}</li>`).join('')}</ul><p role="status"></p>
      <button type="button" id="install-beeper-composition">安装并打开</button></section>`);
    $('#install-beeper-composition').onclick = async event => {
      event.currentTarget.disabled = true;
      try {
        const {appId} = await api('beeper/install-composition', {name, appIds: apps.map(app => app.id)});
        await osSaving;
        const runtime = await api('os');
        osData = runtime.state;
        osRevision = runtime.revision;
        osReleases = runtime.releases;
        closeModal();
        await osLaunch(appId);
      } catch (error) {
        const status = $('.meeting-install [role=status]');
        if (status) status.textContent = error.message;
        const button = $('#install-beeper-composition');
        if (button) button.disabled = false;
      }
    };
    return {ok: true, preview: true, appCount: apps.length};
  }

  async function execute(action) {
    if (Date.now() >= action.expiresAt * 1000) throw Error('执行请求已过期');
    const {tool, arguments: args} = action;
    if(tool==='feed.create'||tool==='feed.resume'){
      if(action.clientId!==clientId||document.hidden||document.querySelector('#modal[open]'))throw Error('当前窗口不可用');
      return window.LegoFeed.execute(tool,args,action.expiresAt);
    }
    if (tool === 'os.inspect_focus' || tool === 'os.move_focus') {
      if (tool === 'os.move_focus') LegoGamepad.focusMove(args.direction);
      return {ok: true, page: osPage, ...LegoGamepad.focusContext()};
    }
    if (tool === 'os.home_widgets' || tool === 'os.set_home_widget') {
      const options = osInstalled().filter(({release}) =>
        release.mode !== 'prototype' && ServiceRuntime.surfaces(release.snapshot).widget
      ).map(({id, release}) => ({id, name: release.name}));
      const settings = osData.settings;
      if (tool === 'os.set_home_widget') {
        if (osReleases.some(release => release.id === osData.watchface?.activeReleaseId
            && release.snapshot?.watchface)) throw Error('当前自定义表盘使用独立的提示组件');
        if (args.serviceId !== null && !options.some(item => item.id === args.serviceId)) {
          throw Error('该服务没有可固定的看板');
        }
        const previous = settings.homePinServiceId;
        settings.homePinServiceId = args.serviceId;
        try {
          await persistOS();
        } catch (error) {
          if (settings.homePinServiceId === args.serviceId) {
            if (previous === undefined) delete settings.homePinServiceId;
            else settings.homePinServiceId = previous;
          }
          renderOS();
          throw error;
        }
        renderOS();
      }
      return {ok: true, preference: Object.hasOwn(settings, 'homePinServiceId')
        ? settings.homePinServiceId : 'automatic', options};
    }
    if (tool === 'os.navigate') osNavigate(args.page);
    if (tool === 'service.compose') return previewComposition(args);
    if (tool === 'service.prepare_captions') return {ok: true, ...OsMeetings.prepare()};
    if (tool === 'os.open_app') {
      const runtime = await api('os');
      if (!osPendingWrites && runtime.revision !== osRevision) {
        osData = runtime.state;
        osRevision = runtime.revision;
        osReleases = runtime.releases;
      }
      if (!osInstalled().some(app => app.id === args.appId)) throw Error('应用当前不可用');
      if (Date.now() >= action.expiresAt * 1000) throw Error('执行请求已过期');
      // Launch sets the foreground synchronously. Loading service data can finish separately.
      void osLaunch(args.appId).catch(console.error);
      if (osPage !== 'app' || osActive !== args.appId) throw Error('模拟器未打开所选应用');
    }
    if (tool === 'os.set_dnd') {
      osData.settings.dnd = args.enabled;
      await persistOS();
      renderOS();
    }
    if (tool === 'os.navigate' && osPage !== args.page) throw Error('模拟器未进入所选页面');
    return {ok: true, page: osPage, appId: osPage === 'app' ? osActive : null, appName: osPage === 'app' ? osInstance(osActive)?.doc.name : null, captionRecording: window.OsMeetings?.recording() || false, dnd: !!osData.settings.dnd};
  }

  async function poll() {
    try {
      if (!osData || document.hidden) return;
      const {action} = await api('beeper/claim', {clientId});
      if (!action) return;
      let result;
      try { result = await execute(action); }
      catch (error) { result = {ok: false, error: error.message}; }
      await api('beeper/receipt', {id: action.id, result});
      console.info('Beeper', action.tool, result.ok ? '已执行' : '失败');
    } catch (error) {
      if (error.message !== 'Beeper 连接器未启用') console.debug('Beeper', error.message);
    } finally { setTimeout(poll, 650); }
  }

  void poll();
})();
