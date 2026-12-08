// Real-time tube: an AudioWorklet running the same physical model.
import { LiveTube } from '../src/core/live.js';

class TubeProcessor extends AudioWorkletProcessor {
  constructor(opts) {
    super();
    this.t = new LiveTube((opts.processorOptions && opts.processorOptions.k) || {});
    this.port.onmessage = (e) => this.t.set(e.data);
    this.tick = 0;
  }
  process(inputs, outputs) {
    const out = outputs[0][0];
    this.t.process(out);
    for (let ch = 1; ch < outputs[0].length; ch++) outputs[0][ch].set(out);
    if ((this.tick++ & 7) === 0) this.port.postMessage(this.t.status());
    return true;
  }
}
registerProcessor('tube-processor', TubeProcessor);
