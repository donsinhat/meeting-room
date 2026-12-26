// Microphone capture only. No audio output or playback.
class DictationInput extends AudioWorkletProcessor {
  constructor(){
    super()
    this.samples=new Int16Array(1200)
    this.used=0
    this.done=false
    this.port.onmessage=()=>{this.done=true;this.flush();this.port.postMessage(null)}
  }
  flush(){
    if(!this.used)return
    const chunk=this.samples.slice(0,this.used)
    this.port.postMessage(chunk.buffer,[chunk.buffer])
    this.used=0
  }
  process(inputs){
    if(this.done)return false
    const input=inputs[0]?.[0]
    if(input)for(const sample of input){
      this.samples[this.used++]=Math.round(Math.max(-1,Math.min(1,sample))*32767)
      if(this.used===this.samples.length)this.flush()
    }
    return true
  }
}
registerProcessor('dictation-input',DictationInput)
