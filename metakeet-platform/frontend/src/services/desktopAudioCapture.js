/**
 * Captures both system/Teams participant audio (via Electron WASAPI loopback
 * or browser tab/screen audio) and local microphone input, mixing and leveling
 * them cleanly into a WebAudio MediaStream for recording and Faster-Whisper STT.
 */
export async function createMixedParticipantAudioStream({
  includeVideo = false,
} = {}) {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    throw new Error("Display/system audio capture is not supported in this runtime.");
  }

  const displayStream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: true,
  });

  let micStream;
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,
        channelCount: 1,
      },
    });
  } catch (err) {
    displayStream.getTracks().forEach((t) => t.stop());
    throw err;
  }

  const displayAudioTracks = displayStream.getAudioTracks();
  const micAudioTracks = micStream.getAudioTracks();

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  let mixedAudioTracks;
  let audioCtx = null;

  if (AudioCtx && (displayAudioTracks.length > 0 || micAudioTracks.length > 0)) {
    audioCtx = new AudioCtx();
    if (audioCtx.state === "suspended") {
      await audioCtx.resume().catch(() => {});
    }
    const destination = audioCtx.createMediaStreamDestination();
    // Safety brick-wall limiter only: leaves normal speech dynamics intact
    // while preventing simultaneous mic + system talkers from clipping.
    const limiter = audioCtx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-3, audioCtx.currentTime);
    limiter.knee.setValueAtTime(3, audioCtx.currentTime);
    limiter.ratio.setValueAtTime(12, audioCtx.currentTime);
    limiter.attack.setValueAtTime(0.002, audioCtx.currentTime);
    limiter.release.setValueAtTime(0.1, audioCtx.currentTime);
    limiter.connect(destination);

    if (displayAudioTracks.length > 0) {
      const sysGain = audioCtx.createGain();
      sysGain.gain.setValueAtTime(0.9, audioCtx.currentTime);
      const sysSource = audioCtx.createMediaStreamSource(
        new MediaStream(displayAudioTracks)
      );
      sysSource.connect(sysGain);
      sysGain.connect(limiter);
    }

    if (micAudioTracks.length > 0) {
      const micGain = audioCtx.createGain();
      micGain.gain.setValueAtTime(1.0, audioCtx.currentTime);
      const micSource = audioCtx.createMediaStreamSource(
        new MediaStream(micAudioTracks)
      );
      micSource.connect(micGain);
      micGain.connect(limiter);
    }

    mixedAudioTracks = destination.stream.getAudioTracks();
  } else {
    mixedAudioTracks = [...displayAudioTracks, ...micAudioTracks];
  }

  if (!includeVideo) {
    displayStream.getVideoTracks().forEach((t) => t.stop());
  }

  const combinedStream = new MediaStream([
    ...(includeVideo ? displayStream.getVideoTracks() : []),
    ...mixedAudioTracks,
  ]);

  const stopAll = () => {
    combinedStream.getTracks().forEach((t) => t.stop());
    displayStream.getTracks().forEach((t) => t.stop());
    micStream.getTracks().forEach((t) => t.stop());
    if (audioCtx && audioCtx.state !== "closed") {
      audioCtx.close().catch(() => {});
    }
  };

  return {
    stream: combinedStream,
    hasSystemAudio: displayAudioTracks.length > 0,
    hasMicrophoneAudio: micAudioTracks.length > 0,
    stopAll,
  };
}

/**
 * Downsamples Float32 PCM frames to 16 kHz mono 16-bit WAV Blob for clean Whisper decoding.
 */
export function encodePcmChunksToWav16k(chunks, sourceSampleRate) {
  let totalSamples = 0;
  for (const c of chunks) totalSamples += c.length;
  if (totalSamples === 0) return null;

  const targetRate = 16000;
  const ratio = sourceSampleRate / targetRate;
  const outLength = Math.max(1, Math.floor(totalSamples / ratio));
  const merged = new Float32Array(totalSamples);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  const buffer = new ArrayBuffer(44 + outLength * 2);
  const view = new DataView(buffer);
  const writeStr = (pos, s) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(pos + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + outLength * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, outLength * 2, true);

  let pos = 44;
  for (let i = 0; i < outLength; i += 1) {
    const startIdx = Math.floor(i * ratio);
    const endIdx = Math.min(totalSamples, Math.max(startIdx + 1, Math.floor((i + 1) * ratio)));
    let acc = 0;
    for (let j = startIdx; j < endIdx; j += 1) acc += merged[j];
    const sample = Math.max(-1, Math.min(1, acc / (endIdx - startIdx)));
    view.setInt16(pos, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    pos += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}
