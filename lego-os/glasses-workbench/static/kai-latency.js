/* Local performance timeline. Keep request text, audio and credentials out of logs. */
(() => {
  let current;
  let expanded = false;
  const labels = {
    text: 'Muse 文字', note: 'Muse 录音留言', live: 'Muse 实时通话', google: 'Google Live + Muse',
  };

  function draw() {
    const panel = document.querySelector('[data-kai-diagnostics]');
    if (!panel || !current) return;
    const ms = Math.round((current.ended ?? performance.now()) - current.started);
    panel.querySelector('summary').textContent = `实时日志 · ${ms} ms · ${current.stage}`;
    panel.querySelector('pre').textContent = current.rows.join('\n');
  }

  function start(kind, stage, started = performance.now()) {
    if (current) clearInterval(current.timer);
    current = {kind, started, stage, rows: [], ended: null};
    current.timer = setInterval(draw, 200);
    write(current, stage);
    return current;
  }

  function write(trace, stage, detail = '', {background = false, end = false} = {}) {
    if (!trace || trace !== current) return;
    if (!background) trace.stage = stage;
    const ms = Math.round(performance.now() - trace.started);
    const line = `+${ms} ms  ${stage}${detail ? ` · ${detail}` : ''}`;
    trace.rows.push(line);
    if (trace.rows.length > 50) trace.rows.shift();
    if (end && trace.ended === null) {
      trace.ended = performance.now();
      clearInterval(trace.timer);
    }
    console.info(`[Kai ${labels[trace.kind]}] ${line}`);
    draw();
  }

  document.addEventListener('toggle', event => {
    if (!event.target.matches?.('[data-kai-diagnostics]') || !event.target.isConnected) return;
    expanded = event.target.open;
    draw();
  }, true);

  window.KaiLatency = {
    start, write, draw,
    markup: () => `<details class="kai-diagnostics" data-kai-diagnostics ${expanded ? 'open' : ''}>
      <summary>实时日志</summary><pre aria-label="Kai 延迟阶段"></pre></details>`,
  };
})();
