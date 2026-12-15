/* Audio API v1 client. A browser capture starts from an explicit app action. */
(() => {
  async function transcribe(appId, {preview, segment, error}) {
    const context = new AudioContext({sampleRate: 16000});
    let stream, socket, worklet, input, mute, active = true, stopping = false;
    let current, capture, finalTimer, leaseAt, connectDeadline, stopComplete;
    let rotating = false;
    const preroll = [];
    const queued = [];
    const connections = new Set();

    function release() {
      active = false;
      clearTimeout(finalTimer);
      clearTimeout(connectDeadline);
      stream?.getTracks().forEach(track => track.stop());
      for (const connection of connections) connection.close();
      void context.close().catch(() => {});
      stopComplete?.();
    }

    function fail(message) {
      if (!active) return;
      release();
      error(message);
    }

    function end(turn) {
      turn.ended = true;
      if (turn !== current) return;
      socket.send('end');
      finalTimer = setTimeout(() => fail('实时转写等待最终文本超时'), 8000);
    }

    function begin(turn) {
      current = turn;
      socket.send('start');
      for (const frame of turn.frames) socket.send(frame);
      turn.frames.length = 0;
      if (turn.ended) end(turn);
    }

    async function connect() {
      const grant = await api('audio/session', {appId});
      if (!active) return;
      await new Promise((resolve, reject) => {
        const prior = socket;
        const connection = socket = new WebSocket(grant.endpoint + '?lease=' + encodeURIComponent(grant.lease));
        connections.add(connection);
        let ready = false;
        connectDeadline = setTimeout(() => reject(Error('实时转写连接超时')), 17000);
        connection.onclose = () => {
          connections.delete(connection);
          if (socket !== connection || !active) return;
          if (ready) fail('实时转写连接已中断');
          else reject(Error('实时转写连接已关闭'));
        };
        connection.onmessage = ({data}) => {
          if (!active || socket !== connection) return;
          const event = JSON.parse(data);
          if (event.state === 'error') {
            if (ready) fail(event.message);
            else reject(Error(event.message));
          } else if (event.state === 'ready') {
            ready = true;
            leaseAt = performance.now();
            clearTimeout(connectDeadline);
            prior?.close();
            resolve();
          } else if (current && event.state === 'segment') {
            current.text.push(event.text);
            preview(current.text.join(' '));
          } else if (current && event.state === 'preview') {
            preview([...current.text, event.text].join(' '));
          } else if (current && event.state === 'end') {
            clearTimeout(finalTimer);
            const text = current.text.join(' ').trim();
            if (text) segment(text, current.at);
            preview('');
            current = null;
            if (queued.length) begin(queued.shift());
            else if (stopping) release();
          }
        };
      });
    }

    try {
      await context.resume();
      if (context.sampleRate !== 16000) throw Error('浏览器无法启用 16 kHz 音频');
      await context.audioWorklet.addModule('/kai-pcm-worklet.js?v=google2');
      await connect();
      stream = await navigator.mediaDevices.getUserMedia({audio: {channelCount: 1, echoCancellation: true,
        noiseSuppression: false, autoGainControl: true}});
      if (!active) {
        stream.getTracks().forEach(track => track.stop());
        throw Error('建立麦克风连接时转写通道已断开');
      }
      const started = performance.now();
      worklet = new AudioWorkletNode(context, 'kai-pcm', {processorOptions: {samples: 1280}});
      input = context.createMediaStreamSource(stream);
      mute = context.createGain();
      mute.gain.value = 0;
      input.connect(worklet).connect(mute).connect(context.destination);
      let voiced = 0;
      worklet.port.onmessage = ({data}) => {
        if (!active || stopping || !(data instanceof ArrayBuffer)) return;
        if (socket.bufferedAmount > 64_000) { fail('实时转写上传积压'); return; }
        const now = performance.now();
        const frame = new Int16Array(data);
        const rms = Math.sqrt(frame.reduce((sum, value) => sum + value * value, 0) / frame.length);
        const audible = rms >= 400;
        if (!capture) {
          preroll.push(data);
          if (preroll.length > 5) preroll.shift();
          if (!audible && !current && !rotating && now - leaseAt > 180_000 && socket.readyState === WebSocket.OPEN) {
            rotating = true;
            void connect().then(() => {
              rotating = false;
              if (active && queued.length) begin(queued.shift());
            }).catch(reason => fail(reason.message));
          }
          voiced = audible ? voiced + 1 : 0;
          if (voiced < 2) return;
          capture = {frames: preroll.splice(0), text: [], at: Math.round(now - started), started: now, heard: now};
          if (current || rotating) queued.push(capture);
          else begin(capture);
          return;
        }
        if (capture === current) socket.send(data);
        else capture.frames.push(data);
        if (audible) capture.heard = now;
        if (now - capture.heard > 650 || now - capture.started >= 20_000) {
          end(capture);
          capture = null;
          voiced = 0;
        }
      };
      return {
        stop() {
          if (!active) return Promise.resolve();
          stopping = true;
          stream.getTracks().forEach(track => track.stop());
          return new Promise(resolve => {
            stopComplete = resolve;
            if (capture && !capture.ended) end(capture);
            if (!current && !queued.length) release();
          });
        },
        close: release,
      };
    } catch (reason) {
      release();
      throw reason;
    }
  }

  window.OsAudio = {transcribe};
})();
