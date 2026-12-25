import { useEffect, useRef, useState } from "react";
import {
  Clock,
  Download,
  ExternalLink,
  Laptop,
  Mic,
  Monitor,
  Pause,
  Play,
  RefreshCw,
  Save,
  ShieldCheck,
  Square,
  Users,
  Video,
} from "lucide-react";
import { platformApi } from "../services/api";
import { usePlatform } from "../context/platformStore";
import {
  createMixedParticipantAudioStream,
  encodePcmChunksToWav16k,
} from "../services/desktopAudioCapture";
import { StatusBadge } from "../components/ui/Common";

export function LiveMeetingsPage() {
  const {
    pendingMeetingTrigger,
    setPendingMeetingTrigger,
    teamsMonitorState,
    autoRecordTeamsCalls,
    setAutoRecordTeamsCalls,
    autoCallEvent,
    setAutoCallEvent,
  } = usePlatform();

  const [title, setTitle] = useState("");
  const [project, setProject] = useState("");
  const [captureMode, setCaptureMode] = useState("audio_only");
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [teamsStatus, setTeamsStatus] = useState(null);
  const [teamsMeetings, setTeamsMeetings] = useState([]);
  const [syncingTeams, setSyncingTeams] = useState(false);
  const [teamsSlowMessage, setTeamsSlowMessage] = useState("");
  const [importingIds, setImportingIds] = useState({});
  const [authorizedTrigger, setAuthorizedTrigger] = useState(null);

  const [status, setStatus] = useState("Idle");
  const [seconds, setSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState(null);
  const [audioUrl, setAudioUrl] = useState(null);
  const [downloadName, setDownloadName] = useState("metakeet-capture.webm");
  const [savingPipeline, setSavingPipeline] = useState(false);
  const [liveSegments, setLiveSegments] = useState([]);
  const [liveTranscribing, setLiveTranscribing] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const cleanupStreamRef = useRef(null);
  const liveAudioCtxRef = useRef(null);
  const liveProcessorRef = useRef(null);
  const liveSourceRef = useRef(null);
  const liveSilentGainRef = useRef(null);
  const liveFlushRef = useRef(null);
  const liveActiveRef = useRef(false);

  const meterBarRef = useRef(null);
  const meterTextRef = useRef(null);
  const meterLevelRef = useRef(0);
  const meterLastPaintRef = useRef(0);
  const silenceSinceRef = useRef(0);
  const silenceWarningRef = useRef(false);

  const [activeTracks, setActiveTracks] = useState({
    mic: false,
    system: false,
    video: false,
  });

  const [silenceWarning, setSilenceWarning] = useState(false);

  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const autoCallActiveRef = useRef(false);
  const autoStopUploadRef = useRef(false);
  const startingCaptureRef = useRef(false);
  const callEndConsecutiveIdleRef = useRef(0);
  const syncInFlightRef = useRef(false);
  const importingIdsRef = useRef(new Set());

  const isElectronDesktop = Boolean(
    window.metakeetDesktop?.isElectron
  );

  useEffect(() => {
    platformApi
      .getTeamsStatus()
      .then(setTeamsStatus)
      .catch(() => {});

    platformApi
      .listPendingMeetingTriggers()
      .then((res) => {
        const firstPending = (res.triggers || []).find(
          (t) =>
            t.status === "pending" ||
            t.status === "prompted"
        );

        if (firstPending && !pendingMeetingTrigger) {
          setPendingMeetingTrigger(firstPending);
        }
      })
      .catch(() => {});
  }, [pendingMeetingTrigger, setPendingMeetingTrigger]);

  const syncTeamsCalendar = async () => {
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    setError("");
    setFeedback("");
    setTeamsSlowMessage("");
    setSyncingTeams(true);

    try {
      const res = await platformApi.getTeamsMeetings({
        onSlow: (info) =>
          setTeamsSlowMessage(
            info?.retrying
              ? "Backend is still waking up (Render free tier can take 30–60s). Retrying Teams calendar fetch..."
              : "Waiting for backend server (Render free tier may be waking up) or Microsoft Graph..."
          ),
      });

      setTeamsMeetings(res.meetings || []);

      setFeedback(
        `Fetched ${res.meetings?.length || 0} Microsoft Teams meeting(s) from Graph API.`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      syncInFlightRef.current = false;
      setSyncingTeams(false);
      setTeamsSlowMessage("");
    }
  };

  const syncAllTeamsToPostgres = async () => {
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    setError("");
    setFeedback("");
    setTeamsSlowMessage("");
    setSyncingTeams(true);

    try {
      const res = await platformApi.syncTeamsMeetings(
        { includeTranscripts: true },
        {
          onSlow: () =>
            setTeamsSlowMessage(
              "Syncing Teams meetings and transcripts — this can take longer while the backend wakes up or queries Microsoft Graph..."
            ),
        }
      );

      const statusRes = await platformApi.getTeamsStatus();

      setTeamsStatus(statusRes);

      const skippedNote =
        res.transcriptsSkippedDueToBudget > 0
          ? ` (${res.transcriptsSkippedDueToBudget} transcript fetch(es) deferred to avoid timeout)`
          : "";
      setFeedback(
        `Teams sync complete: ${res.fetchedCount} fetched, ${res.importedCount} created, ${res.updatedCount} updated, ${res.transcriptsImported} transcript(s) imported${skippedNote}.`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      syncInFlightRef.current = false;
      setSyncingTeams(false);
      setTeamsSlowMessage("");
    }
  };

  const importMeeting = async (m) => {
    const key = m?.graphEventId || m?.title || "meeting";
    if (importingIdsRef.current.has(key)) return;
    importingIdsRef.current.add(key);
    setImportingIds((prev) => ({ ...prev, [key]: true }));
    setError("");
    setFeedback("");
    setTeamsSlowMessage("");

    try {
      const res = await platformApi.importTeamsMeeting(m, {
        onSlow: () =>
          setTeamsSlowMessage(
            `Importing "${m.title}" — waiting for backend server or Microsoft Graph...`
          ),
      });

      setFeedback(
        `Imported "${m.title}"${
          res.transcriptImported
            ? " with Teams WebVTT transcript"
            : ""
        }.`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      importingIdsRef.current.delete(key);
      setImportingIds((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setTeamsSlowMessage("");
    }
  };

  const formatTimer = (sec) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;

    return [h, m, s]
      .map((v) => String(v).padStart(2, "0"))
      .join(":");
  };

  const resetAudioMeter = () => {
    meterLevelRef.current = 0;
    silenceSinceRef.current = 0;
    silenceWarningRef.current = false;

    setSilenceWarning(false);

    if (meterBarRef.current) {
      meterBarRef.current.style.width = "0%";
      meterBarRef.current.style.backgroundColor = "#94a3b8";
    }

    if (meterTextRef.current) {
      meterTextRef.current.textContent = "0%";
    }
  };

  const stopLiveTranscriptionLoop = () => {
    liveActiveRef.current = false;

    resetAudioMeter();

    if (liveFlushRef.current) {
      try {
        liveFlushRef.current(true);
      } catch {
        // Ignore final flush errors.
      }

      liveFlushRef.current = null;
    }

    try {
      liveProcessorRef.current?.disconnect();
    } catch {
      // Ignore disconnect errors.
    }

    try {
      liveSourceRef.current?.disconnect();
    } catch {
      // Ignore disconnect errors.
    }

    try {
      liveSilentGainRef.current?.disconnect();
    } catch {
      // Ignore disconnect errors.
    }

    liveProcessorRef.current = null;
    liveSourceRef.current = null;
    liveSilentGainRef.current = null;

    if (
      liveAudioCtxRef.current &&
      liveAudioCtxRef.current.state !== "closed"
    ) {
      liveAudioCtxRef.current.close().catch(() => {});
    }

    liveAudioCtxRef.current = null;
  };   // AudioWorklet-based live audio processing.
  // Replaces the deprecated ScriptProcessorNode.
  const runLiveAudioWindow = async (sourceStream) => {
    if (!liveActiveRef.current || !sourceStream) return;

    const audioTracks = sourceStream.getAudioTracks();

    if (!audioTracks.length) return;

    const AudioCtx =
      window.AudioContext || window.webkitAudioContext;

    if (!AudioCtx) {
      setError("Your browser does not support AudioWorklet audio processing.");
      return;
    }

    const ctx = new AudioCtx();

    liveAudioCtxRef.current = ctx;

    try {
      if (ctx.state === "suspended") {
        await ctx.resume();
      }

      // Load the AudioWorklet processor from the public folder.
      await ctx.audioWorklet.addModule("/audio-processor.js");

      if (!liveActiveRef.current) {
        await ctx.close();
        liveAudioCtxRef.current = null;
        return;
      }

      const audioStream = new MediaStream(audioTracks);

      const source = ctx.createMediaStreamSource(audioStream);

      const processor = new AudioWorkletNode(
        ctx,
        "metakeet-audio-processor",
        {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [1],
          channelCount: 1,
          channelCountMode: "explicit",
        }
      );

      const silentGain = ctx.createGain();

      silentGain.gain.setValueAtTime(0, ctx.currentTime);

      liveSourceRef.current = source;
      liveProcessorRef.current = processor;
      liveSilentGainRef.current = silentGain;

      const sampleRate = ctx.sampleRate || 48000;
      const maxBufferSamples = Math.round(sampleRate * 12);
      const LIVE_VOICE_RMS_THRESHOLD = 0.0025; // ~-52 dBFS so quiet office speech is preserved

      let pcmChunks = [];
      let bufferedSamples = 0;
      let chunkStartedAt = Date.now();
      let lastVoiceAt = 0;
      let peakRms = 0;
      let inFlight = false;
      let pendingForceFlush = false;

      const flushChunk = async (force = false) => {
        if (pcmChunks.length === 0) return;

        if (inFlight) {
          if (force) pendingForceFlush = true;
          return;
        }

        const chunksToSend = pcmChunks;
        const chunkPeak = peakRms;

        pcmChunks = [];
        bufferedSamples = 0;
        peakRms = 0;
        chunkStartedAt = Date.now();
        pendingForceFlush = false;

        if (chunkPeak < LIVE_VOICE_RMS_THRESHOLD) return;

        const wavBlob = encodePcmChunksToWav16k(
          chunksToSend,
          sampleRate
        );

        const minWavBytes = force ? 1644 : 4400; // >=50ms on forced final flush, >=136ms otherwise
        if (!wavBlob || wavBlob.size <= minWavBytes) return;

        inFlight = true;
        setLiveTranscribing(true);

        try {
          const form = new FormData();

          form.append(
            "audio",
            wavBlob,
            `live-chunk-${Date.now()}.wav`
          );

          form.append("language", "en-IN");

          const res = await platformApi.transcribeAudioFile(form);

          const clean = String(res?.text || "").trim();

          if (clean) {
            const stamp = new Date().toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            });

            setLiveSegments((prev) => [
              ...prev,
              {
                id: `live_${Date.now()}`,
                time: stamp,
                speaker: "Speaker",
                text: clean,
              },
            ]);
          }
        } catch {
          // Non-fatal: the master recording remains available
          // for post-meeting transcription.
        } finally {
          inFlight = false;
          setLiveTranscribing(false);
          if (pendingForceFlush && pcmChunks.length > 0) {
            pendingForceFlush = false;
            void flushChunk(true);
          }
        }
      };

      liveFlushRef.current = flushChunk;

      // Receive audio samples from the AudioWorklet processor.
      processor.port.onmessage = (event) => {
        if (!liveActiveRef.current) return;

        const input = event.data;

        if (!(input instanceof Float32Array)) return;

        let sumSq = 0;

        for (let i = 0; i < input.length; i++) {
          sumSq += input[i] * input[i];
        }

        const rms = Math.sqrt(sumSq / input.length);

        const now = Date.now();

        // Update audio meter using dBFS scaling (-60 dBFS = 0%, -10 dBFS = 100%).
        if (now - meterLastPaintRef.current >= 100) {
          meterLastPaintRef.current = now;

          const db = rms > 1e-6 ? 20 * Math.log10(rms) : -100;
          const level = Math.max(
            0,
            Math.min(100, Math.round(((db + 60) / 50) * 100))
          );

          meterLevelRef.current = level;

          if (meterBarRef.current) {
            meterBarRef.current.style.width = `${level}%`;

            meterBarRef.current.style.backgroundColor =
              level > 5 ? "#16a34a" : "#94a3b8";
          }

          if (meterTextRef.current) {
            meterTextRef.current.textContent = `${level}%`;
          }
        }

        // Detect voice activity (quiet-speech-friendly threshold).
        if (rms > LIVE_VOICE_RMS_THRESHOLD) {
          lastVoiceAt = now;
          silenceSinceRef.current = 0;

          if (silenceWarningRef.current) {
            silenceWarningRef.current = false;
            setSilenceWarning(false);
          }
        } else {
          if (!silenceSinceRef.current) {
            silenceSinceRef.current = now;
          }

          if (
            now - silenceSinceRef.current > 5000 &&
            !silenceWarningRef.current
          ) {
            silenceWarningRef.current = true;
            setSilenceWarning(true);
          }
        }

        peakRms = Math.max(peakRms, rms);

        // Keep a copy of the audio samples.
        const copy = new Float32Array(input);
        pcmChunks.push(copy);
        bufferedSamples += copy.length;

        // Cap buffer by sample count (~12s) rather than chunk count, because
        // AudioWorklet delivers small 128-sample quanta (~2.67 ms at 48 kHz).
        while (bufferedSamples > maxBufferSamples && pcmChunks.length > 1) {
          const dropped = pcmChunks.shift();
          bufferedSamples -= dropped.length;
        }

        const elapsed = now - chunkStartedAt;

        const silenceDuration = lastVoiceAt
          ? now - lastVoiceAt
          : elapsed;

        // Flush after a pause or after reaching the maximum
        // chunk duration.
        if (
          (elapsed >= 4500 && silenceDuration >= 500) ||
          elapsed >= 10000
        ) {
          flushChunk();
        }
      };

      // Keep the audio graph active without playing captured
      // microphone audio back through the speakers.
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);
    } catch (err) {
      console.error("AudioWorklet initialization failed:", err);

      try {
        await ctx.close();
      } catch {
        // Ignore context cleanup errors.
      }

      if (liveAudioCtxRef.current === ctx) {
        liveAudioCtxRef.current = null;
      }

      liveProcessorRef.current = null;
      liveSourceRef.current = null;
      liveSilentGainRef.current = null;

      setError(
        `Live audio processing could not start: ${
          err.message || "Unknown error"
        }`
      );
    }
  };  const startCapture = async (options = {}) => {
    const { forceConsent = false, modeOverride = null, autoTitle = "" } =
      options && typeof options.preventDefault !== "function" ? options : {};

    const effectiveConsent = forceConsent || consentConfirmed;
    const effectiveMode = modeOverride || captureMode;

    if (
      startingCaptureRef.current ||
      recorderRef.current?.state === "recording"
    ) {
      return;
    }

    setError("");
    setFeedback("");

    if (!effectiveConsent) {
      setError(
        "Participant recording consent must be confirmed before starting capture."
      );
      return;
    }

    startingCaptureRef.current = true;

    let stream = null;
    let stopCleanup = null;

    try {
      chunksRef.current = [];
      setLiveSegments([]);
      setRecordedBlob(null);
      setAudioUrl(null);
      setSeconds(0);

      if (forceConsent) setConsentConfirmed(true);
      if (modeOverride) setCaptureMode(modeOverride);
      if (autoTitle && !title.trim()) setTitle(autoTitle);

      if (
        effectiveMode === "teams_participants" ||
        effectiveMode === "audio_video"
      ) {
        const mixed = await createMixedParticipantAudioStream({
          includeVideo: effectiveMode === "audio_video",
        });

        stream = mixed.stream;
        stopCleanup = mixed.stopAll;

        setActiveTracks({
          mic: Boolean(mixed.hasMicrophoneAudio),
          system: Boolean(mixed.hasSystemAudio),
          video: stream.getVideoTracks().length > 0,
        });

        if (!mixed.hasSystemAudio) {
          setFeedback(
            "Capturing microphone audio (no system audio track detected from Teams/display)."
          );
        } else if (!mixed.hasMicrophoneAudio) {
          setFeedback(
            "Capturing system/Teams audio (no local microphone track detected)."
          );
        }
      } else {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });

        setActiveTracks({
          mic: stream.getAudioTracks().length > 0,
          system: false,
          video: false,
        });
      }

      streamRef.current = stream;
      cleanupStreamRef.current = stopCleanup;

      const hasVideo = stream.getVideoTracks().length > 0;

      const candidateMimes = hasVideo
        ? ["video/webm;codecs=vp8,opus", "video/webm"]
        : ["audio/webm;codecs=opus", "audio/webm"];

      const preferredMime =
        typeof MediaRecorder !== "undefined"
          ? candidateMimes.find((m) =>
              MediaRecorder.isTypeSupported?.(m)
            )
          : undefined;

      let recorder;

      try {
        recorder = new MediaRecorder(stream, {
          ...(preferredMime ? { mimeType: preferredMime } : {}),
          audioBitsPerSecond: 128000,
        });

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            chunksRef.current.push(e.data);
          }
        };

        recorder.onstop = () => {
          const blob = new Blob(chunksRef.current, {
            type:
              recorder.mimeType ||
              (hasVideo ? "video/webm" : "audio/webm"),
          });

          if (blob.size > 0) {
            setRecordedBlob(blob);
            setAudioUrl(URL.createObjectURL(blob));
            setDownloadName(
              `metakeet-capture-${Date.now()}.webm`
            );

            if (autoStopUploadRef.current) {
              autoStopUploadRef.current = false;
              uploadRecordingAndRunMom(blob);
            }
          }

          if (cleanupStreamRef.current) {
            cleanupStreamRef.current();
            cleanupStreamRef.current = null;
          } else {
            stream.getTracks().forEach((t) => t.stop());
          }

          streamRef.current = null;
        };

        recorder.start();
      } catch {
        recorder = new MediaRecorder(stream);

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            chunksRef.current.push(e.data);
          }
        };

        recorder.onstop = () => {
          const blob = new Blob(chunksRef.current, {
            type:
              recorder.mimeType ||
              (hasVideo ? "video/webm" : "audio/webm"),
          });

          if (blob.size > 0) {
            setRecordedBlob(blob);
            setAudioUrl(URL.createObjectURL(blob));
            setDownloadName(
              `metakeet-capture-${Date.now()}.webm`
            );

            if (autoStopUploadRef.current) {
              autoStopUploadRef.current = false;
              uploadRecordingAndRunMom(blob);
            }
          }

          if (cleanupStreamRef.current) {
            cleanupStreamRef.current();
            cleanupStreamRef.current = null;
          } else {
            stream.getTracks().forEach((t) => t.stop());
          }

          streamRef.current = null;
        };

        recorder.start();
      }

      recorderRef.current = recorder;

      setStatus("Recording");

      timerRef.current = setInterval(
        () => setSeconds((s) => s + 1),
        1000
      );

      liveActiveRef.current = true;

      // AudioWorklet initialization is asynchronous.
      void runLiveAudioWindow(stream);
    } catch (err) {
      if (stopCleanup) {
        stopCleanup();
      } else if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }

      streamRef.current = null;
      cleanupStreamRef.current = null;

      setError(
        err.message ||
          "Unable to access microphone or screen capture."
      );

      setStatus("Idle");
    } finally {
      startingCaptureRef.current = false;
    }
  };

  const pauseCapture = () => {
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.pause();
      clearInterval(timerRef.current);
      stopLiveTranscriptionLoop();
      setStatus("Paused");
    }
  };

  const resumeCapture = () => {
    if (recorderRef.current?.state === "paused") {
      recorderRef.current.resume();

      timerRef.current = setInterval(
        () => setSeconds((s) => s + 1),
        1000
      );

      liveActiveRef.current = true;

      void runLiveAudioWindow(streamRef.current);

      setStatus("Recording");
    }
  };

  const stopCapture = () => {
    clearInterval(timerRef.current);
    stopLiveTranscriptionLoop();

    if (
      recorderRef.current &&
      recorderRef.current.state !== "inactive"
    ) {
      recorderRef.current.stop();
    }

    setActiveTracks({
      mic: false,
      system: false,
      video: false,
    });

    setStatus("Idle");
  };

  const uploadRecordingAndRunMom = async (blobOverride = null) => {
    const targetBlob = blobOverride || recordedBlob;

    if (!targetBlob) return;

    setError("");

    setFeedback(
      "Saving recording and running Faster-Whisper + Gemini AI pipeline..."
    );

    setSavingPipeline(true);

    try {
      const mtgRes = await platformApi.createMeeting({
        title:
          title.trim() ||
          authorizedTrigger?.title ||
          `Meeting (${new Date().toLocaleString()})`,
        project: project.trim(),
        durationMinutes: Math.max(
          1,
          Math.round(seconds / 60)
        ),
        status: "Completed",
        captureMode,
        teamsMeetingId:
          authorizedTrigger?.graphEventId || "",
        participants: [
          {
            displayName: "Local Host",
            consentConfirmed: true,
          },
        ],
      });

      const form = new FormData();

      form.append(
        "media",
        targetBlob,
        `meeting-${Date.now()}.webm`
      );

      form.append("meetingId", mtgRes.meeting.id);

      form.append(
        "recordingType",
        captureMode === "audio_video"
          ? "audio_video"
          : "audio_only"
      );

      form.append("durationSeconds", String(seconds));
      form.append("consentConfirmed", "true");
      form.append("language", "en-IN");

      const uploadRes = await platformApi.uploadRecording(form);

      if (
        authorizedTrigger?.id &&
        !String(authorizedTrigger.id).startsWith("local_")
      ) {
        platformApi
          .updateMeetingTriggerStatus(authorizedTrigger.id, {
            status: "completed",
            meetingId: mtgRes.meeting.id,
          })
          .catch(() => {});
      }

      setAuthorizedTrigger(null);

      const proc = uploadRes?.processing;
      const summaryParts = [];

      if (proc?.transcriptSaved && !proc?.noSpeechDetected) {
        summaryParts.push(
          `Transcript (${proc.segmentCount} segments)`
        );
      }

      if (proc?.summarySaved) {
        summaryParts.push("AI Summary");
      }

      if (proc?.actionItemsCreated > 0) {
        summaryParts.push(
          `${proc.actionItemsCreated} Action Item(s)`
        );
      }

      if (proc?.emailDraftCreated) {
        summaryParts.push("Follow-up Email Draft");
      }

      if (
        proc?.warnings?.length > 0 &&
        summaryParts.length === 0
      ) {
        setFeedback(
          "Recording saved, but no AI output was generated."
        );

        setError(proc.warnings.join(" "));
      } else {
        setFeedback(
          `Meeting saved${
            summaryParts.length
              ? ` — Generated: ${summaryParts.join(", ")}.`
              : "."
          }`
        );

        if (proc?.warnings?.length > 0) {
          setError(proc.warnings.join(" "));
        }
      }

      setTitle("");
      setProject("");
      setRecordedBlob(null);
      setAudioUrl(null);
    } catch (err) {
      setError(err.message);
      setFeedback("");
    } finally {
      setSavingPipeline(false);
    }
  };

  const saveMeetingAndRecording = () =>
    uploadRecordingAndRunMom(null);

  const authorizeAndLaunchTeams = async (triggerPayload) => {
    setError("");

    const activeTrig =
      triggerPayload || pendingMeetingTrigger;

    if (!activeTrig) return;

    setTitle(
      activeTrig.title || "Scheduled Microsoft Teams Meeting"
    );

    setConsentConfirmed(true);
    setCaptureMode("teams_participants");
    setAuthorizedTrigger(activeTrig);
    setPendingMeetingTrigger(null);

    if (
      activeTrig.id &&
      !String(activeTrig.id).startsWith("local_")
    ) {
      platformApi
        .updateMeetingTriggerStatus(activeTrig.id, {
          status: "accepted",
        })
        .catch(() => {});
    }

    if (window.metakeetDesktop?.launchTeamsMeeting) {
      const res =
        await window.metakeetDesktop.launchTeamsMeeting({
          joinUrl: activeTrig.joinUrl,
          title: activeTrig.title,
        });

      if (res?.launched) {
        setFeedback(
          `Opened Microsoft Teams for "${activeTrig.title}". Join the meeting in Teams — METAKEET AI is monitoring call status to capture all participants' audio.`
        );
      } else {
        setError(
          res?.error ||
            "Could not launch Microsoft Teams desktop app."
        );
      }
    } else if (activeTrig.joinUrl) {
      window.open(
        activeTrig.joinUrl,
        "_blank",
        "noopener,noreferrer"
      );

      setFeedback(
        `Opened meeting link for "${activeTrig.title}". Start All-Participant Audio Capture once inside the call.`
      );
    }
  };

  const dismissTrigger = async () => {
    if (
      pendingMeetingTrigger?.id &&
      !String(pendingMeetingTrigger.id).startsWith("local_")
    ) {
      platformApi
        .updateMeetingTriggerStatus(
          pendingMeetingTrigger.id,
          { status: "dismissed" }
        )
        .catch(() => {});
    }

    setPendingMeetingTrigger(null);
  };

  useEffect(() => {
    const snap = teamsMonitorState;

    if (!snap) return;

    const timer = setTimeout(() => {
      if (snap.inActiveCall) {
        callEndConsecutiveIdleRef.current = 0;

        if (
          !autoCallActiveRef.current &&
          status === "Idle" &&
          (authorizedTrigger || autoRecordTeamsCalls)
        ) {
          autoCallActiveRef.current = true;

          const detectedTitle =
            authorizedTrigger?.title ||
            (snap.matchedTitle &&
            !snap.matchedTitle.includes("Active Audio")
              ? snap.matchedTitle.replace(
                  /\s*\|\s*Microsoft Teams$/i,
                  ""
                )
              : "") ||
            `Microsoft Teams Meeting (${new Date().toLocaleTimeString(
              [],
              { hour: "2-digit", minute: "2-digit" }
            )})`;

          if (
            authorizedTrigger?.id &&
            !String(authorizedTrigger.id).startsWith("local_")
          ) {
            platformApi
              .updateMeetingTriggerStatus(
                authorizedTrigger.id,
                { status: "recording" }
              )
              .catch(() => {});
          }

          startCapture({
            forceConsent: true,
            modeOverride: "teams_participants",
            autoTitle: detectedTitle,
          });

          setFeedback(
            `Active Teams call detected (${
              snap.matchedTitle ||
              snap.detectionReason ||
              "Meeting"
            }) — recording Teams system audio + microphone.`
          );
        }
      } else if (
        autoCallActiveRef.current &&
        status === "Recording"
      ) {
        callEndConsecutiveIdleRef.current += 1;

        // Require 2 consecutive idle polls (~6s) to avoid
        // stopping on transient Teams window updates.
        if (callEndConsecutiveIdleRef.current >= 2) {
          autoCallActiveRef.current = false;
          callEndConsecutiveIdleRef.current = 0;
          autoStopUploadRef.current = true;

          stopCapture();

          setFeedback(
            "Teams call ended — saving audio, transcribing, and generating MOM + email draft..."
          );
        }
      }
    }, 0);

    return () => clearTimeout(timer);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    teamsMonitorState,
    authorizedTrigger,
    status,
    autoRecordTeamsCalls,
  ]);

  useEffect(() => {
    if (!autoCallEvent) return;

    const timer = setTimeout(() => {
      if (
        status === "Idle" &&
        !autoCallActiveRef.current
      ) {
        autoCallActiveRef.current = true;
        callEndConsecutiveIdleRef.current = 0;

        const detectedTitle =
          autoCallEvent.matchedTitle &&
          !autoCallEvent.matchedTitle.includes("Active Audio")
            ? autoCallEvent.matchedTitle.replace(
                /\s*\|\s*Microsoft Teams$/i,
                ""
              )
            : `Microsoft Teams Meeting (${new Date().toLocaleTimeString(
                [],
                { hour: "2-digit", minute: "2-digit" }
              )})`;

        setAutoCallEvent(null);

        startCapture({
          forceConsent: true,
          modeOverride: "teams_participants",
          autoTitle: detectedTitle,
        });

        setFeedback(
          `Joined Teams call (${
            autoCallEvent.matchedTitle || "Active Call"
          }) — automatic audio recording active.`
        );
      }
    }, 0);

    return () => clearTimeout(timer);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCallEvent, status]);

  return (
    <div className="live-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">
            MEETING CAPTURE &amp; SYNC
          </p>

          <h1>Live Meeting Intelligence</h1>

          <p>
            Record local audio or permitted screen share and
            automatically prepare transcripts, summaries, and
            action items.
          </p>
        </div>

        <StatusBadge
          label={status === "Idle" ? "Ready" : status}
          variant={
            status === "Recording"
              ? "danger"
              : status === "Paused"
              ? "warning"
              : "neutral"
          }
        />
      </div>

      {pendingMeetingTrigger && (
        <div className="content-card mb-20">
          <div className="card-heading">
            <div>
              <h3>
                Scheduled Teams Meeting Triggered (
                {pendingMeetingTrigger.source})
              </h3>

              <p>
                <strong>
                  {pendingMeetingTrigger.title}
                </strong>

                {pendingMeetingTrigger.startTime
                  ? ` · ${new Date(
                      pendingMeetingTrigger.startTime
                    ).toLocaleString()}`
                  : ""}
              </p>
            </div>

            <StatusBadge
              label="Authorization Required"
              variant="warning"
            />
          </div>

          <p className="mb-16">
            METAKEET AI will open Microsoft Teams on your
            laptop, monitor when you join, and capture all
            participants&apos; audio (system loopback + mic).
            It will never auto-join without your authorization.
          </p>

          <div className="header-actions">
            <button
              type="button"
              className="primary-button"
              onClick={() =>
                authorizeAndLaunchTeams(
                  pendingMeetingTrigger
                )
              }
            >
              <Video size={14} />
              Authorize: Open Teams & Monitor Call
            </button>

            <button
              type="button"
              className="secondary-button"
              onClick={dismissTrigger}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {(isElectronDesktop ||
        teamsMonitorState?.monitoring) && (
        <div className="content-card mb-20">
          <div className="info-banner mb-12">
            <Laptop size={16} />

            <span>
              <strong>
                Windows Desktop Companion Active:
              </strong>{" "}
              WASAPI system loopback enabled for all-participant
              Teams audio capture.{" "}
              {teamsMonitorState?.monitoring
                ? teamsMonitorState.inActiveCall
                  ? `In active Teams call (${teamsMonitorState.matchedTitle || teamsMonitorState.detectionReason}).`
                  : teamsMonitorState.teamsRunning
                  ? "Teams desktop detected — waiting for call join."
                  : "Background monitor watching for Microsoft Teams calls..."
                : "Ready to monitor Microsoft Teams calls automatically."}
            </span>
          </div>

          <label className="consent-checkbox-row">
            <input
              type="checkbox"
              checked={autoRecordTeamsCalls}
              onChange={(e) =>
                setAutoRecordTeamsCalls(e.target.checked)
              }
            />

            <span>
              Auto-detect active Microsoft Teams calls and
              automatically record system audio + microphone
            </span>
          </label>
        </div>
      )}

      <div className="info-banner mb-20">
        <ShieldCheck size={16} />

        <span>
          <strong>Microsoft Teams Media Boundary:</strong>{" "}
          Local microphone capture records only your device
          audio. Select{" "}
          <strong>
            All Teams Participants (System Audio + Mic)
          </strong>{" "}
          in the Windows Desktop Companion (or share
          system/tab audio in browser) to capture remote
          participants.
        </span>
      </div>

      <div className="content-card mb-20">
        <div className="card-heading">
          <div>
            <h3>
              Microsoft Teams (M365) Meeting Sync & Side Panel
            </h3>

            <p>
              {teamsStatus?.connected
                ? `Microsoft 365 OAuth connected${
                    teamsStatus.connectedAccountEmail
                      ? ` (${teamsStatus.connectedAccountEmail})`
                      : ""
                  } — ready to fetch online meetings via Microsoft Graph.`
                : teamsStatus?.allowPersonalAccounts
                ? "Microsoft Teams OAuth not connected yet. Personal or workspace Microsoft emails are allowed for testing under Integrations."
                : `Microsoft Teams OAuth not connected yet. Connect with a Microsoft 365 work/school email${
                    teamsStatus?.workspaceDomain
                      ? ` (@${teamsStatus.workspaceDomain})`
                      : ""
                  } under Integrations to sync real Teams meetings.`}
            </p>
          </div>

          <StatusBadge
            label={
              teamsStatus?.connected
                ? "Teams Connected"
                : teamsStatus?.status || "Not Connected"
            }
            variant={
              teamsStatus?.connected
                ? "success"
                : "warning"
            }
          />
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="primary-button"
            disabled={syncingTeams}
            onClick={syncAllTeamsToPostgres}
          >
            <RefreshCw size={14} />

            {syncingTeams
              ? "Syncing Teams..."
              : "Sync Teams & Transcripts"}
          </button>

          <button
            type="button"
            className="secondary-button"
            disabled={syncingTeams}
            onClick={syncTeamsCalendar}
          >
            <RefreshCw size={14} />
            Preview Teams Calendar
          </button>

          <a
            href="/?teamsSidePanel=1"
            target="_blank"
            rel="noreferrer"
            className="secondary-button"
          >
            <Video size={14} />
            Open Teams Side Panel
            <ExternalLink size={12} />
          </a>
        </div>

        {teamsMeetings.length > 0 && (
          <div className="table-responsive mt-16">
            <table className="saas-table">
              <thead>
                <tr>
                  <th>Teams Meeting</th>
                  <th>Start</th>
                  <th>Attendees</th>
                  <th></th>
                </tr>
              </thead>

              <tbody>
                {teamsMeetings.map((m) => (
                  <tr key={m.graphEventId}>
                    <td>
                      <strong>{m.title}</strong>
                    </td>

                    <td>
                      {m.startTime
                        ? new Date(
                            m.startTime
                          ).toLocaleString()
                        : "—"}
                    </td>

                    <td>
                      {m.attendees?.length || 0}
                    </td>

                    <td>
                      <div className="header-actions">
                        <button
                          type="button"
                          className="primary-button"
                          onClick={() =>
                            authorizeAndLaunchTeams({
                              id: `local_${m.graphEventId}`,
                              graphEventId: m.graphEventId,
                              title: m.title,
                              joinUrl: m.joinUrl,
                              startTime: m.startTime,
                              source: "calendar",
                            })
                          }
                        >
                          <Video size={14} />
                          Open in Teams Desktop
                        </button>

                        <button
                          type="button"
                          className="secondary-button"
                          disabled={Boolean(
                            importingIds[
                              m.graphEventId || m.title || "meeting"
                            ]
                          )}
                          onClick={() => importMeeting(m)}
                        >
                          {importingIds[
                            m.graphEventId || m.title || "meeting"
                          ]
                            ? "Importing..."
                            : "Import Meeting"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {teamsSlowMessage && (
          <div className="info-banner mt-16">
            <Clock size={15} />
            <span>{teamsSlowMessage}</span>
          </div>
        )}
      </div>

      {error && (
        <div className="error-banner">{error}</div>
      )}

      {feedback && (
        <div className="success-banner">{feedback}</div>
      )}

      <div className="content-card">
        <div className="form-two-col mb-16">
          <label>
            <span>Meeting Title</span>

            <input
              type="text"
              className="text-input full-width"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Q1 Product Architecture Review"
            />
          </label>

          <label>
            <span>Project / Initiative (Optional)</span>

            <input
              type="text"
              className="text-input full-width"
              value={project}
              onChange={(e) => setProject(e.target.value)}
              placeholder="e.g., Client Portal"
            />
          </label>
        </div>

        <div className="mode-tabs-bar">
          <button
            type="button"
            className={`mode-tab ${
              captureMode === "audio_only" ? "active" : ""
            }`}
            onClick={() => setCaptureMode("audio_only")}
            disabled={status !== "Idle"}
          >
            <Mic size={15} />
            Local Microphone (Audio Only)
          </button>

          <button
            type="button"
            className={`mode-tab ${
              captureMode === "teams_participants"
                ? "active"
                : ""
            }`}
            onClick={() =>
              setCaptureMode("teams_participants")
            }
            disabled={status !== "Idle"}
          >
            <Users size={15} />
            All Teams Participants (System Audio + Mic)
          </button>

          <button
            type="button"
            className={`mode-tab ${
              captureMode === "audio_video" ? "active" : ""
            }`}
            onClick={() => setCaptureMode("audio_video")}
            disabled={status !== "Idle"}
          >
            <Monitor size={15} />
            Screen Share + Mic (Audio & Video)
          </button>
        </div>

        <label className="consent-checkbox-row mb-16">
          <input
            type="checkbox"
            checked={consentConfirmed}
            onChange={(e) =>
              setConsentConfirmed(e.target.checked)
            }
          />

          <span>
            I confirm that all meeting participants have been
            notified and consented to recording.
          </span>
        </label>

        <div className="recording-display">
          <div className="recording-information">
            <h3>
              {status === "Idle"
                ? "Ready to capture"
                : `Capture ${status}`}
            </h3>

            <p>
              {captureMode === "teams_participants"
                ? "Captures Windows system loopback audio (all Teams participants) + microphone."
                : captureMode === "audio_video"
                ? "Captures permitted screen/window video + system audio + microphone."
                : "Captures local microphone input."}
            </p>
          </div>

          <div className="recording-timer">
            <Clock size={16} />
            <span>{formatTimer(seconds)}</span>
          </div>
        </div>

        {(status === "Recording" ||
          status === "Paused") && (
          <div className="audio-meter-panel mt-16">
            <div className="audio-meter-header">
              <div className="audio-source-chips">
                <span className="audio-meter-label">
                  Input Level
                </span>

                {activeTracks.mic && (
                  <StatusBadge
                    label="Mic Active"
                    variant="success"
                  />
                )}

                {activeTracks.system && (
                  <StatusBadge
                    label="System Audio"
                    variant="blue"
                  />
                )}

                {activeTracks.video && (
                  <StatusBadge
                    label="Screen Video"
                    variant="neutral"
                  />
                )}
              </div>

              <strong
                ref={meterTextRef}
                className="audio-meter-pct"
              >
                0%
              </strong>
            </div>

            <div
              className="audio-meter-track"
              aria-label="Live audio input level"
            >
              <div
                ref={meterBarRef}
                className="audio-meter-fill"
              />
            </div>

            {status === "Recording" &&
              silenceWarning && (
                <p className="audio-meter-warning">
                  No audio signal detected — verify your
                  microphone or Teams system audio source.
                </p>
              )}
          </div>
        )}

        <div className="meeting-controls mt-16">
          {status === "Idle" && (
            <button
              type="button"
              className="primary-button"
              onClick={startCapture}
            >
              <Mic size={16} />
              Start Capture
            </button>
          )}

          {status === "Recording" && (
            <>
              <button
                type="button"
                className="secondary-button"
                onClick={pauseCapture}
              >
                <Pause size={16} />
                Pause
              </button>

              <button
                type="button"
                className="danger-button"
                onClick={stopCapture}
              >
                <Square size={16} />
                Stop Capture
              </button>
            </>
          )}

          {status === "Paused" && (
            <>
              <button
                type="button"
                className="primary-button"
                onClick={resumeCapture}
              >
                <Play size={16} />
                Resume
              </button>

              <button
                type="button"
                className="danger-button"
                onClick={stopCapture}
              >
                <Square size={16} />
                Stop Capture
              </button>
            </>
          )}
        </div>

        {(status === "Recording" ||
          liveSegments.length > 0) && (
          <div className="content-card mt-16">
            <div className="card-heading">
              <div>
                <h3>
                  Live Meeting Transcription (Faster-Whisper)
                </h3>

                <p>
                  Pause-aware 16 kHz PCM speech streaming with
                  silence gating; full high-bitrate recording
                  is processed for MOM on stop.
                </p>
              </div>

              <StatusBadge
                label={
                  liveTranscribing
                    ? "Transcribing..."
                    : "Live STT Active"
                }
                variant={
                  liveTranscribing ? "blue" : "success"
                }
              />
            </div>

            {liveSegments.length === 0 ? (
              <p className="muted">
                Listening for speech...
              </p>
            ) : (
              <div className="notes-list">
                {liveSegments.map((seg) => (
                  <div className="note-card" key={seg.id}>
                    <div className="note-head">
                      <strong>{seg.speaker}</strong>
                      <span>{seg.time}</span>
                    </div>

                    <p>{seg.text}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {audioUrl && status === "Idle" && (
          <div className="audio-playback-row mt-16">
            <audio controls src={audioUrl} />

            <a
              href={audioUrl}
              download={downloadName}
              className="secondary-button"
            >
              <Download size={15} />
              Download Local File
            </a>

            <button
              type="button"
              className="primary-button"
              disabled={savingPipeline}
              onClick={saveMeetingAndRecording}
            >
              <Save size={15} />

              {savingPipeline
                ? "Processing AI Transcript & Summary..."
                : "Save, Transcribe & Summarize"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}