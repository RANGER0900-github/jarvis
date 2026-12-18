// Deliver 80 ms mono blocks from the audio thread. No output is ever written to
// the speakers, and transferring the buffer keeps the worklet allocation small.
class JarvisPCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(1280);
    this.offset = 0;
  }

  process(inputs) {
    const mono = inputs[0][0];
    if (!mono) return true;
    for (const sample of mono) {
      this.block[this.offset++] = sample;
      if (this.offset === this.block.length) {
        this.port.postMessage(this.block, [this.block.buffer]);
        this.block = new Float32Array(1280);
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor('jarvis-pcm', JarvisPCM);
