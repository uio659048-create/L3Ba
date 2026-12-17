import { useCallback, useEffect, useRef, useState } from 'react';
import type { RoomState, VoiceEffectId } from '../shared/types.ts';
import type { RtcSignalPayload } from './useMultiplayer.ts';

export const VOICE_EFFECTS: Array<{ id: VoiceEffectId; labelAr: string; descAr: string }> = [
  { id: 'normal', labelAr: 'طبيعي', descAr: 'صوتك الواضح بدون تعديل' },
  { id: 'robot', labelAr: 'روبوت آلي', descAr: 'تعديل إلكتروني بنبرة معدنية' },
  { id: 'helium', labelAr: 'هيليوم (رفيع)', descAr: 'نبرة حادة سريعة مضحكة' },
  { id: 'deep', labelAr: 'وحش (عميق)', descAr: 'صوت ضخم مرعب ومنخفض' },
  { id: 'radio', labelAr: 'لاسلكي فضاء', descAr: 'إرسال راديو عسكري مضغوط' },
  { id: 'echo', labelAr: 'صدى المسرح', descAr: 'صدى قاعة درامي متكرر' },
];

function makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 44100;
  const buffer = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buffer);
  const deg = Math.PI / 180;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

interface UseVoiceChatOptions {
  room: RoomState | null;
  playerId: string | null;
  sendVoiceState: (micOn: boolean, effect: VoiceEffectId) => void;
  sendRtcSignal: (toPlayerId: string, signalType: 'offer' | 'answer' | 'ice', data: unknown) => void;
  setRtcHandler: (handler: ((sig: RtcSignalPayload) => void) | null) => void;
}

export function useVoiceChat({
  room,
  playerId,
  sendVoiceState,
  sendRtcSignal,
  setRtcHandler,
}: UseVoiceChatOptions) {
  const [micOn, setMicOn] = useState(false);
  const [effect, setEffect] = useState<VoiceEffectId>('normal');
  const [deafened, setDeafened] = useState(false);
  const [selfMonitor, setSelfMonitor] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [peerCount, setPeerCount] = useState(0);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const rawStreamRef = useRef<MediaStream | null>(null);
  const processedStreamRef = useRef<MediaStream | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const destNodeRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const effectNodesRef = useRef<AudioNode[]>([]);
  const effectTimersRef = useRef<number[]>([]);
  const monitorGainRef = useRef<GainNode | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteAudioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  const cleanupEffectGraph = useCallback(() => {
    effectTimersRef.current.forEach((id) => window.clearInterval(id));
    effectTimersRef.current = [];
    effectNodesRef.current.forEach((node) => {
      try {
        node.disconnect();
        if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
          (node as OscillatorNode).stop();
        }
      } catch {
        // ignore cleanup errors
      }
    });
    effectNodesRef.current = [];
  }, []);

  const rebuildEffectChain = useCallback(
    (selectedEffect: VoiceEffectId, monitorOn: boolean) => {
      const ctx = audioCtxRef.current;
      const src = sourceNodeRef.current;
      const dest = destNodeRef.current;
      const analyser = analyserRef.current;
      if (!ctx || !src || !dest || !analyser) return;

      try {
        src.disconnect();
      } catch {
        // ignore
      }
      cleanupEffectGraph();

      const outGain = ctx.createGain();
      outGain.gain.value = 1.0;

      const monGain = ctx.createGain();
      monGain.gain.value = monitorOn ? 0.65 : 0;
      monitorGainRef.current = monGain;

      const nodesToTrack: AudioNode[] = [outGain, monGain];

      if (selectedEffect === 'normal') {
        const comp = ctx.createDynamicsCompressor();
        src.connect(comp);
        comp.connect(outGain);
        nodesToTrack.push(comp);
      } else if (selectedEffect === 'robot') {
        // Ring modulator + metallic bandpass
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1200;
        bp.Q.value = 1.4;

        const ringGain = ctx.createGain();
        ringGain.gain.value = 0.0;

        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = 52;
        const oscDepth = ctx.createGain();
        oscDepth.gain.value = 0.9;
        osc.connect(oscDepth);
        oscDepth.connect(ringGain.gain);
        osc.start();

        const shaper = ctx.createWaveShaper();
        shaper.curve = makeDistortionCurve(25);

        src.connect(bp);
        bp.connect(ringGain);
        ringGain.connect(shaper);
        shaper.connect(outGain);

        nodesToTrack.push(bp, ringGain, osc, oscDepth, shaper);
      } else if (selectedEffect === 'helium' || selectedEffect === 'deep') {
        const isUp = selectedEffect === 'helium';
        const filter = ctx.createBiquadFilter();
        filter.type = isUp ? 'highshelf' : 'lowshelf';
        filter.frequency.value = isUp ? 950 : 320;
        filter.gain.value = isUp ? 9 : 11;

        const formant = ctx.createBiquadFilter();
        formant.type = 'peaking';
        formant.frequency.value = isUp ? 1950 : 185;
        formant.Q.value = 1.8;
        formant.gain.value = 8;

        // Dual-delay pitch shifter using LFO modulation on delayTime
        const delayA = ctx.createDelay(0.2);
        const delayB = ctx.createDelay(0.2);
        delayA.delayTime.value = 0.025;
        delayB.delayTime.value = 0.05;

        const gainA = ctx.createGain();
        const gainB = ctx.createGain();
        gainA.gain.value = 0.65;
        gainB.gain.value = 0.65;

        let phase = 0;
        const timerId = window.setInterval(() => {
          const step = isUp ? 0.032 : -0.026;
          phase = (phase + step + 1) % 1;
          const phaseB = (phase + 0.5) % 1;
          const now = ctx.currentTime;
          delayA.delayTime.setTargetAtTime(0.012 + phase * 0.045, now, 0.01);
          delayB.delayTime.setTargetAtTime(0.012 + phaseB * 0.045, now, 0.01);
          gainA.gain.setTargetAtTime(Math.sin(phase * Math.PI) * 0.85, now, 0.01);
          gainB.gain.setTargetAtTime(Math.sin(phaseB * Math.PI) * 0.85, now, 0.01);
        }, 20);
        effectTimersRef.current.push(timerId);

        src.connect(filter);
        filter.connect(formant);
        formant.connect(delayA);
        formant.connect(delayB);
        delayA.connect(gainA);
        delayB.connect(gainB);
        gainA.connect(outGain);
        gainB.connect(outGain);

        nodesToTrack.push(filter, formant, delayA, delayB, gainA, gainB);
      } else if (selectedEffect === 'radio') {
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 550;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2300;
        const shaper = ctx.createWaveShaper();
        shaper.curve = makeDistortionCurve(45);
        const comp = ctx.createDynamicsCompressor();
        src.connect(hp);
        hp.connect(lp);
        lp.connect(shaper);
        shaper.connect(comp);
        comp.connect(outGain);
        nodesToTrack.push(hp, lp, shaper, comp);
      } else if (selectedEffect === 'echo') {
        const delay = ctx.createDelay(1.0);
        delay.delayTime.value = 0.24;
        const feedback = ctx.createGain();
        feedback.gain.value = 0.42;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2600;

        src.connect(outGain);
        src.connect(delay);
        delay.connect(lp);
        lp.connect(feedback);
        feedback.connect(delay);
        lp.connect(outGain);
        nodesToTrack.push(delay, feedback, lp);
      }

      outGain.connect(analyser);
      outGain.connect(dest);
      outGain.connect(monGain);
      monGain.connect(ctx.destination);

      effectNodesRef.current = nodesToTrack;
    },
    [cleanupEffectGraph]
  );

  // Live audio level meter
  useEffect(() => {
    if (!micOn) {
      setMicLevel(0);
      return;
    }
    const id = window.setInterval(() => {
      const analyser = analyserRef.current;
      if (!analyser) return;
      const data = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / data.length);
      setMicLevel(Math.min(100, Math.round(rms * 320)));
    }, 80);
    return () => window.clearInterval(id);
  }, [micOn]);

  // Helper: create or get RTCPeerConnection for a peer
  const ensurePeer = useCallback(
    (remoteId: string, initiateOffer: boolean) => {
      let pc = peersRef.current.get(remoteId);
      if (!pc) {
        pc = new RTCPeerConnection({
          iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
        });
        peersRef.current.set(remoteId, pc);
        setPeerCount(peersRef.current.size);

        if (processedStreamRef.current) {
          processedStreamRef.current.getTracks().forEach((track) => {
            pc!.addTrack(track, processedStreamRef.current!);
          });
        }

        pc.onicecandidate = (ev) => {
          if (ev.candidate) {
            sendRtcSignal(remoteId, 'ice', ev.candidate.toJSON());
          }
        };

        pc.ontrack = (ev) => {
          const stream = ev.streams[0];
          if (!stream) return;
          let audioEl = remoteAudioElsRef.current.get(remoteId);
          if (!audioEl) {
            audioEl = document.createElement('audio');
            audioEl.autoplay = true;
            remoteAudioElsRef.current.set(remoteId, audioEl);
          }
          audioEl.srcObject = stream;
          audioEl.muted = deafened;
          audioEl.play().catch(() => {});
        };

        pc.onconnectionstatechange = () => {
          if (pc?.connectionState === 'failed' || pc?.connectionState === 'closed') {
            peersRef.current.delete(remoteId);
            setPeerCount(peersRef.current.size);
          }
        };
      }

      if (initiateOffer && pc.signalingState === 'stable') {
        pc.createOffer()
          .then((offer) => pc!.setLocalDescription(offer).then(() => offer))
          .then((offer) => sendRtcSignal(remoteId, 'offer', offer))
          .catch(() => {});
      }

      return pc;
    },
    [deafened, sendRtcSignal]
  );

  // Sync deafened state across active remote audio elements
  useEffect(() => {
    for (const audioEl of remoteAudioElsRef.current.values()) {
      audioEl.muted = deafened;
    }
  }, [deafened]);

  const hasRoom = Boolean(room);
  const humanIdsKey = room && playerId
    ? room.players
        .filter((p) => !p.isBot && p.id !== playerId)
        .map((p) => p.id)
        .sort()
        .join(',')
    : '';

  // Register WebRTC signal handler
  useEffect(() => {
    if (!hasRoom || !playerId) {
      setRtcHandler(null);
      return;
    }
    setRtcHandler(async (sig) => {
      const pc = ensurePeer(sig.fromPlayerId, false);
      try {
        if (sig.signalType === 'offer') {
          await pc.setRemoteDescription(new RTCSessionDescription(sig.data as RTCSessionDescriptionInit));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendRtcSignal(sig.fromPlayerId, 'answer', answer);
        } else if (sig.signalType === 'answer') {
          await pc.setRemoteDescription(new RTCSessionDescription(sig.data as RTCSessionDescriptionInit));
        } else if (sig.signalType === 'ice') {
          await pc.addIceCandidate(new RTCIceCandidate(sig.data as RTCIceCandidateInit));
        }
      } catch {
        // ignore negotiation race errors
      }
    });
    return () => setRtcHandler(null);
  }, [hasRoom, playerId, ensurePeer, sendRtcSignal, setRtcHandler]);

  // Connect to peers when human players join/leave
  useEffect(() => {
    if (!hasRoom || !playerId) return;
    const humanIds = humanIdsKey ? humanIdsKey.split(',') : [];

    // Clean up departed peers
    for (const [id, pc] of peersRef.current.entries()) {
      if (!humanIds.includes(id)) {
        pc.close();
        peersRef.current.delete(id);
        const el = remoteAudioElsRef.current.get(id);
        if (el) {
          el.srcObject = null;
          remoteAudioElsRef.current.delete(id);
        }
      }
    }

    // Deterministic initiator: higher ID initiates offer
    for (const remoteId of humanIds) {
      if (playerId > remoteId && !peersRef.current.has(remoteId)) {
        ensurePeer(remoteId, true);
      }
    }
    setPeerCount(peersRef.current.size);
  }, [hasRoom, humanIdsKey, playerId, ensurePeer]);

  const stopMic = useCallback(() => {
    cleanupEffectGraph();
    rawStreamRef.current?.getTracks().forEach((t) => t.stop());
    rawStreamRef.current = null;
    processedStreamRef.current = null;
    sourceNodeRef.current = null;
    destNodeRef.current = null;
    analyserRef.current = null;
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMicOn(false);
    setMicLevel(0);
    sendVoiceState(false, effect);
  }, [cleanupEffectGraph, effect, sendVoiceState]);

  const toggleMic = useCallback(async () => {
    if (micOn) {
      stopMic();
      return;
    }
    setVoiceError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError('المتصفح لا يدعم الوصول إلى الميكروفون.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      const dest = ctx.createMediaStreamDestination();

      audioCtxRef.current = ctx;
      rawStreamRef.current = stream;
      sourceNodeRef.current = src;
      analyserRef.current = analyser;
      destNodeRef.current = dest;
      processedStreamRef.current = dest.stream;

      rebuildEffectChain(effect, selfMonitor);

      // Attach processed audio track to all existing peer connections & renegotiate
      const tracks = dest.stream.getAudioTracks();
      for (const [remoteId, pc] of peersRef.current.entries()) {
        const senders = pc.getSenders();
        tracks.forEach((track) => {
          const audioSender = senders.find((s) => s.track?.kind === 'audio');
          if (audioSender) {
            audioSender.replaceTrack(track).catch(() => {});
          } else {
            pc.addTrack(track, dest.stream);
          }
        });
        if (pc.signalingState === 'stable') {
          pc.createOffer()
            .then((offer) => pc.setLocalDescription(offer).then(() => offer))
            .then((offer) => sendRtcSignal(remoteId, 'offer', offer))
            .catch(() => {});
        }
      }

      setMicOn(true);
      sendVoiceState(true, effect);
    } catch {
      setVoiceError('تعذر تشغيل الميكروفون — يرجى السماح بصلاحية المايك من المتصفح.');
    }
  }, [micOn, stopMic, rebuildEffectChain, effect, selfMonitor, sendRtcSignal, sendVoiceState]);

  const changeEffect = useCallback(
    (nextEffect: VoiceEffectId) => {
      setEffect(nextEffect);
      if (micOn) {
        rebuildEffectChain(nextEffect, selfMonitor);
      }
      sendVoiceState(micOn, nextEffect);
    },
    [micOn, rebuildEffectChain, selfMonitor, sendVoiceState]
  );

  const toggleSelfMonitor = useCallback(() => {
    setSelfMonitor((prev) => {
      const next = !prev;
      if (monitorGainRef.current && audioCtxRef.current) {
        monitorGainRef.current.gain.setTargetAtTime(next ? 0.65 : 0, audioCtxRef.current.currentTime, 0.02);
      }
      return next;
    });
  }, []);

  // Cleanup when leaving room
  useEffect(() => {
    if (!room) {
      stopMic();
      for (const pc of peersRef.current.values()) pc.close();
      peersRef.current.clear();
      remoteAudioElsRef.current.clear();
      setPeerCount(0);
    }
  }, [room, stopMic]);

  useEffect(() => {
    return () => {
      cleanupEffectGraph();
      rawStreamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => {});
      for (const pc of peersRef.current.values()) pc.close();
    };
  }, [cleanupEffectGraph]);

  return {
    micOn,
    effect,
    deafened,
    selfMonitor,
    micLevel,
    voiceError,
    peerCount,
    toggleMic,
    changeEffect,
    toggleDeafen: () => setDeafened((d) => !d),
    toggleSelfMonitor,
    clearVoiceError: () => setVoiceError(null),
  };
}
