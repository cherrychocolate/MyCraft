/* The caption app consumes OS Audio and the versioned local meeting service. */
(() => {
  if (location.origin !== 'http://127.0.0.1:8910') return;
  const appId = 'beeper-meeting-captions';
  const translationId = 'beeper-meeting-translation';
  const appIds = [appId, translationId];
  const translating = () => osActive === translationId;
  const translations = new Map();
  let language = 'en', translationJobs = Promise.resolve();
  let recorder, active, busy = false, detail, history = [], preview = '', message = '', search = '';
  let notes = [], draftTitle = '', pending = new Set(), recent = null, recentLoading = false;
  let shareDefault = localStorage.getItem('beeper.meeting.share') === '1';
  const rpc = (command, payload = {}) => api('meeting/' + command, payload);
  const showing = () => osPage === 'app' && appIds.includes(osActive);
  const installed = () => osInstalled().some(app => app.id === appId);
  const elapsed = ms => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
  const date = value => new Intl.DateTimeFormat('zh-CN', {month: 'numeric', day: 'numeric', hour: '2-digit',
    minute: '2-digit', timeZone: 'Asia/Shanghai'}).format(new Date(value * 1000));
  const button = (action, label, attrs = '') => `<button type="button" data-meeting="${action}" ${attrs}>${label}</button>`;

  function rows(entries, meetingId = active?.id) {
    return entries.map(entry => {
      const output = translations.get(`${meetingId}:${entry.seq}:${language}`);
      const extra = translating() ? [
        output?.text ? `<small class="meeting-translation">${esc(output.text)}</small>` : '',
        output?.error ? `<small class="meeting-translation" role="status">${esc(output.error)}</small>` : '',
        !output?.text && !active && meetingId ? button('translate', output?.error ? '重试' : '翻译',
          `data-caption-seq="${entry.seq}"`) : '',
      ].join('') : '';
      return `<p id="caption-${entry.seq}"><time>${elapsed(entry.ms)}</time>${esc(entry.text)}${extra}</p>`;
    }).join('');
  }

  async function translateSegment(id, seq, targetLanguage) {
    const key = `${id}:${seq}:${targetLanguage}`;
    if (translations.get(key)?.text) return;
    try {
      const result = await rpc('translate', {id, seq, language: targetLanguage});
      translations.set(key, {text: result.text});
    } catch (error) {
      translations.set(key, {error: error.message});
    }
    if (active?.id === id) liveUpdate();
    else if (showing() && detail?.id === id) renderOS();
  }

  function liveUpdate() {
    const transcript = $('[data-meeting-live]');
    if (!transcript) return;
    const follow = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 36;
    transcript.innerHTML = rows(notes.slice(-30)) + `<p class="meeting-preview">${esc(preview)}</p>`;
    if (follow) transcript.scrollTop = transcript.scrollHeight;
  }

  function summary(report, segments) {
    if (!report) return '';
    const fields = [['decisions', '决定'], ['actions', '跟进']];
    return `<section class="meeting-card"><h2>${report.source === 'muse' ? 'Muse 总结' : '本地要点'}</h2>
      ${report.overview.map(text => `<p>${esc(text)}</p>`).join('') ||
        (report.actions.length || report.decisions.length ? '' : '<p>没有收录到可用字幕</p>')}
      ${fields.map(([key, label]) => report[key].length ? `<h3>${label}</h3><ul>${report[key].map(item => {
        const source = segments.find(segment => segment.seq === item.seq);
        return `<li>${esc(item.text)} ${source ? button('source', elapsed(source.ms), `data-source-id="${source.seq}"`) : ''}</li>`;
      }).join('')}</ul>` : '').join('')}</section>`;
  }

  function panel() {
    const back = button('home', '返回', 'class="meeting-back"');
    let content = '';
    if (active) {
      content = `<header><h1>${esc(active.title)}</h1>${button('finish', '结束并总结', busy ? 'disabled' : '')}</header>
        <div class="meeting-indicator" role="status">${busy ? '正在保存字幕…' : '麦克风 · 实时字幕'}</div>
        <div class="meeting-transcript" data-meeting-live aria-label="直播字幕" tabindex="0">${rows(notes.slice(-30))}
          <p class="meeting-preview">${esc(preview)}</p></div>`;
    } else if (detail) {
      content = `<header><h1>${esc(detail.title)}</h1>${button('list', '会议记录')}</header>
        <p class="meeting-muted">${date(detail.started)} · ${detail.segments.length} 段</p>
        ${detail.status === 'running' || detail.status === 'queued' ? '<p role="status">正在生成会后总结…</p>' : ''}
        ${summary(detail.summary, detail.segments)}${detail.error ? `<p>${esc(detail.error)}</p>` : ''}
        <div class="meeting-actions">${button('share', detail.share ? '停止共享给 Muse' : '允许 Muse 查询')}
          ${detail.share && detail.status === 'ready' && detail.summary?.source !== 'muse' ? button('retry', detail.error ? '重试 Muse 总结' : '生成 Muse 总结') : ''}${button('delete', '删除记录')}</div>
        <h2>字幕原文</h2><div class="meeting-transcript" tabindex="0">${rows(detail.segments, detail.id) || '<p>没有收录到字幕</p>'}</div>`;
    } else {
      content = `<header><h1>${translating() ? '字幕翻译' : '实时字幕'}</h1>${back}</header>
        <form id="meeting-start" class="meeting-card"><label>会议名称<input name="title" maxlength="100" required
          placeholder="例如：产品周会" value="${esc(draftTitle)}"></label>
          ${translating() ? `<label>目标语言<select name="language"><option value="en">英语</option>
          <option value="zh">简体中文</option><option value="ja">日语</option><option value="ko">韩语</option></select></label>
          <small>已确认的字幕片段发送至 Google 翻译。</small>` : ''}
          <label class="meeting-checkbox"><input type="checkbox" name="share" ${shareDefault ? 'checked' : ''}>用 Muse 生成会后总结并允许后续查询</label>
          <small>使用麦克风和 Google 实时转写。字幕保存在本机。</small>
          <button ${busy ? 'disabled' : ''}>${busy ? '正在连接…' : '开始字幕'}</button></form>
        <form id="meeting-search" class="meeting-search"><input name="query" aria-label="搜索会议" maxlength="120"
          placeholder="搜索会议、字幕和决定" value="${esc(search)}"><button>搜索</button></form>
        <div class="meeting-list">${history.map(item => button('detail', `<strong>${esc(item.title)}</strong>
          <small>${date(item.started)}${item.matches?.[0] ? ' · ' + esc(item.matches[0].text.slice(0, 90)) : ''}</small>`,
          `data-meeting-id="${esc(item.id)}"`)).join('') || '<p class="meeting-muted">没有会议记录</p>'}</div>`;
    }
    return `<section class="meeting-app">${content}${message ? `<p role="status">${esc(message)}</p>` : ''}</section>`;
  }

  async function list() {
    const result = await rpc('search', {query: search});
    history = result.meetings;
  }

  async function refreshOS() {
    await osSaving;
    const result = await api('os');
    osData = result.state;
    osRevision = result.revision;
    osReleases = result.releases;
  }

  function prepare() {
    modal('实时字幕', `<div class="meeting-install"><p>实时字幕、会后总结和可检索的会议记录。</p>
      <p>使用 OS Audio API。开始字幕时需要麦克风权限，音频由 Google 实时转写。</p>
      ${button(installed() ? 'open' : 'install', installed() ? '打开实时字幕' : '安装实时字幕')}</div>`);
    return {preview: appId, installed: installed()};
  }

  async function start(form) {
    if (busy || active) return;
    const fields = new FormData(form);
    const share = fields.has('share');
    const activeApp = osActive;
    language = String(fields.get('language') || language);
    draftTitle = String(fields.get('title')).trim();
    if (!draftTitle) return;
    shareDefault = share;
    localStorage.setItem('beeper.meeting.share', share ? '1' : '0');
    busy = true;
    message = '';
    notes = [];
    preview = '';
    renderOS();
    try {
      recorder = await OsAudio.transcribe(activeApp, {
        preview(text) { preview = text; liveUpdate(); },
        segment(text, ms) {
          if (!active) return;
          const row = {text, ms, seq: notes.length + 1};
          notes.push(row);
          const id = active.id;
          active.writes = active.writes.then(() => rpc('append', {id, ...row})).catch(() => {
            active.unsaved.push(row);
            message = '部分字幕正在等待保存';
          });
          if (activeApp === translationId) {
            const saved = active.writes;
            const targetLanguage = language;
            translationJobs = translationJobs.then(() => saved).then(() => translateSegment(id, row.seq, targetLanguage));
          }
          liveUpdate();
        },
        error(reason) { message = reason; if (active && !busy) void finish(); },
      });
      const {id} = await rpc('start', {title: draftTitle, share});
      active = {id, appId: activeApp, title: draftTitle, writes: Promise.resolve(), unsaved: []};
    } catch (error) {
      recorder?.close();
      recorder = null;
      message = error.message || '无法启动实时字幕';
    } finally {
      busy = false;
      renderOS();
    }
  }

  async function finish() {
    if (!active || busy) return;
    busy = true;
    renderOS();
    try {
      await recorder?.stop();
      recorder = null;
      await active.writes;
      while (active.unsaved.length) {
        await rpc('append', {id: active.id, ...active.unsaved[0]});
        active.unsaved.shift();
      }
      await rpc('finish', {id: active.id});
      const id = active.id;
      pending.add(id);
      active = null;
      draftTitle = '';
      detail = await rpc('detail', {id});
    } catch (error) { message = error.message; }
    finally { busy = false; renderOS(); }
  }

  const app = osApp;
  osApp = () => showing() ? panel() : app();
  const launch = osLaunch;
  osLaunch = async id => {
    if (!appIds.includes(id)) return launch(id);
    if (!osInstalled().some(app => app.id === id)) throw Error('实时字幕尚未安装');
    osPage = 'app'; osActive = id; osOverlay = null;
    renderOS();
    await list();
    if (showing()) renderOS();
  };

  const dashboard = osDashboard;
  osDashboard = () => {
    const html = dashboard();
    if (!installed()) return html;
    const root = document.createElement('div');
    root.innerHTML = html;
    const tile = root.querySelector(`[data-owner="${appId}"]`);
    if (tile) {
      const take = recent?.summary?.actions[0];
      tile.innerHTML = recent && take && !active ?
        `<button class="meeting-widget" data-meeting="widget" data-meeting-id="${esc(recent.id)}">
          <strong>${esc(recent.title)} · 跟进</strong><small>${esc(take.text)}</small></button>` :
        `<button class="meeting-widget" data-launch="${appId}"><strong>实时字幕</strong>
          <small>${active ? '会议收音中' : '查看字幕、总结和跟进'}</small></button>`;
    }
    return root.innerHTML;
  };

  const click = osClick;
  osClick = async event => {
    const notice = event.target.closest('[data-notification]');
    const meetingNotice = notice && osVisibleNotifications().find(item => item.id === notice.dataset.notification && item.meetingId);
    if (meetingNotice) {
      try {
        detail = await rpc('detail', {id: meetingNotice.meetingId});
        meetingNotice.read = true;
        await persistOS();
        return await osLaunch(appId);
      } catch (error) { message = error.message; renderOS(); return; }
    }
    const target = event.target.closest('[data-meeting]');
    if (!target) return click(event);
    const action = target.dataset.meeting;
    try {
      if (action === 'translate' && detail) {
        target.disabled = true;
        return await translateSegment(detail.id, Number(target.dataset.captionSeq), language);
      }
      if (action === 'finish') return await finish();
      if (action === 'home') return osHome();
      if (action === 'source') return $(`#caption-${target.dataset.sourceId}`)?.scrollIntoView({block: 'nearest'});
      if (action === 'install' || action === 'open') {
        if (action === 'install') { await rpc('install'); await refreshOS(); }
        closeModal();
        return await osLaunch(appId);
      }
      if (action === 'detail' || action === 'widget') detail = await rpc('detail', {id: target.dataset.meetingId});
      if (action === 'widget') return await osLaunch(appId);
      if (action === 'list') { detail = null; await list(); }
      if (action === 'share' || action === 'retry') {
        const id = detail.id;
        await rpc(action, {id, share: !detail.share});
        detail = await rpc('detail', {id});
        if (action === 'retry') pending.add(id);
      }
      if (action === 'delete') {
        if (target.dataset.confirm !== 'yes') {
          target.dataset.confirm = 'yes'; target.textContent = '确认删除'; return;
        }
        await rpc('delete', {id: detail.id}); detail = null; recent = null; await list();
      }
    } catch (error) { message = error.message; }
    renderOS();
  };

  document.addEventListener('submit', event => {
    if (event.target.id === 'meeting-start') { event.preventDefault(); void start(event.target); }
    if (event.target.id === 'meeting-search') {
      event.preventDefault(); search = String(new FormData(event.target).get('query'));
      void list().then(renderOS).catch(error => { message = error.message; renderOS(); });
    }
  });

  const render = renderOS;
  renderOS = () => {
    render();
    if (active && !showing()) $('.os-display')?.insertAdjacentHTML('beforeend',
      `<button class="meeting-active" data-launch="${active.appId || appId}">麦克风 · 实时字幕</button>`);
  };

  async function loadRecent() {
    if (recentLoading || !installed()) return;
    recentLoading = true;
    try {
      const {meetings} = await rpc('search');
      const next = meetings.find(item => item.summary?.actions.length) || null;
      const changed = next?.id !== recent?.id || next?.summary.actions[0]?.text !== recent?.summary.actions[0]?.text;
      recent = next;
      if (changed && osPage === 'dashboard') renderOS();
    } finally { recentLoading = false; }
  }

  async function updateSummaries() {
    for (const id of pending) {
      try {
        const result = await rpc('detail', {id});
        if (result.status !== 'ready') continue;
        pending.delete(id);
        if (detail?.id === id) detail = result;
        await refreshOS();
        renderOS();
      } catch (error) { console.debug('会议总结', error.message); }
    }
    if (osPage === 'dashboard') void loadRecent().catch(() => {});
    setTimeout(updateSummaries, 1700);
  }
  void updateSummaries();
  addEventListener('pagehide', () => {
    recorder?.close();
    if (active) void fetch('/api/meeting/finish', {method: 'POST', keepalive: true,
      headers: {'Content-Type': 'application/json'}, body: JSON.stringify({id: active.id})}).catch(() => {});
  });
  window.OsMeetings = {prepare,
    async openTranslation(target){
      if(!osInstalled().some(i=>i.id===translationId)){
        await rpc('install',{translation:true});
        await refreshOS();
      }
      if(!active){detail=null;draftTitle='实时翻译';language=target;}
      LegoHomeUI.closeVoice();
      await osLaunch(translationId);
      const select=document.querySelector('#meeting-start select');
      if(select)select.value=language;
    }, recording: () => !!active && !!recorder};
})();
