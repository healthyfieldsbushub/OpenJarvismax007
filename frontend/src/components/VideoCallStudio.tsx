import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  Volume2,
  MonitorUp,
  PhoneOff,
  PhoneCall,
  Users,
  Send,
  Copy,
  Check,
  RefreshCw,
  ExternalLink,
  Hand,
  Globe,
  ShieldCheck,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { ownerFetch } from '../lib/ownerSession';
import { buildOptionalAuthHeaders } from '../lib/authHeaders';
import { toBrowserProxySrc } from '../lib/proxyUrl';
import { createMeetSpace } from '../lib/workspace';

export type CallProviderMode = 'webrtc' | 'classin' | 'meet' | 'voov';

interface PeerInfo {
  peerId: string;
  displayName: string;
  micOn: boolean;
  camOn: boolean;
  handRaised: boolean;
}

interface ChatItem {
  id: string;
  fromPeerId: string;
  fromDisplayName: string;
  text: string;
  createdAt: string;
}

interface VideoCallStudioProps {
  initialProvider?: CallProviderMode;
  classinCourseId?: string;
  classinClassId?: string;
  classinUserUid?: string;
  onNotice?: (msg: string) => void;
  onError?: (msg: string) => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export function VideoCallStudio({
  initialProvider = 'webrtc',
  classinCourseId = '',
  classinClassId = '',
  classinUserUid = '',
  onNotice,
  onError,
}: VideoCallStudioProps) {
  const { user, workspaceToken, getIdToken, signInWithGoogle } = useAuth();

  const [providerMode, setProviderMode] = useState<CallProviderMode>(initialProvider);
  const [roomId, setRoomId] = useState('proagri-class-1');
  const [displayName, setDisplayName] = useState(() => user?.displayName || 'Instructor');

  // Local media & audio controls
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [handRaised, setHandRaised] = useState(false);
  const [speakerVolume, setSpeakerVolume] = useState(1);
  const [micLevel, setMicLevel] = useState(0);
  const [speakerTestPlaying, setSpeakerTestPlaying] = useState(false);

  // Media devices
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [selectedSpeakerId, setSelectedSpeakerId] = useState('');
  const [selectedCamId, setSelectedCamId] = useState('');

  // Room & WebRTC signaling
  const [inCall, setInCall] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [selfPeerId, setSelfPeerId] = useState<string | null>(null);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [chatMessages, setChatMessages] = useState<ChatItem[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [blackboardNote, setBlackboardNote] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);

  // ClassIn / Google Meet / VooV bridge state
  const [proxyReady, setProxyReady] = useState(false);
  const [proxyTicket, setProxyTicket] = useState<string | null>(null);
  const [ciUseProxy, setCiUseProxy] = useState(true);
  const [ciUrl, setCiUrl] = useState('https://www.classin.com/');
  const [ciLaunchUrl, setCiLaunchUrl] = useState<string | null>(null);
  const [ciUidInput, setCiUidInput] = useState(classinUserUid);
  const [ciCourseInput, setCiCourseInput] = useState(classinCourseId);
  const [ciClassInput, setCiClassInput] = useState(classinClassId);
  const [ciBusy, setCiBusy] = useState(false);

  const [meetSpace, setMeetSpace] = useState<{ meetingUri: string; meetingCode: string } | null>(null);
  const [meetBusy, setMeetBusy] = useState(false);

  const [voovSubject, setVoovSubject] = useState('OpenJarvis Live Class');
  const [voovJoinUrl, setVoovJoinUrl] = useState('https://voovmeeting.com/');
  const [voovUseProxy, setVoovUseProxy] = useState(true);
  const [voovBusy, setVoovBusy] = useState(false);
  const [voovCreatedInfo, setVoovCreatedInfo] = useState<{ meetingCode?: string; joinUrl?: string } | null>(null);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pcMapRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (user?.displayName) setDisplayName(user.displayName);
  }, [user?.displayName]);

  useEffect(() => {
    if (classinUserUid) setCiUidInput(classinUserUid);
    if (classinCourseId) setCiCourseInput(classinCourseId);
    if (classinClassId) setCiClassInput(classinClassId);
  }, [classinUserUid, classinCourseId, classinClassId]);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setAudioInputs(devices.filter((d) => d.kind === 'audioinput'));
      setAudioOutputs(devices.filter((d) => d.kind === 'audiooutput'));
      setVideoInputs(devices.filter((d) => d.kind === 'videoinput'));
    } catch {
      // ignore if permission not granted yet
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
  }, [refreshDevices]);

  // Keep video element attached cleanly
  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = screenStream || localStream;
    }
  }, [localStream, screenStream]);

  // Hot-swap audio/video tracks into active WebRTC peer connections when user changes mic or cam mid-call
  useEffect(() => {
    if (!inCall || !localStreamRef.current) return;
    let cancelled = false;
    void (async () => {
      try {
        const nextStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: selectedMicId ? { exact: selectedMicId } : undefined,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: camOn
            ? {
                deviceId: selectedCamId ? { exact: selectedCamId } : undefined,
                width: { ideal: 1280 },
                height: { ideal: 720 },
              }
            : false,
        });
        if (cancelled) {
          nextStream.getTracks().forEach((t) => t.stop());
          return;
        }
        const nextAudioTrack = nextStream.getAudioTracks()[0];
        const nextVideoTrack = nextStream.getVideoTracks()[0];
        if (nextAudioTrack) nextAudioTrack.enabled = micOn;
        if (nextVideoTrack) nextVideoTrack.enabled = camOn;

        pcMapRef.current.forEach((pc) => {
          pc.getSenders().forEach((sender) => {
            if (sender.track?.kind === 'audio' && nextAudioTrack) {
              void sender.replaceTrack(nextAudioTrack);
            } else if (sender.track?.kind === 'video' && nextVideoTrack && !screenStream) {
              void sender.replaceTrack(nextVideoTrack);
            }
          });
        });

        localStreamRef.current?.getTracks().forEach((t) => t.stop());
        localStreamRef.current = nextStream;
        setLocalStream(nextStream);
        startMicMeter(nextStream);
      } catch {
        // ignore if requested device is unavailable
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMicId, selectedCamId]);

  // Monitor live microphone audio input volume bar
  const startMicMeter = useCallback((stream: MediaStream) => {
    if (analyserRafRef.current) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = audioCtxRef.current || new AudioCtx();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      if (stream.getAudioTracks().length === 0) return;

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          const norm = (data[i] - 128) / 128;
          sum += norm * norm;
        }
        const rms = Math.sqrt(sum / data.length);
        setMicLevel(Math.min(100, Math.round(rms * 320)));
        analyserRafRef.current = requestAnimationFrame(tick);
      };
      analyserRafRef.current = requestAnimationFrame(tick);
    } catch {
      // ignore Web Audio restriction
    }
  }, []);

  // Test Speaker Output Sound cleanly with a gentle Web Audio chime
  const handleTestSpeakerSound = async () => {
    setSpeakerTestPlaying(true);
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error('Web Audio API is unavailable in this browser.');
      const ctx = audioCtxRef.current || new AudioCtx();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') await ctx.resume();

      // Route to selected speaker output if supported cleanly
      const ctxWithSink = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
      if (selectedSpeakerId && typeof ctxWithSink.setSinkId === 'function') {
        await ctxWithSink.setSinkId(selectedSpeakerId).catch(() => {});
      }

      const now = ctx.currentTime;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.04, speakerVolume * 0.22), now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
      gain.connect(ctx.destination);

      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(523.25, now); // C5
      osc1.frequency.setValueAtTime(659.25, now + 0.18); // E5
      osc1.frequency.setValueAtTime(783.99, now + 0.36); // G5
      osc1.connect(gain);
      osc1.start(now);
      osc1.stop(now + 0.74);

      onNotice?.('Audio test chime played on your active speaker output.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to play test chime.';
      setMediaError(msg);
      onError?.(msg);
    } finally {
      setTimeout(() => setSpeakerTestPlaying(false), 780);
    }
  };

  const startLocalAudioVideo = useCallback(
    async (withVideo = true): Promise<MediaStream | null> => {
      setMediaError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        const msg = 'Browser camera/microphone API requires a secure HTTPS context.';
        setMediaError(msg);
        return null;
      }
      try {
        if (localStreamRef.current) {
          localStreamRef.current.getTracks().forEach((t) => t.stop());
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: selectedMicId ? { exact: selectedMicId } : undefined,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: withVideo
            ? {
                deviceId: selectedCamId ? { exact: selectedCamId } : undefined,
                width: { ideal: 1280 },
                height: { ideal: 720 },
              }
            : false,
        });
        localStreamRef.current = stream;
        setLocalStream(stream);
        setMicOn(true);
        setCamOn(withVideo && stream.getVideoTracks().length > 0);
        startMicMeter(stream);
        void refreshDevices();
        return stream;
      } catch (err: unknown) {
        // Retry audio-only if camera hardware is missing/busy
        if (withVideo) {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              audio: {
                deviceId: selectedMicId ? { exact: selectedMicId } : undefined,
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
              video: false,
            });
            localStreamRef.current = audioOnly;
            setLocalStream(audioOnly);
            setMicOn(true);
            setCamOn(false);
            startMicMeter(audioOnly);
            void refreshDevices();
            setMediaError('Microphone active (no camera detected or camera permission declined).');
            return audioOnly;
          } catch {
            // fall through
          }
        }
        const msg = err instanceof Error ? err.message : 'Microphone/Camera permission blocked.';
        setMediaError(msg);
        onError?.(msg);
        return null;
      }
    },
    [selectedMicId, selectedCamId, startMicMeter, refreshDevices, onError],
  );

  const stopAllMediaAndCall = useCallback(() => {
    if (analyserRafRef.current) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    pcMapRef.current.forEach((pc) => pc.close());
    pcMapRef.current.clear();
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (screenStream) {
      screenStream.getTracks().forEach((t) => t.stop());
      setScreenStream(null);
    }
    setLocalStream(null);
    setRemoteStreams({});
    setPeers([]);
    setInCall(false);
    setSelfPeerId(null);
    setMicLevel(0);
  }, [screenStream]);

  useEffect(() => {
    return () => {
      if (analyserRafRef.current) cancelAnimationFrame(analyserRafRef.current);
      pcMapRef.current.forEach((pc) => pc.close());
      if (wsRef.current) wsRef.current.close();
      if (localStreamRef.current) localStreamRef.current.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const createPeerConnection = useCallback((remotePeerId: string, stream: MediaStream | null) => {
    const existing = pcMapRef.current.get(remotePeerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection(RTC_CONFIG);
    if (stream) {
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'signal',
            targetPeerId: remotePeerId,
            candidate: ev.candidate,
          }),
        );
      }
    };

    pc.ontrack = (ev) => {
      const incoming = ev.streams[0] || new MediaStream([ev.track]);
      setRemoteStreams((prev) => ({ ...prev, [remotePeerId]: incoming }));
    };

    pcMapRef.current.set(remotePeerId, pc);
    return pc;
  }, []);

  const handleJoinWebRtcRoom = async () => {
    setConnecting(true);
    setMediaError(null);
    try {
      // Ensure Web Audio unlocks on user gesture
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = audioCtxRef.current || new AudioCtx();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') void ctx.resume();
      }

      if (!localStreamRef.current) {
        await startLocalAudioVideo(true);
      }
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        'Content-Type': 'application/json',
      });

      // Initialize proxy cookie & WS ticket cleanly
      const [wsTicketRes, proxyInitRes] = await Promise.all([
        ownerFetch('/api/classroom/ws-ticket', {
          method: 'POST',
          headers,
        }),
        ownerFetch('/api/browser/proxy-session/init', {
          method: 'POST',
          headers,
        }).catch(() => null),
      ]);
      if (proxyInitRes?.ok) {
        const proxyData = (await proxyInitRes.json().catch(() => ({}))) as { ticket?: string };
        if (proxyData.ticket) setProxyTicket(proxyData.ticket);
      }
      const ticketData = (await wsTicketRes.json().catch(() => ({}))) as { ticket?: string; error?: string };
      if (!wsTicketRes.ok || !ticketData.ticket) {
        throw new Error(ticketData.error || 'Could not obtain secure classroom ticket.');
      }

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const cleanRoom = roomId.trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'openjarvis-main';
      const wsUrl = `${proto}//${window.location.host}/ws/classroom?room=${encodeURIComponent(cleanRoom)}&name=${encodeURIComponent(displayName.trim() || 'Instructor')}&ticket=${encodeURIComponent(ticketData.ticket)}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(String(event.data || '{}')) as {
            type?: string;
            peerId?: string;
            peers?: PeerInfo[];
            peer?: PeerInfo;
            fromPeerId?: string;
            fromDisplayName?: string;
            sdp?: RTCSessionDescriptionInit;
            candidate?: RTCIceCandidateInit;
            micOn?: boolean;
            camOn?: boolean;
            handRaised?: boolean;
            note?: string;
            id?: string;
            text?: string;
            createdAt?: string;
          };

          if (msg.type === 'welcome' && msg.peerId) {
            setSelfPeerId(msg.peerId);
            setInCall(true);
            setConnecting(false);
            const initialPeers = msg.peers || [];
            setPeers(initialPeers);
            // Send offers to existing participants cleanly
            for (const p of initialPeers) {
              const pc = createPeerConnection(p.peerId, localStreamRef.current);
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              ws.send(JSON.stringify({ type: 'signal', targetPeerId: p.peerId, sdp: pc.localDescription }));
            }
          } else if (msg.type === 'peer_joined' && msg.peer) {
            setPeers((prev) => [...prev.filter((p) => p.peerId !== msg.peer!.peerId), msg.peer!]);
          } else if (msg.type === 'peer_left' && msg.peerId) {
            setPeers((prev) => prev.filter((p) => p.peerId !== msg.peerId));
            pcMapRef.current.get(msg.peerId)?.close();
            pcMapRef.current.delete(msg.peerId);
            setRemoteStreams((prev) => {
              const copy = { ...prev };
              delete copy[msg.peerId!];
              return copy;
            });
          } else if (msg.type === 'media_state' && msg.peerId) {
            setPeers((prev) =>
              prev.map((p) =>
                p.peerId === msg.peerId
                  ? {
                      ...p,
                      micOn: msg.micOn ?? p.micOn,
                      camOn: msg.camOn ?? p.camOn,
                      handRaised: msg.handRaised ?? p.handRaised,
                    }
                  : p,
              ),
            );
          } else if (msg.type === 'signal' && msg.fromPeerId) {
            const pc = createPeerConnection(msg.fromPeerId, localStreamRef.current);
            if (msg.sdp) {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
              if (msg.sdp.type === 'offer') {
                const ans = await pc.createAnswer();
                await pc.setLocalDescription(ans);
                ws.send(JSON.stringify({ type: 'signal', targetPeerId: msg.fromPeerId, sdp: pc.localDescription }));
              }
            } else if (msg.candidate) {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
            }
          } else if (msg.type === 'chat' && msg.text) {
            setChatMessages((prev) => [
              ...prev.slice(-60),
              {
                id: msg.id || `${Date.now()}`,
                fromPeerId: msg.fromPeerId || '',
                fromDisplayName: msg.fromDisplayName || 'Participant',
                text: msg.text || '',
                createdAt: msg.createdAt || new Date().toISOString(),
              },
            ]);
          } else if (msg.type === 'blackboard_note' && typeof msg.note === 'string') {
            setBlackboardNote(msg.note);
          }
        } catch {
          // ignore malformed signal message
        }
      };

      ws.onerror = () => {
        setConnecting(false);
        setMediaError('Classroom WebSocket signaling connection closed.');
      };
      ws.onclose = () => {
        setInCall(false);
        setConnecting(false);
      };

      onNotice?.(`Connected to live classroom "${cleanRoom}". Sound & video channels ready.`);
    } catch (err: unknown) {
      setConnecting(false);
      const msg = err instanceof Error ? err.message : 'Unable to start live classroom.';
      setMediaError(msg);
      onError?.(msg);
    }
  };

  const toggleMic = () => {
    const next = !micOn;
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = next;
      });
    }
    setMicOn(next);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'media_state', micOn: next, camOn, handRaised }));
    }
  };

  const toggleCam = () => {
    const next = !camOn;
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = next;
      });
    }
    setCamOn(next);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'media_state', micOn, camOn: next, handRaised }));
    }
  };

  const toggleHandRaise = () => {
    const next = !handRaised;
    setHandRaised(next);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'media_state', micOn, camOn, handRaised: next }));
    }
  };

  const toggleScreenShare = async () => {
    if (screenStream) {
      screenStream.getTracks().forEach((t) => t.stop());
      setScreenStream(null);
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setMediaError('Screen sharing is not supported in this browser.');
      return;
    }
    try {
      const ds = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      setScreenStream(ds);
      const videoTrack = ds.getVideoTracks()[0];
      if (videoTrack) {
        pcMapRef.current.forEach((pc) => {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (sender) void sender.replaceTrack(videoTrack);
        });
        videoTrack.onended = () => {
          setScreenStream(null);
          const camTrack = localStreamRef.current?.getVideoTracks()[0];
          if (camTrack) {
            pcMapRef.current.forEach((pc) => {
              const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
              if (sender) void sender.replaceTrack(camTrack);
            });
          }
        };
      }
    } catch {
      // user cancelled share prompt
    }
  };

  const sendRoomChat = () => {
    const text = chatInput.trim();
    if (!text) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'chat', text }));
    } else {
      setChatMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}`,
          fromPeerId: 'local',
          fromDisplayName: displayName || 'Instructor',
          text,
          createdAt: new Date().toISOString(),
        },
      ]);
    }
    setChatInput('');
  };

  const initProxyAndSwitch = useCallback(
    async (targetUrl: string) => {
      let nextTicket = proxyTicket;
      try {
        const headers = await buildOptionalAuthHeaders(getIdToken);
        const initRes = await ownerFetch('/api/browser/proxy-session/init', {
          method: 'POST',
          headers,
        }).catch(() => null);
        if (initRes?.ok) {
          const data = (await initRes.json().catch(() => ({}))) as { ticket?: string };
          if (data.ticket) {
            nextTicket = data.ticket;
            setProxyTicket(data.ticket);
          }
        }
      } finally {
        setProxyReady(true);
      }
      return toBrowserProxySrc(targetUrl, nextTicket);
    },
    [getIdToken, proxyTicket],
  );

  useEffect(() => {
    if (providerMode === 'classin') void initProxyAndSwitch(ciUrl);
    if (providerMode === 'voov') void initProxyAndSwitch(voovJoinUrl);
  }, [providerMode, ciUrl, voovJoinUrl, initProxyAndSwitch]);

  const handleGenerateClassInLaunch = async () => {
    if (!ciUidInput.trim() || !ciCourseInput.trim() || !ciClassInput.trim()) {
      onError?.('Enter User UID, Course ID, and Class/Lesson ID to generate the ClassIn classroom link.');
      return;
    }
    setCiBusy(true);
    try {
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        'Content-Type': 'application/json',
      });
      const res = await ownerFetch('/api/classin/tools/get_classroom_launch_link', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          uid: ciUidInput.trim(),
          courseId: ciCourseInput.trim(),
          classId: ciClassInput.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `ClassIn request failed (${res.status})`);
      const link = String(data?.result?.data || data?.result?.url || data?.result?.login_url || '');
      if (link.startsWith('http')) {
        setCiLaunchUrl(link);
        setCiUrl(link);
        onNotice?.('ClassIn live classroom launch URL ready in stage.');
      } else {
        onNotice?.(`ClassIn response: ${JSON.stringify(data.result)}`);
      }
    } catch (err: unknown) {
      onError?.(err instanceof Error ? err.message : 'ClassIn launch link failed.');
    } finally {
      setCiBusy(false);
    }
  };

  const handleCreateGoogleMeet = async () => {
    if (!workspaceToken) {
      await signInWithGoogle(true);
      return;
    }
    setMeetBusy(true);
    try {
      const space = await createMeetSpace(workspaceToken);
      setMeetSpace({ meetingUri: space.meetingUri, meetingCode: space.meetingCode });
      onNotice?.(`Google Meet room created: ${space.meetingCode}`);
    } catch (err: unknown) {
      onError?.(err instanceof Error ? err.message : 'Failed to create Google Meet space.');
    } finally {
      setMeetBusy(false);
    }
  };

  const handleCreateVoovRoom = async () => {
    setVoovBusy(true);
    try {
      const headers = await buildOptionalAuthHeaders(getIdToken, {
        'Content-Type': 'application/json',
      });
      const now = Math.floor(Date.now() / 1000);
      const res = await ownerFetch('/api/voov/meetings', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          subject: voovSubject.trim() || 'OpenJarvis Live Class',
          startTimeSec: now + 60,
          endTimeSec: now + 3660,
          muteOnJoin: false,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'VooV meeting creation failed.');
      const info = data?.meeting_info_list?.[0];
      if (info?.join_url) {
        setVoovJoinUrl(info.join_url);
        setVoovCreatedInfo({ meetingCode: info.meeting_code, joinUrl: info.join_url });
        onNotice?.(`VooV meeting ready (Code: ${info.meeting_code || 'Active'}).`);
      } else {
        onNotice?.('VooV request completed.');
      }
    } catch (err: unknown) {
      onError?.(err instanceof Error ? err.message : 'Unable to start VooV Meeting.');
    } finally {
      setVoovBusy(false);
    }
  };

  const copyText = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const activeCiSrc = ciUseProxy ? toBrowserProxySrc(ciUrl, proxyTicket) : ciUrl;
  const activeVoovSrc = voovUseProxy ? toBrowserProxySrc(voovJoinUrl, proxyTicket) : voovJoinUrl;

  return (
    <div className="space-y-4">
      {/* Audio & Video Hardware Bar (Guarantees Sound & Mic Work Across All Call Modes) */}
      <section
        className="p-4 rounded-lg space-y-3"
        style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
              In-App Live Video &amp; Sound Studio
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
              Full-duplex WebRTC audio/video, ClassIn classroom bridge, Google Meet, and VooV Meeting with live microphone &amp; speaker verification.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'webrtc', label: 'In-App Video Room' },
                { id: 'classin', label: 'ClassIn Live' },
                { id: 'meet', label: 'Google Meet' },
                { id: 'voov', label: 'VooV Meeting' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setProviderMode(m.id);
                  if (m.id === 'classin') void initProxyAndSwitch(ciUrl);
                  if (m.id === 'voov') void initProxyAndSwitch(voovJoinUrl);
                }}
                className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                style={{
                  background: providerMode === m.id ? 'var(--color-accent)' : 'var(--color-bg)',
                  color: providerMode === m.id ? '#ffffff' : 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                }}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Device & Audio Verification Strip */}
        <div
          className="grid grid-cols-1 md:grid-cols-4 gap-2.5 p-3 rounded-md"
          style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
        >
          <div className="space-y-1">
            <label className="text-[11px] font-medium block" style={{ color: 'var(--color-text-secondary)' }}>
              Microphone Input
            </label>
            <select
              value={selectedMicId}
              onChange={(e) => setSelectedMicId(e.target.value)}
              className="w-full px-2 py-1.5 rounded text-xs outline-none"
              style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
            >
              <option value="">Default Microphone</option>
              {audioInputs.map((d, idx) => (
                <option key={d.deviceId || idx} value={d.deviceId}>
                  {d.label || `Microphone ${idx + 1}`}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-2 pt-0.5">
              <div className="flex-1 h-1.5 rounded overflow-hidden" style={{ background: 'var(--color-bg-tertiary)' }}>
                <div
                  className="h-full transition-all duration-75"
                  style={{
                    width: `${micLevel}%`,
                    background: micLevel > 5 ? '#16a34a' : 'var(--color-text-tertiary)',
                  }}
                />
              </div>
              <span className="text-[10px] font-mono tabular-nums" style={{ color: 'var(--color-text-tertiary)' }}>
                {micLevel}%
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium block" style={{ color: 'var(--color-text-secondary)' }}>
              Camera Source
            </label>
            <select
              value={selectedCamId}
              onChange={(e) => setSelectedCamId(e.target.value)}
              className="w-full px-2 py-1.5 rounded text-xs outline-none"
              style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
            >
              <option value="">Default Camera</option>
              {videoInputs.map((d, idx) => (
                <option key={d.deviceId || idx} value={d.deviceId}>
                  {d.label || `Camera ${idx + 1}`}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium block" style={{ color: 'var(--color-text-secondary)' }}>
              Speaker / Headset Output (Vol {Math.round(speakerVolume * 100)}%)
            </label>
            <select
              value={selectedSpeakerId}
              onChange={(e) => setSelectedSpeakerId(e.target.value)}
              className="w-full px-2 py-1.5 rounded text-xs outline-none"
              style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
            >
              <option value="">Default Speaker Output</option>
              {audioOutputs.map((d, idx) => (
                <option key={d.deviceId || idx} value={d.deviceId}>
                  {d.label || `Speaker ${idx + 1}`}
                </option>
              ))}
            </select>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={speakerVolume}
              onChange={(e) => setSpeakerVolume(Number(e.target.value))}
              className="w-full accent-blue-500"
            />
          </div>

          <div className="flex flex-wrap items-end gap-1.5">
            <button
              type="button"
              onClick={() => void startLocalAudioVideo(true)}
              className="flex-1 px-2.5 py-2 rounded text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
            >
              <Mic size={13} />
              {localStream ? 'Restart Mic/Cam' : 'Enable Mic & Cam'}
            </button>
            <button
              type="button"
              onClick={() => void handleTestSpeakerSound()}
              className="flex-1 px-2.5 py-2 rounded text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              style={{
                background: speakerTestPlaying ? '#16a34a' : 'var(--color-accent)',
                color: '#ffffff',
              }}
            >
              <Volume2 size={13} />
              {speakerTestPlaying ? 'Playing Sound...' : 'Test Sound'}
            </button>
          </div>
        </div>

        {mediaError && (
          <div
            className="px-3 py-2 rounded text-xs flex items-center gap-2"
            style={{ background: 'rgba(217,119,6,0.12)', border: '1px solid rgba(217,119,6,0.3)', color: '#d97706' }}
          >
            <AlertCircle size={14} className="shrink-0" />
            <span>{mediaError}</span>
          </div>
        )}
      </section>

      {/* MODE 1: IN-APP LIVE WEBRTC CLASSROOM */}
      {providerMode === 'webrtc' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div
            className="lg:col-span-2 p-4 rounded-lg space-y-3"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
          >
            <div className="flex flex-wrap items-center gap-2 justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value)}
                  disabled={inCall}
                  placeholder="Classroom ID"
                  className="px-2.5 py-1.5 rounded text-xs font-mono outline-none"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                />
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  disabled={inCall}
                  placeholder="Your display name"
                  className="px-2.5 py-1.5 rounded text-xs outline-none"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                />
              </div>

              <div className="flex items-center gap-2">
                {!inCall ? (
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={() => void handleJoinWebRtcRoom()}
                    className="px-3.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    style={{ background: '#16a34a', color: '#ffffff' }}
                  >
                    {connecting ? <Loader2 size={13} className="animate-spin" /> : <PhoneCall size={13} />}
                    {connecting ? 'Connecting Room...' : 'Start / Join Video Call'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopAllMediaAndCall}
                    className="px-3.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    style={{ background: '#dc2626', color: '#ffffff' }}
                  >
                    <PhoneOff size={13} />
                    Leave Call
                  </button>
                )}
              </div>
            </div>

            {/* Video Stage Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div
                className="relative rounded-lg overflow-hidden aspect-video flex items-center justify-center"
                style={{ background: '#090d16', border: '1px solid var(--color-border)' }}
              >
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                {!localStream && !screenStream && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-slate-300">
                    <Video size={26} />
                    <span>Click &ldquo;Start / Join Video Call&rdquo; or &ldquo;Enable Mic &amp; Cam&rdquo;</span>
                  </div>
                )}
                <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] px-2 py-1 rounded bg-black/70 text-white">
                  <span className="truncate">
                    {displayName || 'Instructor'} (You) {handRaised ? '· Hand Raised' : ''}
                  </span>
                  <span className="font-mono shrink-0">{micOn ? 'MIC ON' : 'MUTED'}</span>
                </div>
              </div>

              {peers.map((peer) => {
                const stream = remoteStreams[peer.peerId];
                return (
                  <RemoteParticipantTile
                    key={peer.peerId}
                    peer={peer}
                    stream={stream}
                    speakerVolume={speakerVolume}
                    selectedSpeakerId={selectedSpeakerId}
                  />
                );
              })}

              {peers.length === 0 && (
                <div
                  className="rounded-lg aspect-video flex flex-col items-center justify-center p-4 text-center gap-2"
                  style={{ background: 'var(--color-bg)', border: '1px dashed var(--color-border)' }}
                >
                  <Users size={22} style={{ color: 'var(--color-text-tertiary)' }} />
                  <p className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>
                    {inCall ? `Room "${roomId}" live (${selfPeerId})` : 'Waiting for participants'}
                  </p>
                  <p className="text-[11px]" style={{ color: 'var(--color-text-secondary)' }}>
                    Share Room ID <code className="font-mono">{roomId}</code> with students or co-teachers signed into this workspace to stream live audio &amp; video.
                  </p>
                </div>
              )}
            </div>

            {/* In-Call Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={toggleMic}
                  className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  style={{
                    background: micOn ? 'var(--color-bg)' : 'rgba(220,38,38,0.15)',
                    color: micOn ? 'var(--color-text)' : '#dc2626',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  {micOn ? <Mic size={13} /> : <MicOff size={13} />}
                  {micOn ? 'Mute Mic' : 'Unmute Mic'}
                </button>
                <button
                  type="button"
                  onClick={toggleCam}
                  className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  style={{
                    background: camOn ? 'var(--color-bg)' : 'rgba(220,38,38,0.15)',
                    color: camOn ? 'var(--color-text)' : '#dc2626',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  {camOn ? <Video size={13} /> : <VideoOff size={13} />}
                  {camOn ? 'Camera On' : 'Camera Off'}
                </button>
                <button
                  type="button"
                  onClick={() => void toggleScreenShare()}
                  className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  style={{
                    background: screenStream ? 'var(--color-accent)' : 'var(--color-bg)',
                    color: screenStream ? '#ffffff' : 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <MonitorUp size={13} />
                  {screenStream ? 'Stop Sharing' : 'Share Screen'}
                </button>
                <button
                  type="button"
                  onClick={toggleHandRaise}
                  className="px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  style={{
                    background: handRaised ? 'rgba(245,158,11,0.16)' : 'var(--color-bg)',
                    color: handRaised ? '#d97706' : 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <Hand size={13} />
                  {handRaised ? 'Lower Hand' : 'Raise Hand'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => copyText('room-id', roomId)}
                className="px-2.5 py-1.5 rounded-md text-xs inline-flex items-center gap-1 cursor-pointer"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}
              >
                {copiedKey === 'room-id' ? <Check size={12} /> : <Copy size={12} />}
                Copy Room Code
              </button>
            </div>
          </div>

          {/* Live Class Chat & Shared Blackboard Notes */}
          <div
            className="p-4 rounded-lg flex flex-col gap-3 h-full min-h-[380px]"
            style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
          >
            <div className="space-y-1.5">
              <div className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                Shared Live Blackboard Notes
              </div>
              <textarea
                rows={4}
                value={blackboardNote}
                onChange={(e) => {
                  const val = e.target.value;
                  setBlackboardNote(val);
                  if (wsRef.current?.readyState === WebSocket.OPEN) {
                    wsRef.current.send(JSON.stringify({ type: 'blackboard_note', note: val }));
                  }
                }}
                placeholder="Type lesson notes or equations here — synced live with students in this room..."
                className="w-full p-2.5 rounded text-xs outline-none resize-y"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              />
            </div>

            <div className="flex-1 flex flex-col min-h-[160px]">
              <div className="text-xs font-semibold mb-1.5" style={{ color: 'var(--color-text)' }}>
                Classroom Live Chat ({chatMessages.length})
              </div>
              <div
                className="flex-1 overflow-y-auto p-2.5 rounded space-y-2 max-h-56"
                style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
              >
                {chatMessages.length === 0 ? (
                  <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                    No messages yet.
                  </p>
                ) : (
                  chatMessages.map((m) => (
                    <div key={m.id} className="text-xs">
                      <span className="font-semibold" style={{ color: 'var(--color-accent)' }}>
                        {m.fromDisplayName}:{' '}
                      </span>
                      <span style={{ color: 'var(--color-text)' }}>{m.text}</span>
                    </div>
                  ))
                )}
              </div>
              <div className="flex gap-1.5 mt-2">
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      sendRoomChat();
                    }
                  }}
                  placeholder="Send message to class..."
                  className="flex-1 px-2.5 py-1.5 rounded text-xs outline-none"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                />
                <button
                  type="button"
                  onClick={sendRoomChat}
                  className="px-3 py-1.5 rounded text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                >
                  <Send size={12} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODE 2: CLASSIN LIVE VIDEO BRIDGE */}
      {providerMode === 'classin' && (
        <section
          className="rounded-lg overflow-hidden"
          style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
        >
          <div className="p-4 space-y-3" style={{ borderBottom: '1px solid var(--color-border)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                  ClassIn Live Classroom Audio &amp; Video Bridge
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                  Camera, microphone, speaker-selection, autoplay, and screen-capture permissions are enabled for in-app ClassIn sessions.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const next = !ciUseProxy;
                    if (next) await initProxyAndSwitch(ciUrl);
                    setCiUseProxy(next);
                  }}
                  className="px-2.5 py-1.5 rounded text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                  style={{
                    background: ciUseProxy ? 'var(--color-accent)' : 'var(--color-bg)',
                    color: ciUseProxy ? '#ffffff' : 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <ShieldCheck size={12} />
                  {ciUseProxy ? 'In-App Login Proxy ON' : 'Direct Embed'}
                </button>
                <a
                  href={ciLaunchUrl || ciUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 rounded text-xs font-medium inline-flex items-center gap-1"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  <ExternalLink size={12} /> Open ClassIn Client
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                value={ciUidInput}
                onChange={(e) => setCiUidInput(e.target.value)}
                placeholder="Teacher / Student UID"
                className="px-2.5 py-1.5 rounded text-xs outline-none"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              />
              <input
                value={ciCourseInput}
                onChange={(e) => setCiCourseInput(e.target.value)}
                placeholder="ClassIn Course ID"
                className="px-2.5 py-1.5 rounded text-xs outline-none"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              />
              <input
                value={ciClassInput}
                onChange={(e) => setCiClassInput(e.target.value)}
                placeholder="Lesson / Class ID"
                className="px-2.5 py-1.5 rounded text-xs outline-none"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              />
              <button
                type="button"
                disabled={ciBusy}
                onClick={() => void handleGenerateClassInLaunch()}
                className="px-3 py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                style={{ background: 'var(--color-accent)', color: '#ffffff' }}
              >
                {ciBusy ? 'Generating Link...' : 'Launch EEO Classroom'}
              </button>
            </div>
          </div>

          {ciUseProxy && !proxyReady ? (
            <div className="h-[540px] flex items-center justify-center text-xs p-6" style={{ color: 'var(--color-text-secondary)' }}>
              Initializing authenticated ClassIn Login Proxy session...
            </div>
          ) : (
            <iframe
              src={activeCiSrc}
              title="ClassIn Live Video Classroom"
              allow="camera; microphone; display-capture; autoplay; clipboard-read; clipboard-write; speaker-selection; fullscreen"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
              className="w-full h-[540px] border-0 bg-white"
            />
          )}
        </section>
      )}

      {/* MODE 3: GOOGLE MEET LIVE BRIDGE */}
      {providerMode === 'meet' && (
        <section
          className="p-5 rounded-lg space-y-4"
          style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                Google Meet Live Call &amp; Audio Stage
              </h3>
              <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                Create a live Google Meet room under your Workspace account, verify mic &amp; speaker sound above, and keep a companion OpenJarvis WebRTC backup &amp; blackboard ready.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={meetBusy}
                onClick={() => void handleCreateGoogleMeet()}
                className="px-3.5 py-2 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--color-accent)', color: '#ffffff' }}
              >
                {meetBusy ? <Loader2 size={13} className="animate-spin" /> : <Video size={13} />}
                {workspaceToken ? 'Create Instant Google Meet Room' : 'Connect Google Workspace for Meet'}
              </button>
            </div>
          </div>

          {meetSpace && (
            <div
              className="p-4 rounded-md flex flex-wrap items-center justify-between gap-3"
              style={{ background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
            >
              <div>
                <div className="text-xs font-semibold" style={{ color: 'var(--color-text)' }}>
                  Google Meet Code: <span className="font-mono">{meetSpace.meetingCode}</span>
                </div>
                <div className="text-xs font-mono mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
                  {meetSpace.meetingUri}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyText('meet-uri', meetSpace.meetingUri)}
                  className="px-2.5 py-1.5 rounded text-xs inline-flex items-center gap-1 cursor-pointer"
                  style={{ background: 'var(--color-bg-secondary)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  {copiedKey === 'meet-uri' ? <Check size={12} /> : <Copy size={12} />}
                  Copy Meet Link
                </button>
                <a
                  href={meetSpace.meetingUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded text-xs font-semibold inline-flex items-center gap-1"
                  style={{ background: '#16a34a', color: '#ffffff' }}
                >
                  <ExternalLink size={12} /> Join Google Meet
                </a>
              </div>
            </div>
          )}

          {/* Local Camera/Audio Preflight Preview so user confirms sound & video before joining Meet */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
            <div
              className="relative rounded-lg overflow-hidden aspect-video flex items-center justify-center"
              style={{ background: '#090d16', border: '1px solid var(--color-border)' }}
            >
              <video ref={localVideoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
              {!localStream && (
                <button
                  type="button"
                  onClick={() => void startLocalAudioVideo(true)}
                  className="px-3.5 py-2 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  style={{ background: 'var(--color-accent)', color: '#ffffff' }}
                >
                  <Video size={13} /> Preview Camera &amp; Mic for Meet
                </button>
              )}
            </div>
            <div className="space-y-2 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              <p className="font-semibold" style={{ color: 'var(--color-text)' }}>
                Note on Google Meet Framing &amp; Sound
              </p>
              <p>
                Google Meet enforces strict <code className="font-mono">X-Frame-Options: DENY</code> on <code className="font-mono">meet.google.com</code> for security, so clicking <strong>Join Google Meet</strong> launches your live Workspace Meet room cleanly while your verified mic/speaker settings stay active.
              </p>
              <p>
                Need video calls directly inside an iframe on this exact screen? Switch to <strong>In-App Video Room</strong> above for zero-popout WebRTC classes with live audio, video, screen sharing, chat, and blackboard notes!
              </p>
            </div>
          </div>
        </section>
      )}

      {/* MODE 4: VOOV MEETING LIVE BRIDGE */}
      {providerMode === 'voov' && (
        <section
          className="rounded-lg overflow-hidden"
          style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)' }}
        >
          <div className="p-4 space-y-3" style={{ borderBottom: '1px solid var(--color-border)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                VooV Meeting Live Classroom &amp; Sound Bridge
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const next = !voovUseProxy;
                    if (next) await initProxyAndSwitch(voovJoinUrl);
                    setVoovUseProxy(next);
                  }}
                  className="px-2.5 py-1.5 rounded text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                  style={{
                    background: voovUseProxy ? 'var(--color-accent)' : 'var(--color-bg)',
                    color: voovUseProxy ? '#ffffff' : 'var(--color-text)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <Globe size={12} />
                  {voovUseProxy ? 'In-App Proxy ON' : 'Direct Embed'}
                </button>
                <a
                  href={voovJoinUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 rounded text-xs font-medium inline-flex items-center gap-1"
                  style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
                >
                  <ExternalLink size={12} /> Open VooV
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                value={voovSubject}
                onChange={(e) => setVoovSubject(e.target.value)}
                placeholder="VooV meeting title"
                className="px-2.5 py-1.5 rounded text-xs outline-none"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              />
              <input
                value={voovJoinUrl}
                onChange={(e) => setVoovJoinUrl(e.target.value)}
                placeholder="https://voovmeeting.com/..."
                className="px-2.5 py-1.5 rounded text-xs font-mono outline-none"
                style={{ background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}
              />
              <button
                type="button"
                disabled={voovBusy}
                onClick={() => void handleCreateVoovRoom()}
                className="px-3 py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                style={{ background: 'var(--color-accent)', color: '#ffffff' }}
              >
                {voovBusy ? 'Creating VooV...' : 'Create & Join VooV Room'}
              </button>
            </div>

            {voovCreatedInfo && (
              <div className="text-xs font-mono" style={{ color: '#16a34a' }}>
                VooV Meeting Code: {voovCreatedInfo.meetingCode} · {voovCreatedInfo.joinUrl}
              </div>
            )}
          </div>

          {voovUseProxy && !proxyReady ? (
            <div className="h-[500px] flex items-center justify-center text-xs p-6" style={{ color: 'var(--color-text-secondary)' }}>
              Initializing authenticated VooV Meeting Proxy session...
            </div>
          ) : (
            <iframe
              src={activeVoovSrc}
              title="VooV Meeting Portal"
              allow="camera; microphone; display-capture; autoplay; clipboard-read; clipboard-write; speaker-selection; fullscreen"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
              className="w-full h-[500px] border-0 bg-white"
            />
          )}
        </section>
      )}
    </div>
  );
}

function RemoteParticipantTile({
  peer,
  stream,
  speakerVolume,
  selectedSpeakerId,
}: {
  peer: PeerInfo;
  stream?: MediaStream;
  speakerVolume: number;
  selectedSpeakerId: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const v = videoRef.current;
    if (v) {
      v.srcObject = stream || null;
      v.play().catch(() => {});
    }
    const a = audioRef.current;
    if (a) {
      a.srcObject = stream || null;
      a.volume = Math.min(Math.max(speakerVolume, 0), 1);
      const aWithSink = a as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
      if (selectedSpeakerId && typeof aWithSink.setSinkId === 'function') {
        void aWithSink.setSinkId(selectedSpeakerId).catch(() => {});
      }
      a.play().catch(() => {});
    }
  }, [stream, speakerVolume, selectedSpeakerId]);

  return (
    <div
      className="relative rounded-lg overflow-hidden aspect-video flex items-center justify-center"
      style={{ background: '#090d16', border: '1px solid var(--color-border)' }}
    >
      <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
      <audio ref={audioRef} autoPlay playsInline className="hidden" />
      {!stream && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-xs text-slate-300">
          <RefreshCw size={18} className="animate-spin" />
          <span>Negotiating audio/video with {peer.displayName}...</span>
        </div>
      )}
      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] px-2 py-1 rounded bg-black/70 text-white">
        <span className="truncate">
          {peer.displayName} {peer.handRaised ? '· Hand Raised' : ''}
        </span>
        <span className="font-mono shrink-0">
          {peer.micOn ? 'AUDIO' : 'MUTED'} · {peer.camOn ? 'CAM' : 'NO CAM'}
        </span>
      </div>
    </div>
  );
}
