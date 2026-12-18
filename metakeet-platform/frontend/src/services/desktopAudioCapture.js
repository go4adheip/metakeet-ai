/**
 * Captures both system/Teams participant audio (via Electron WASAPI loopback
 * or browser tab/screen audio) and local microphone input, mixing them cleanly
 * into a single WebAudio MediaStream for recording and Faster-Whisper STT.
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

  const micStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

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

    if (displayAudioTracks.length > 0) {
      const sysSource = audioCtx.createMediaStreamSource(
        new MediaStream(displayAudioTracks)
      );
      sysSource.connect(destination);
    }

    if (micAudioTracks.length > 0) {
      const micSource = audioCtx.createMediaStreamSource(
        new MediaStream(micAudioTracks)
      );
      micSource.connect(destination);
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
