/* Browser audio for the local Muse Gadget live-call experiment. */
(() => {
  const enabled = new URLSearchParams(location.search).get('muselive') === '1'
    && location.origin === 'http://127.0.0.1:8910';
  let call;
  const stages = {relay:'本机实时中继已连接',vm_lookup:'Muse VM 查询完成',
    transport_ready:'加密连接就绪，等待通话准入',failed:'实时通话失败'};
  const phases = {pairing:'配对',vm_lookup:'VM 查询',transport:'加密连接',admission:'通话准入'};
  const log = (active, stage, detail, options) => window.KaiLatency?.write(active.diagnostic, stage, detail, options);

  function setStatus(status) {
    osVoiceState.stage = status;
    if (call) call.stage = status;
    renderOS();
  }

  function stop(error = '') {
    const active = call;
    if (!active) return;
    call = null;
    clearTimeout(active.timeout);
    clearTimeout(active.playTimer);
    clearTimeout(active.endTimer);
    active.socket?.close();
    active.stream?.getTracks().forEach(track => track.stop());
    void active.context?.close().catch(() => {});
    osVoiceState.busy = false;
    osVoiceState.error = error;
    log(active, error?'实时通话未完成':'实时通话已结束','',{end:true});
    setStatus(error || 'Muse 实时通话已结束');
  }

  function flush(active, draw = true) {
    clearTimeout(active.playTimer);
    clearTimeout(active.endTimer);
    for (const source of active.sources) source.stop();
    active.sources.clear();
    active.nextAudio = active.context.currentTime;
    active.playing = false;
    if (draw) setStatus('正在聆听 · Muse 实时');
  }

  function pcmOutput(active, bytes) {
    const {context} = active;
    const sampleCount = bytes.byteLength / 2;
    const buffer = context.createBuffer(1, sampleCount, 24000);
    const channel = buffer.getChannelData(0), input = new DataView(bytes);
    let audible = false;
    for (let n = 0; n < sampleCount; n++) {
      const value = input.getInt16(n * 2, true);
      audible ||= Math.abs(value) >= 128;
      channel[n] = value / 32768;
    }
    const at = Math.max(context.currentTime + .02, active.nextAudio);
    if (at - context.currentTime > .65) {
      stop('Muse 音频积压，实时通话已结束');
      return;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    active.sources.add(source);
    source.onended = () => { active.sources.delete(source); source.disconnect(); };
    source.start(at);
    active.nextAudio = at + buffer.duration;
    if (audible && !active.playTimer && !active.playing) {
      active.playTimer = setTimeout(() => {
        active.playTimer = null;
        if (call !== active) return;
        active.playing = true;
        if (active.lastVoice && !active.firstAudio) {
          active.firstAudio = true;
          const latency = Math.round(performance.now() - active.lastVoice);
          osVoiceState.timing.museFirstScheduledAudioMs = latency;
          osVoiceState.timing.museLiveAudioStatus = '首声调度 ' + latency + ' ms（估算）';
          log(active,'首声音频已调度',`距最后一次检测到说话 ${latency} ms（估算）`);
        }
        setStatus('正在播报 · Muse 实时');
      }, Math.max(0, (at - context.currentTime) * 1000));
    }
    clearTimeout(active.endTimer);
    active.endTimer = setTimeout(() => {
      if (call !== active) return;
      active.playing = false;
      setStatus('正在聆听 · Muse 实时');
    }, Math.max(0, (active.nextAudio - context.currentTime) * 1000) + 80);
  }

  function receive(active, {data}) {
    if (call !== active) return;
    if (data instanceof ArrayBuffer) {
      if (active.ready && data.byteLength && data.byteLength % 2 === 0) pcmOutput(active, data);
      return;
    }
    const event = JSON.parse(data);
    if(event.state==='trace'&&stages[event.stage]){
      const detail=[`中继 ${event.ms} ms`,phases[event.phase],event.status!=null?`HTTP ${event.status}`:''].filter(Boolean).join(' · ');
      log(active,stages[event.stage],detail);
    }
    if (event.state === 'error') stop(event.message);
    if (event.state === 'ready') {
      active.ready = true;
      clearTimeout(active.timeout);
      const ms = Math.round(performance.now() - active.startedAt);
      osVoiceState.timing.museLiveReadyMs = ms;
      log(active,'Muse 已准入，正在接入麦克风');
      void startMic(active);
    }
    if (event.state === 'text' && event.text.trim()) {
      if (active.responseId !== event.responseId) {
        active.responseId = event.responseId;
        osVoiceState.answer = '';
      }
      const ms = active.lastVoice ? Math.round(performance.now() - active.lastVoice) : null;
      if (ms != null && osVoiceState.timing.museLiveFirstTextMs==null) {
        osVoiceState.timing.museLiveFirstTextMs=ms;
        log(active,'实时首段文本',`距最后一次检测到说话 ${ms} ms（估算）`);
      }
      osVoiceState.answer = (event.final ? event.text : osVoiceState.answer + event.text).slice(0, 8000);
      setStatus(active.playing ? '正在播报 · Muse 实时' : '正在回答 · Muse 实时');
    }
    if (event.state === 'working' && event.active && !active.playing) setStatus('正在思考 · Muse 实时');
    if (event.state === 'flush' && active.ready) flush(active);
  }

  async function startMic(active) {
    try {
      const {context,socket}=active;
      const stream=await navigator.mediaDevices.getUserMedia({
        audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}
      });
      if(call!==active){stream.getTracks().forEach(track=>track.stop());return;}
      active.stream=stream;
      await context.audioWorklet.addModule('/kai-pcm-worklet.js?v=muse-live1');
      if(call!==active)return;
      const mic=context.createMediaStreamSource(stream);
      const worklet=new AudioWorkletNode(context,'kai-pcm',{processorOptions:{samples:960}});
      const mute=context.createGain();
      mute.gain.value=0;
      mic.connect(worklet).connect(mute).connect(context.destination);
      active.micReady=true;
      log(active,'麦克风就绪');
      setStatus('正在聆听 · Muse 实时');
      worklet.port.onmessage=({data})=>sendMicrophone(active,socket,data);
    }catch(error){if(call===active)stop('Muse 麦克风无法启动：'+error.message);}
  }

  function sendMicrophone(active,socket,data){
    if(call!==active||socket.readyState!==WebSocket.OPEN)return;
    if(socket.bufferedAmount>15360){stop('Muse 麦克风流积压，实时通话已结束');return;}
    const samples=new Int16Array(data);
    const energy=Math.sqrt(samples.reduce((sum,value)=>sum+value*value,0)/samples.length);
    const now=performance.now();
    if(!active.playing&&energy>620){
      if(!active.lastVoice||now-active.lastVoice>650){
        osVoiceState.answer='';
        window.PersonalAgent?.clearReplySurfaces();
        LegoHomeUI.resetTurn();
        active.responseId=undefined;
        active.firstAudio=false;
        delete osVoiceState.timing.museLiveFirstTextMs;
        delete osVoiceState.timing.museFirstScheduledAudioMs;
        delete osVoiceState.timing.museLiveAudioStatus;
        log(active,'检测到新一轮说话');
        setStatus('正在聆听 · Muse 实时');
      }
      active.lastVoice=now;
    }
    socket.send(data);
  }

  async function toggle() {
    if (call) { stop(); return; }
    if (osVoiceState.busy) return;
    const active = {sources: new Set(), nextAudio: 0, startedAt: performance.now(), playing: false};
    call = active;
    active.diagnostic=window.KaiLatency?.start('live','正在连接 Muse 实时通话',active.startedAt);
    const voice = osVoiceState;
    osAudioPlayer?.pause();
    window.PersonalAgent?.clearReplySurfaces();
    LegoHomeUI.resetTurn();
    Object.assign(voice, {answer:'', audio:null, transcript:'', error:'', agentModel:'Muse', timing:{started:active.startedAt}});
    setStatus('正在连接 Muse 实时通话');
    requestAnimationFrame(() => {
      if (call === active) voice.timing.museLiveFeedbackMs = Math.round(performance.now() - active.startedAt);
    });
    try {
      const context = active.context = new AudioContext({sampleRate: 24000});
      if (context.sampleRate !== 24000) throw Error('设备不支持 24 kHz 音频');
      await context.resume();
      if (call !== active) return;
      const socket = active.socket = new WebSocket('ws://127.0.0.1:8913/voice');
      socket.binaryType = 'arraybuffer';
      socket.onmessage = event => receive(active, event);
      socket.onclose = () => {
        if (call === active) stop(active.ready ? '' : 'Muse 实时通话未连接，请检查本机配对和语音中继');
      };
      active.timeout = setTimeout(() => {
        if (call === active && !active.ready) stop('Muse 实时通话等待超时');
      }, 16000);
    } catch (error) {
      if (call === active) stop('Muse 实时通话无法启动：' + error.message);
    }
  }

  addEventListener('pagehide', () => stop(), {once:true});
  window.KaiMuseLive = {
    enabled, toggle, stop,
    active: () => !!call,
    phase: () => !call ? null : call.playing ? 'speaking' :
      call.stage?.startsWith('正在回答') ? 'responding' :
      call.stage?.startsWith('正在思考') ? 'thinking' : call.ready ? 'listening' : 'thinking',
    listening: () => !!call?.micReady && !call.playing,
    playing: () => !!call?.playing,
    interrupt: () => {
      if (!call?.ready || call.socket.readyState !== WebSocket.OPEN) return;
      flush(call);
      call.socket.send('interrupt');
    }
  };
})();
