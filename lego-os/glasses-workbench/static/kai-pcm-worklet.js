class KaiPcm extends AudioWorkletProcessor {
 constructor(options){super();const count=options?.processorOptions?.samples;this.buffer=new Int16Array([960,1280].includes(count)?count:2560);this.used=0;this.port.onmessage=()=>{this.flush();this.port.postMessage('flushed');};}
 flush(){if(!this.used)return;const result=this.buffer.slice(0,this.used).buffer;this.port.postMessage(result,[result]);this.used=0;}
 process(inputs){const data=inputs[0]?.[0];if(data)for(const value of data){this.buffer[this.used++]=Math.round(Math.max(-1,Math.min(1,value))*32767);if(this.used===this.buffer.length)this.flush();}return true;}
}
registerProcessor('kai-pcm',KaiPcm);
