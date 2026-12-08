/* Gemini supplies streaming audio I/O. The existing Muse text turn owns every answer and card. */
(() => {
  const flags = new URLSearchParams(location.search);
  const requested = flags.get('googlelive');
  const voiceQA = flags.get('voiceqa') === '1' && flags.get('muselive') !== '1';
  const enabled = location.origin === 'http://127.0.0.1:8910' &&
    (requested === '1' || (requested === null && voiceQA));
  const host = 'ws://127.0.0.1:8914';
  let session;

  function status(value) {
    osVoiceState.stage = value;
    renderOS();
  }

  function stopSpeech(active) {
    active.speaker?.close();
    active.speaker = null;
    for (const node of active.sources) node.stop();
    active.sources.clear();
    active.playAt = active.context?.currentTime || 0;
    active.speechVersion++;
  }

  function stop(message = '') {
    const active = session;
    if (!active) return;
    session = null;
    clearTimeout(active.deadline);
    clearTimeout(active.transcribing?.deadline);
    stopSpeech(active);
    active.socket?.close();
    active.microphone?.getTracks().forEach(track => track.stop());
    void active.context?.close().catch(() => {});
    KaiLatency.write(active.trace, message?'Google Live 已中断':'Google Live 已结束', '', {end:true});
    if (message) osVoiceState.error = message;
    if (!osVoiceState.busy) status(message || 'Google Live 已结束');
  }

  function speechText(text) {
    return text.replace(/\[([^\]\n]+)\]\(https?:\/\/[^\s]+\)/g, '$1')
      .replace(/https?:\/\/\S+|[*#`]/g, '').trim().slice(0, 1200);
  }

  function playPcm(active, data) {
    if (!data.byteLength || data.byteLength % 2) return;
    const context = active.context;
    const audio = context.createBuffer(1, data.byteLength / 2, 24000);
    const decoded = audio.getChannelData(0), pcm = new DataView(data);
    for (let i = 0; i < decoded.length; i++) decoded[i] = pcm.getInt16(i * 2, true) / 32768;
    const source = context.createBufferSource();
    source.buffer = audio;
    source.connect(active.volume);
    active.sources.add(source);
    source.onended = () => { active.sources.delete(source); source.disconnect(); };
    const at = Math.max(active.playAt, context.currentTime + .025);
    source.start(at);
    active.playAt = at + audio.duration;
  }

  function streamSpeech(active, text, trace, version) {
    const line = speechText(text);
    if (!line || session !== active || active.speechVersion !== version) return Promise.resolve(true);
    const started = performance.now();
    KaiLatency.write(trace, 'Flash-Lite 开始合成', '', {background:true});
    return new Promise(resolve => {
      const socket = active.speaker = new WebSocket(host + '/speak');
      socket.binaryType = 'arraybuffer';
      let hasAudio = false, done = false;
      socket.onopen = () => {if (session === active && active.speechVersion === version) socket.send(line);};
      socket.onmessage = ({data}) => {
        if (session !== active || active.speechVersion !== version) return;
        if (data instanceof ArrayBuffer) {
          playPcm(active, data);
          if (!hasAudio) {
            hasAudio = true;
            KaiLatency.write(trace, '收到 Flash-Lite 音频并开始调度播放', `合成 ${Math.round(performance.now()-started)} ms`);
            if (!osVoiceState.busy) status('正在播报 · Google');
          }
          return;
        }
        const event = JSON.parse(data);
        if (event.state === 'done') {
          done = true;
          socket.close();
        }
        if (event.state === 'error') {
          KaiLatency.write(trace, 'Flash-Lite 播报失败', event.message);
          osVoiceState.speechError = event.message;
          if (!osVoiceState.busy) renderOS();
        }
      };
      socket.onclose = () => {
        if (active.speaker === socket) active.speaker = null;
        if ((!done || !hasAudio) && session === active && active.speechVersion === version && !osVoiceState.speechError) {
          osVoiceState.speechError = hasAudio ? 'Google 播报连接提前中断' : 'Google 播报连接未返回音频';
          renderOS();
        }
        resolve(hasAudio && done);
      };
    });
  }

  function openTranscription(active, turn) {
    active.transcribing = turn;
    active.socket.send('start');
    for (const data of turn.frames) active.socket.send(data);
    turn.frames = [];
    if (turn.endedAt != null) closeTranscription(active, turn);
  }

  function closeTranscription(active, turn) {
    active.socket.send('end');
    turn.deadline = setTimeout(() => {
      if (session === active && active.transcribing === turn) stop('Google 最终转写超时');
    }, 6000);
  }

  function submit(active) {
    const turn = active.transcribing;
    if (!turn || turn.endedAt == null) return;
    clearTimeout(turn.deadline);
    active.transcribing = null;
    const next = active.nextCapture;
    active.nextCapture = null;
    if (next) openTranscription(active, next);
    if (turn.version !== active.speechVersion) return;
    const text = turn.segments.join(' ').trim();
    const {trace,version} = turn;
    if (!text) {
      KaiLatency.write(trace, '未识别到语音', '', {end:true});
      status('正在聆听 · Google Live');
      return;
    }
    KaiLatency.write(trace, 'Google 最终转写已返回', `${Math.round(performance.now()-turn.endedAt)} ms（自停顿检测）`);
    void PersonalAgent.ask(text, {
      keepBackground: true,
      noteTrace: trace,
      onMuseDone(answer) {
        const playback = osVoiceConfig?.autoSpeak === false ? Promise.resolve(true) : streamSpeech(active, answer, trace, version);
        void playback.then(ok => {
          if (session !== active || active.speechVersion !== version) return;
          KaiLatency.write(trace,ok?'已完成 Google Live 语音请求':'Muse 已回复，Google 播报出错','',{end:true});
        });
      },
    });
  }

  function sendFrame(active, data) {
    if (session !== active || !(data instanceof ArrayBuffer)) return;
    if (active.socket?.bufferedAmount > 64_000) { stop('Google 麦克风流积压，已结束'); return; }
    const samples = new Int16Array(data);
    const rms = Math.sqrt(samples.reduce((sum,n) => sum + n*n, 0) / samples.length);
    const now = performance.now();
    const turn = active.capture;
    if (!turn) {
      active.history.push(data);
      if (active.history.length > 4) active.history.shift();
      if (!active.ready) return;
      const speaking = active.sources.size > 0;
      const minRms = speaking ? 720 : 450;
      active.voicedFrames = rms >= minRms ? active.voicedFrames+1 : 0;
      if (active.voicedFrames < 2) return;
      const interrupted = speaking || !!active.speaker || osVoiceState.busy;
      stopSpeech(active);
      PersonalAgent.interruptForSpeech();
      active.trace = KaiLatency.start('google', interrupted?'已打断上一轮，继续流式转写':'检测到声音，开始流式转写', now);
      active.capture = {frames:active.history.splice(0),segments:[],version:active.speechVersion,
        trace:active.trace,beganAt:now,heardAt:now};
      if (active.transcribing) active.nextCapture = active.capture;
      else openTranscription(active,active.capture);
      status('正在聆听 · Google Live');
      return;
    }
    if (turn === active.transcribing) active.socket.send(data);
    else turn.frames.push(data);
    if (rms >= 450) turn.heardAt = now;
    if (now-turn.heardAt < 560 && now-turn.beganAt < 42_000) return;
    active.capture = null;
    active.voicedFrames = 0;
    turn.endedAt = now;
    KaiLatency.write(turn.trace, '检测到停顿，等待最终转写');
    if (turn === active.transcribing) closeTranscription(active,turn);
  }

  function receive(active, {data}) {
    if (session !== active) return;
    const event = JSON.parse(data);
    if (event.state === 'error') {
      KaiLatency.write(active.trace, 'Google Live 失败', event.message, {end:true});
      stop(event.message);
    } else if (event.state === 'ready') {
      active.ready = true;
      clearTimeout(active.deadline);
      KaiLatency.write(active.trace, 'Google Live 已连接', event.model, {end:true});
      status('正在聆听 · Google Live');
    } else if (event.state === 'end') submit(active);
    else if (active.transcribing?.version === active.speechVersion) {
      const turn=active.transcribing;
      if (event.state === 'segment') turn.segments.push(event.text);
      if (event.state==='segment'||event.state==='preview') {
        osVoiceState.transcript=[...turn.segments,...(event.state==='preview'?[event.text]:[])].join(' ');
        renderOS();
      }
    }
  }

  async function toggle() {
    if (session) { stop(); return; }
    const active = {sources:new Set(),history:[],voicedFrames:0,speechVersion:0,playAt:0};
    session = active;
    active.trace = KaiLatency.start('google','正在建立 Google Live');
    try {
      const context = active.context = new AudioContext({sampleRate:16000});
      if (context.sampleRate !== 16000) throw Error('浏览器无法提供 16 kHz 音频');
      active.volume = context.createGain();
      active.volume.gain.value = (osData.settings.volume??60)/100;
      active.volume.connect(context.destination);
      await context.resume();
      const stream = await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:false}});
      if (session !== active) { stream.getTracks().forEach(track => track.stop()); return; }
      active.microphone = stream;
      await context.audioWorklet.addModule('/kai-pcm-worklet.js?v=google2');
      if (session !== active) return;
      const worklet = new AudioWorkletNode(context,'kai-pcm',{processorOptions:{samples:1280}});
      const mute = context.createGain(); mute.gain.value = 0;
      context.createMediaStreamSource(stream).connect(worklet).connect(mute).connect(context.destination);
      worklet.port.onmessage = ({data}) => sendFrame(active, data);
      const socket = active.socket = new WebSocket(host + '/transcribe');
      socket.onmessage = event => receive(active, event);
      socket.onclose = () => { if (session === active) stop('Google Live 连接已断开'); };
      active.deadline = setTimeout(() => { if (session === active && !active.ready) stop('Google Live 连接超时'); }, 16000);
      status('正在连接 Google Live');
    } catch {
      if (session === active) {
        KaiLatency.write(active.trace, 'Google Live 麦克风或连接不可用', '', {end:true});
        stop('Google Live 麦克风或连接不可用');
      }
    }
  }

  addEventListener('pagehide', () => stop(), {once:true});
  window.KaiGoogleLive = {enabled, toggle, stop, active:() => !!session,
    recording:() => !!session?.capture, playing:() => !!session?.sources.size,
    interrupt() { if (session) stopSpeech(session); },
  };
})();
