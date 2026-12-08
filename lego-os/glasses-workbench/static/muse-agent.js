/* Local Kai transport for the paired personal Muse. */
(() => {
  const flags = new URLSearchParams(location.search);
  const enabled = location.origin === 'http://127.0.0.1:8910'
    && ['voiceqa', 'muselive', 'googlelive'].some(flag => flags.get(flag) === '1');
  let chatId;
  let completed = [];
  const tools = {youtube:'YouTube',bilibili:'B 站',weather:'天气',calendar:'日程'};

  async function turn(text, options = {}) {
    chatId ??= crypto.randomUUID();
    const {signal, voiceWav} = options;
    const currentChat = chatId;
    const clientTurnId = crypto.randomUUID();
    const messages = [...(voiceWav ? [] : completed), {role:'user', content:text}];
    const cancel = () => void fetch('/api/personal-agent/cancel-turn', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({clientTurnId}), keepalive:true,
    }).catch(() => {});
    signal?.throwIfAborted();
    signal?.addEventListener('abort',cancel,{once:true});
    const deadline = performance.now() + 2400;
    let waiting = false;
    try {
      for (;;) {
        signal?.throwIfAborted();
        const result = await turnAttempt(currentChat, clientTurnId, messages, options);
        if (result.state !== 'busy') {
          if (!voiceWav && !signal?.aborted && chatId === currentChat) {
            completed = [...completed,{role:'user',content:text.slice(0,600)},
              {role:'assistant',content:result.answer.slice(0,1000)}].slice(-6);
          }
          return result;
        }
        if (performance.now() >= deadline) throw Error('Muse 上一轮仍在释放，请重试');
        if (!waiting) options.onTrace?.('等待上一轮本地连接释放');
        waiting = true;
        await new Promise(resolve => setTimeout(resolve,120));
      }
    } finally { signal?.removeEventListener('abort',cancel); }
  }

  async function turnAttempt(currentChat, clientTurnId, messages, {signal, voiceWav, localEvidence, osContext, onPartial, onTranscript, onAck, onTool, onTrace}) {
    const trace = (stage, detail) => onTrace?.(stage, detail, {background:true});
    const response = await fetch('/api/personal-agent/turn', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        messages, clientTurnId,
        stream: true, museChatId: currentChat, voiceWav, localEvidence, osContext, osTools: typeof onTool === 'function',
      }),
      signal,
    });
    if (!response.ok || !response.headers.get('Content-Type')?.includes('application/x-ndjson')) {
      trace('模拟器返回异常', `HTTP ${response.status}`);
      throw Error('Muse 调试连接不可用');
    }
    trace('模拟器回复流已打开');
    async function dispatch(record) {
      const name=tools[record.service]||'本地工具';
      const start=performance.now();
      trace('Muse 发起本地调用',name);
      let result;
      try { result=await onTool(record); }
      catch (error) { result={ok:false,error:String(error.message).slice(0,300)}; }
      if(signal?.aborted)return;
      trace(result.ok?'本地工具已完成':'本地工具失败',`${name} · ${Math.round(performance.now()-start)} ms`);
      try {
        const receipt=await fetch('/api/personal-agent/tool-result', {
          method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({id:record.id,result}), signal,
        });
        trace(receipt.ok?'工具回执已发送':'工具回执被拒绝',`${name} · HTTP ${receipt.status}`);
      } catch { if(!signal?.aborted)trace('工具回执发送失败',name); }
    }
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    let transcript = '';
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += chunk.value;
        let line;
        while ((line = buffer.indexOf('\n')) >= 0) {
          const record = JSON.parse(buffer.slice(0, line));
          buffer = buffer.slice(line + 1);
          if (record.state === 'tool' && onTool) {
            void dispatch(record);
          } else if (record.state === 'partial') onPartial?.(record);
          else if (record.state === 'ack') onAck?.(record);
          else if (record.state === 'text_done') onTrace?.(record.modality==='voice'?'文字已定稿，等待原声':'Muse 文字已定稿',`Muse 桥 ${record.textDoneMs} ms`);
          else if (record.state === 'transcript') {
            transcript = record.transcript;
            onTranscript?.(transcript);
          } else if (record.state === 'answered') {
            return {...record, transcript};
          } else if (record.state === 'busy') {
            return record;
          } else if (record.state === 'cancelled') {
            throw new DOMException('Muse 本轮已取消','AbortError');
          } else if (record.state === 'unavailable') {
            trace('Beeper 离线或未注册');
            throw Error('Muse 设备当前离线，请先恢复设备连接');
          } else if (record.state === 'uncertain') {
            trace('Muse 回复未确认');
            throw Error('Muse 此次回复未确认，请稍后查看会话状态');
          }
        }
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    throw Error('Muse 回复流提前结束');
  }

  async function encodeVoice(wav) {
    if (wav.size > 700000) throw Error('录音太长，请缩短后再发送给 Muse');
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.readAsDataURL(wav);
    });
  }

  window.LegoMuseAgent = {
    enabled, turn, encodeVoice,
    clear() { chatId = undefined; completed = []; },
  };
})();
