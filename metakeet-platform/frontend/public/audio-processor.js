/* global AudioWorkletProcessor, registerProcessor */
class MetakeetAudioProcessor extends AudioWorkletProcessor {
  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];

    if (input && input.length > 0) {
      const channel = input[0];

      if (channel && channel.length > 0) {
        // Send a copy of the audio samples to the main thread.
        this.port.postMessage(new Float32Array(channel));
      }
    }

    // Produce silent output so the audio processing graph
    // remains active without playing captured audio.
    if (output) {
      for (let channel = 0; channel < output.length; channel++) {
        output[channel].fill(0);
      }
    }

    return true;
  }
}

registerProcessor(
  "metakeet-audio-processor",
  MetakeetAudioProcessor
);