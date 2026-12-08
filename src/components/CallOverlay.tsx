import React, { useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertCircle,
  Mic,
  MicOff,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CallMode,
  CallSession,
  ChatMessageType,
  PublicProfile,
} from '../types/social';
import {
  playCallConnectedTone,
  playCallEndedTone,
  startIncomingRingLoop,
  startRingbackLoop,
  unlockAudio,
} from '../utils/soundEffects';
import { Avatar } from './Avatar';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun2.l.google.com:19302',
        'stun:stun.cloudflare.com:3478',
      ],
    },
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
  iceCandidatePoolSize: 6,
};

interface CallOverlayProps {
  currentUser: PublicProfile;
  outgoingTarget: { target: PublicProfile; mode: CallMode } | null;
  incomingCall: CallSession | null;
  onClose: () => void;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function CallOverlay({
  currentUser,
  outgoingTarget,
  incomingCall,
  onClose,
}: CallOverlayProps) {
  const [phase, setPhase] = useState<
    'ringing_in' | 'ringing_out' | 'connected' | 'ended'
  >(incomingCall ? 'ringing_in' : 'ringing_out');
  const [callId, setCallId] = useState<string | null>(
    incomingCall?.id || null
  );
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(
    (outgoingTarget?.mode || incomingCall?.mode) === 'video'
  );
  const [mediaConnected, setMediaConnected] = useState(false);
  const [iceFailed, setIceFailed] = useState(false);
  const [iceSlow, setIceSlow] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [mediaError, setMediaError] = useState('');
  const [statusLabel, setStatusLabel] = useState(
    incomingCall ? 'Cuộc gọi đến' : 'Đang thiết lập cuộc gọi...'
  );

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const unsubCallRef = useRef<(() => void) | null>(null);
  const unsubCandRef = useRef<(() => void) | null>(null);
  const addedCandidateIdsRef = useRef<Set<string>>(new Set());
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const queuedOutgoingCandidatesRef = useRef<
    { candidate: string; sdpMid: string; sdpMLineIndex: number }[]
  >([]);
  const callDocCreatedRef = useRef<boolean>(Boolean(incomingCall));
  const remoteDescSetRef = useRef<boolean>(false);
  const acceptingRef = useRef<boolean>(false);
  const playedConnectedToneRef = useRef<boolean>(false);
  const loggedResultRef = useRef<boolean>(false);
  const unmountedRef = useRef<boolean>(false);

  const mode: CallMode =
    outgoingTarget?.mode || incomingCall?.mode || 'audio';
  const peerId = outgoingTarget
    ? outgoingTarget.target.uid
    : incomingCall?.callerId || '';
  const peerName = outgoingTarget
    ? outgoingTarget.target.displayName
    : incomingCall?.callerName || 'Thành viên';
  const peerAvatar = outgoingTarget
    ? outgoingTarget.target.avatarUrl
    : incomingCall?.callerAvatar || '';

  const logCallToConversation = async (
    resultType: Extract<
      ChatMessageType,
      'call_ended' | 'call_missed' | 'call_declined'
    >,
    finalDurationSec: number
  ) => {
    if (loggedResultRef.current || !peerId || peerId === currentUser.uid) {
      return;
    }
    loggedResultRef.current = true;

    const convId = [currentUser.uid, peerId].sort().join('_');
    const convRef = doc(db, 'conversations', convId);
    const msgId = `callmsg_${Date.now()}_${currentUser.uid.slice(0, 5)}`;
    const msgRef = doc(db, 'conversations', convId, 'messages', msgId);
    const callLabel = mode === 'video' ? 'Cuộc gọi video' : 'Cuộc gọi thoại';

    let summaryText = `${callLabel} đã kết thúc`;
    if (resultType === 'call_missed') {
      summaryText = `${callLabel} nhỡ`;
    } else if (resultType === 'call_declined') {
      summaryText = `${callLabel} bị từ chối`;
    } else if (finalDurationSec > 0) {
      summaryText = `${callLabel} · ${formatDuration(finalDurationSec)}`;
    }

    try {
      const convSnap = await getDoc(convRef);
      const batch = writeBatch(db);

      if (!convSnap.exists()) {
        const sortedIds = [currentUser.uid, peerId].sort();
        const isCurrentA = sortedIds[0] === currentUser.uid;
        batch.set(convRef, {
          participants: sortedIds,
          participantAId: sortedIds[0],
          participantBId: sortedIds[1],
          participantAName: (isCurrentA
            ? currentUser.displayName
            : peerName
          ).slice(0, 80),
          participantBName: (isCurrentA
            ? peerName
            : currentUser.displayName
          ).slice(0, 80),
          participantAAvatar: (isCurrentA
            ? currentUser.avatarUrl
            : peerAvatar
          ).slice(0, 500),
          participantBAvatar: (isCurrentA
            ? peerAvatar
            : currentUser.avatarUrl
          ).slice(0, 500),
          lastMessage: summaryText.slice(0, 500),
          lastSenderId: currentUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(convRef, {
          lastMessage: summaryText.slice(0, 500),
          lastSenderId: currentUser.uid,
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(msgRef, {
        senderId: currentUser.uid,
        senderName: currentUser.displayName.slice(0, 80),
        text: summaryText.slice(0, 1000),
        msgType: resultType,
        callDurationSec: Math.max(0, Math.round(finalDurationSec)),
        createdAt: serverTimestamp(),
      });

      if (resultType === 'call_missed') {
        const notifId = `n_${Date.now()}_mc_${currentUser.uid.slice(0, 4)}`;
        batch.set(doc(db, 'users', peerId, 'notifications', notifId), {
          actorId: currentUser.uid,
          actorName: currentUser.displayName.slice(0, 80),
          actorAvatar: currentUser.avatarUrl.slice(0, 500),
          type: 'missed_call',
          postId: '',
          preview: summaryText.slice(0, 140),
          read: false,
          createdAt: serverTimestamp(),
        });
      }

      await batch.commit();
    } catch {
      // Never block call close UI if call log fails concurrently
    }
  };

  const attachAndPlayRemoteMedia = () => {
    const stream = remoteStreamRef.current;
    if (!stream) return;

    if (mode === 'video' && remoteVideoRef.current) {
      if (remoteVideoRef.current.srcObject !== stream) {
        remoteVideoRef.current.srcObject = stream;
      }
      remoteVideoRef.current
        .play()
        .then(() => setAudioBlocked(false))
        .catch(() => setAudioBlocked(true));
    } else if (mode === 'audio' && remoteAudioRef.current) {
      if (remoteAudioRef.current.srcObject !== stream) {
        remoteAudioRef.current.srcObject = stream;
      }
      remoteAudioRef.current
        .play()
        .then(() => setAudioBlocked(false))
        .catch(() => setAudioBlocked(true));
    }
  };

  const cleanupMediaAndRtc = () => {
    unsubCallRef.current?.();
    unsubCallRef.current = null;
    unsubCandRef.current?.();
    unsubCandRef.current = null;

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
  };

  useEffect(() => {
    unmountedRef.current = false;
    unlockAudio();
    return () => {
      unmountedRef.current = true;
      cleanupMediaAndRtc();
    };
  }, []);

  // Ringback / Incoming ringtone loops while waiting for answer
  useEffect(() => {
    if (phase === 'ringing_out') {
      return startRingbackLoop();
    }
    if (phase === 'ringing_in') {
      return startIncomingRingLoop();
    }
    return undefined;
  }, [phase]);

  // Play confirmation tone once callee answers
  useEffect(() => {
    if (phase === 'connected' && !playedConnectedToneRef.current) {
      playedConnectedToneRef.current = true;
      playCallConnectedTone();
    }
  }, [phase]);

  // Warn if ICE negotiation takes unusually long (> 12s)
  useEffect(() => {
    if (phase !== 'connected' || mediaConnected) {
      setIceSlow(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setIceSlow(true);
    }, 12000);
    return () => window.clearTimeout(timer);
  }, [phase, mediaConnected]);

  // Bind local and remote MediaStreams once the active call UI mounts
  useEffect(() => {
    if (phase === 'ringing_in') return;
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
    attachAndPlayRemoteMedia();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, mediaConnected]);

  // Call duration timer (runs once WebRTC media is actually connected)
  useEffect(() => {
    if (phase !== 'connected' || !mediaConnected) return;
    const timer = window.setInterval(() => {
      setDurationSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, mediaConnected]);

  const acquireLocalMedia = async (
    requestedMode: CallMode
  ): Promise<MediaStream | null> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError(
        'Trình duyệt hoặc kết nối không hỗ trợ Micro/Camera (cần HTTPS).'
      );
      return null;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: requestedMode === 'video' ? { facingMode: 'user' } : false,
      });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      return stream;
    } catch (err) {
      if (requestedMode === 'video') {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: false,
          });
          localStreamRef.current = audioOnly;
          setCamEnabled(false);
          setMediaError(
            'Không tìm thấy camera, đã tự chuyển sang gọi thoại.'
          );
          return audioOnly;
        } catch {
          setMediaError(
            'Trình duyệt chưa cấp quyền Micro/Camera hoặc thiết bị không khả dụng.'
          );
          return null;
        }
      }
      const msg = err instanceof Error ? err.message : '';
      setMediaError(
        msg.includes('Permission') || msg.includes('NotAllowed')
          ? 'Vui lòng cấp quyền Micro/Camera cho trình duyệt để thực hiện cuộc gọi.'
          : 'Không tìm thấy Micro/Camera trên thiết bị này.'
      );
      return null;
    }
  };

  const writeIceCandidateRecord = async (
    activeCallId: string,
    subcollection: 'callerCandidates' | 'calleeCandidates',
    payload: { candidate: string; sdpMid: string; sdpMLineIndex: number }
  ) => {
    const candId = `ic_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    try {
      await setDoc(doc(db, 'calls', activeCallId, subcollection, candId), {
        senderId: currentUser.uid,
        candidate: payload.candidate,
        sdpMid: payload.sdpMid,
        sdpMLineIndex: payload.sdpMLineIndex,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Ignore candidate trickle errors after call ends
    }
  };

  const flushQueuedOutgoingCandidates = async (activeCallId: string) => {
    const queued = queuedOutgoingCandidatesRef.current;
    queuedOutgoingCandidatesRef.current = [];
    for (const item of queued) {
      await writeIceCandidateRecord(activeCallId, 'callerCandidates', item);
    }
  };

  const flushPendingCandidates = async (pc: RTCPeerConnection) => {
    const queued = pendingCandidatesRef.current;
    pendingCandidatesRef.current = [];
    for (const candidateInit of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidateInit));
      } catch {
        // Ignore stale candidate
      }
    }
  };

  const subscribePeerCandidates = (
    activeCallId: string,
    role: 'caller' | 'callee',
    pc: RTCPeerConnection
  ) => {
    unsubCandRef.current?.();
    const peerCandSubcollection =
      role === 'caller' ? 'calleeCandidates' : 'callerCandidates';
    const candQuery = query(
      collection(db, 'calls', activeCallId, peerCandSubcollection),
      limit(100)
    );
    unsubCandRef.current = onSnapshot(
      candQuery,
      (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type !== 'added') return;
          if (addedCandidateIdsRef.current.has(change.doc.id)) return;
          addedCandidateIdsRef.current.add(change.doc.id);
          const data = change.doc.data();
          if (data.candidate) {
            const candidateInit: RTCIceCandidateInit = {
              candidate: data.candidate,
              sdpMid: data.sdpMid,
              sdpMLineIndex: data.sdpMLineIndex,
            };
            if (pc.remoteDescription && remoteDescSetRef.current) {
              void pc.addIceCandidate(new RTCIceCandidate(candidateInit)).catch(
                () => {}
              );
            } else {
              pendingCandidatesRef.current.push(candidateInit);
            }
          }
        });
      },
      (error) => {
        console.warn('ICE candidate listener error:', error);
      }
    );
  };

  const setupPeerConnection = (
    activeCallId: string,
    role: 'caller' | 'callee',
    requestedMode: CallMode,
    localStream: MediaStream | null
  ) => {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcRef.current = pc;

    const remoteStream = new MediaStream();
    remoteStreamRef.current = remoteStream;

    if (localStream && localStream.getTracks().length > 0) {
      localStream.getTracks().forEach((track) => {
        pc.addTrack(track, localStream);
      });
      if (
        requestedMode === 'video' &&
        localStream.getVideoTracks().length === 0
      ) {
        pc.addTransceiver('video', { direction: 'recvonly' });
      }
    } else {
      pc.addTransceiver('audio', { direction: 'recvonly' });
      if (requestedMode === 'video') {
        pc.addTransceiver('video', { direction: 'recvonly' });
      }
    }

    pc.ontrack = (event) => {
      if (
        event.track &&
        !remoteStream.getTracks().some((t) => t.id === event.track.id)
      ) {
        remoteStream.addTrack(event.track);
        event.track.onunmute = () => {
          attachAndPlayRemoteMedia();
        };
      }
      event.streams[0]?.getTracks().forEach((track) => {
        if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
          remoteStream.addTrack(track);
        }
      });
      attachAndPlayRemoteMedia();
    };

    const syncConnectionState = () => {
      const ice = pc.iceConnectionState;
      const conn = pc.connectionState;
      if (
        ice === 'connected' ||
        ice === 'completed' ||
        conn === 'connected'
      ) {
        setMediaConnected(true);
        setIceFailed(false);
        setIceSlow(false);
        setStatusLabel('Đã kết nối');
        attachAndPlayRemoteMedia();
      } else if (ice === 'failed' || conn === 'failed') {
        setIceFailed(true);
        setStatusLabel('Không thể thiết lập kết nối âm thanh');
      } else if (ice === 'disconnected') {
        setStatusLabel('Đang khôi phục kết nối...');
      }
    };

    pc.oniceconnectionstatechange = syncConnectionState;
    pc.onconnectionstatechange = syncConnectionState;

    const candSubcollection =
      role === 'caller' ? 'callerCandidates' : 'calleeCandidates';

    pc.onicecandidate = (event) => {
      if (!event.candidate || !event.candidate.candidate) return;
      const payload = {
        candidate: event.candidate.candidate.slice(0, 1000),
        sdpMid: (event.candidate.sdpMid || '0').slice(0, 64),
        sdpMLineIndex: event.candidate.sdpMLineIndex ?? 0,
      };
      if (role === 'caller' && !callDocCreatedRef.current) {
        queuedOutgoingCandidatesRef.current.push(payload);
        return;
      }
      void writeIceCandidateRecord(activeCallId, candSubcollection, payload);
    };

    return pc;
  };

  // Start outgoing call automatically when outgoingTarget is provided
  useEffect(() => {
    if (!outgoingTarget) return;
    let cancelled = false;
    callDocCreatedRef.current = false;
    remoteDescSetRef.current = false;
    loggedResultRef.current = false;
    addedCandidateIdsRef.current.clear();
    pendingCandidatesRef.current = [];
    queuedOutgoingCandidatesRef.current = [];
    setMediaConnected(false);
    setIceFailed(false);
    setIceSlow(false);
    setDurationSec(0);

    const startCall = async () => {
      const stream = await acquireLocalMedia(outgoingTarget.mode);
      if (cancelled || unmountedRef.current) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }

      const newCallId = `call_${Date.now()}_${currentUser.uid.slice(0, 6)}`;
      setCallId(newCallId);

      const pc = setupPeerConnection(
        newCallId,
        'caller',
        outgoingTarget.mode,
        stream
      );
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: outgoingTarget.mode === 'video',
      });
      await pc.setLocalDescription(offer);

      const callRef = doc(db, 'calls', newCallId);
      try {
        await setDoc(callRef, {
          callerId: currentUser.uid,
          callerName: currentUser.displayName.slice(0, 80),
          callerAvatar: currentUser.avatarUrl.slice(0, 500),
          calleeId: outgoingTarget.target.uid,
          calleeName: outgoingTarget.target.displayName.slice(0, 80),
          calleeAvatar: outgoingTarget.target.avatarUrl.slice(0, 500),
          participants: [currentUser.uid, outgoingTarget.target.uid],
          mode: outgoingTarget.mode,
          status: 'ringing',
          offerSdp: (offer.sdp || '').slice(0, 15000),
          answerSdp: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        callDocCreatedRef.current = true;
        subscribePeerCandidates(newCallId, 'caller', pc);
        await flushQueuedOutgoingCandidates(newCallId);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `calls/${newCallId}`);
        return;
      }

      if (cancelled || unmountedRef.current) return;
      setStatusLabel('Đang đổ chuông · Chờ người nhận bắt máy...');

      unsubCallRef.current = onSnapshot(callRef, (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Omit<CallSession, 'id'>;
        if (
          data.status === 'connected' &&
          data.answerSdp &&
          !remoteDescSetRef.current
        ) {
          setPhase('connected');
          setStatusLabel('Người nhận đã bắt máy · Đang kết nối âm thanh...');
          void pc
            .setRemoteDescription(
              new RTCSessionDescription({ type: 'answer', sdp: data.answerSdp })
            )
            .then(() => {
              remoteDescSetRef.current = true;
              return flushPendingCandidates(pc);
            })
            .catch(() => {
              remoteDescSetRef.current = false;
            });
        } else if (data.status === 'declined') {
          setStatusLabel('Người nhận đã từ chối cuộc gọi');
          setPhase('ended');
          playCallEndedTone();
          cleanupMediaAndRtc();
          window.setTimeout(onClose, 1400);
        } else if (data.status === 'ended') {
          setStatusLabel('Cuộc gọi đã kết thúc');
          setPhase('ended');
          playCallEndedTone();
          cleanupMediaAndRtc();
          window.setTimeout(onClose, 1000);
        }
      });
    };

    void startCall();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outgoingTarget]);

  // Watch incoming call status while ringing AND while connected
  useEffect(() => {
    if (!incomingCall) return;
    const callRef = doc(db, 'calls', incomingCall.id);
    const unsub = onSnapshot(callRef, (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as Omit<CallSession, 'id'>;
      if (data.status === 'ended' || data.status === 'declined') {
        playCallEndedTone();
        cleanupMediaAndRtc();
        onClose();
      } else if (data.status === 'connected' && !acceptingRef.current) {
        cleanupMediaAndRtc();
        onClose();
      }
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingCall?.id]);

  const handleAcceptIncoming = async () => {
    if (!incomingCall || acceptingRef.current) return;
    acceptingRef.current = true;
    unlockAudio();
    callDocCreatedRef.current = true;
    remoteDescSetRef.current = false;
    loggedResultRef.current = false;
    addedCandidateIdsRef.current.clear();
    pendingCandidatesRef.current = [];
    setMediaConnected(false);
    setIceFailed(false);
    setIceSlow(false);
    setDurationSec(0);

    const callRef = doc(db, 'calls', incomingCall.id);

    try {
      const stream = await acquireLocalMedia(incomingCall.mode);
      if (unmountedRef.current) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }

      const preCheck = await getDoc(callRef);
      if (!preCheck.exists() || preCheck.data().status !== 'ringing') {
        stream?.getTracks().forEach((t) => t.stop());
        cleanupMediaAndRtc();
        onClose();
        return;
      }

      const pc = setupPeerConnection(
        incomingCall.id,
        'callee',
        incomingCall.mode,
        stream
      );
      subscribePeerCandidates(incomingCall.id, 'callee', pc);

      await pc.setRemoteDescription(
        new RTCSessionDescription({ type: 'offer', sdp: incomingCall.offerSdp })
      );
      if (unmountedRef.current) {
        cleanupMediaAndRtc();
        return;
      }
      remoteDescSetRef.current = true;
      await flushPendingCandidates(pc);

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      if (unmountedRef.current) {
        cleanupMediaAndRtc();
        return;
      }

      await updateDoc(callRef, {
        answerSdp: (answer.sdp || '').slice(0, 15000),
        status: 'connected',
        updatedAt: serverTimestamp(),
      });
      setPhase('connected');
      setStatusLabel('Đã bắt máy · Đang kết nối âm thanh...');
    } catch (error) {
      acceptingRef.current = false;
      try {
        const latest = await getDoc(callRef);
        if (!latest.exists() || latest.data().status !== 'ringing') {
          cleanupMediaAndRtc();
          onClose();
          return;
        }
      } catch {
        // Fall through to structured error handler if call is unreachable
      }
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `calls/${incomingCall.id}`
      );
    }
  };

  const handleDeclineIncoming = async () => {
    if (!incomingCall) return;
    unlockAudio();
    playCallEndedTone();
    cleanupMediaAndRtc();
    try {
      await updateDoc(doc(db, 'calls', incomingCall.id), {
        status: 'declined',
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore if already ended
    }
    await logCallToConversation('call_declined', 0);
    onClose();
  };

  const handleHangUp = async () => {
    const activeId = callId || incomingCall?.id;
    const isMissedByCallee = Boolean(outgoingTarget && phase === 'ringing_out');
    const capturedDuration = durationSec;

    playCallEndedTone();
    cleanupMediaAndRtc();

    if (activeId) {
      try {
        await updateDoc(doc(db, 'calls', activeId), {
          status: 'ended',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore if already closed
      }
    }

    await logCallToConversation(
      isMissedByCallee ? 'call_missed' : 'call_ended',
      capturedDuration
    );
    onClose();
  };

  const handleManualPlayAudio = () => {
    unlockAudio();
    attachAndPlayRemoteMedia();
  };

  const toggleMic = () => {
    const next = !micEnabled;
    setMicEnabled(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
  };

  const toggleCam = () => {
    const next = !camEnabled;
    setCamEnabled(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
  };

  // Compact Incoming Call Prompt
  if (phase === 'ringing_in' && incomingCall) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cuộc gọi đến"
        className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      >
        <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-sm w-full p-6 text-center space-y-5 border border-slate-200 dark:border-slate-700 shadow-xl">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-[#0066D6]/10 dark:bg-sky-500/20 text-[#0066D6] dark:text-sky-400 flex items-center justify-center animate-pulse">
            {incomingCall.mode === 'video' ? (
              <Video className="w-7 h-7" aria-hidden="true" />
            ) : (
              <PhoneIncoming className="w-7 h-7" aria-hidden="true" />
            )}
          </div>

          <div className="flex flex-col items-center gap-2">
            <Avatar
              src={incomingCall.callerAvatar}
              name={incomingCall.callerName}
              size="xl"
            />
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">
              {incomingCall.callerName}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {incomingCall.mode === 'video'
                ? 'Đang gọi video cho bạn...'
                : 'Đang gọi thoại cho bạn...'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2">
            <button
              type="button"
              onClick={handleDeclineIncoming}
              className="min-h-[48px] rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" aria-hidden="true" />
              <span>Từ chối</span>
            </button>

            <button
              type="button"
              onClick={handleAcceptIncoming}
              className="min-h-[48px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Phone className="w-4 h-4" aria-hidden="true" />
              <span>Trả lời</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Active / Outgoing Call Modal
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cuộc gọi trực tiếp"
      className="fixed inset-0 z-50 bg-slate-950/95 text-white flex flex-col justify-between p-4 sm:p-8"
    >
      {mode === 'audio' && (
        <audio ref={remoteAudioRef} autoPlay playsInline className="sr-only" />
      )}

      {/* Top Info Bar */}
      <div className="max-w-4xl w-full mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Avatar src={peerAvatar} name={peerName} size="md" />
          <div className="min-w-0">
            <div className="font-display font-bold text-base truncate">
              {peerName}
            </div>
            <div className="text-xs text-slate-300 tabular-nums flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  phase === 'connected' && mediaConnected
                    ? 'bg-emerald-400'
                    : phase === 'connected'
                      ? 'bg-sky-400 animate-pulse'
                      : phase === 'ringing_out'
                        ? 'bg-amber-400 animate-pulse'
                        : 'bg-slate-500'
                }`}
              />
              <span>
                {phase === 'connected' && mediaConnected
                  ? `${mode === 'video' ? 'Video call' : 'Gọi thoại'} · ${formatDuration(durationSec)}`
                  : statusLabel}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Media Stage */}
      <div className="max-w-4xl w-full mx-auto flex-1 my-6 relative rounded-3xl overflow-hidden bg-slate-900 border border-slate-800 flex items-center justify-center">
        {mode === 'video' ? (
          <>
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className="w-full h-full object-cover max-h-[68vh]"
            />
            {(!mediaConnected || phase !== 'connected') && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-900/80 px-4 text-center">
                <Avatar src={peerAvatar} name={peerName} size="xl" />
                <p className="text-sm text-slate-200 font-medium">{statusLabel}</p>
              </div>
            )}
            <div className="absolute bottom-4 right-4 w-28 sm:w-40 aspect-video rounded-2xl overflow-hidden bg-slate-800 border border-slate-700 shadow-lg">
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className={`w-full h-full object-cover ${
                  camEnabled ? 'opacity-100' : 'opacity-0'
                }`}
              />
              {!camEnabled && (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                  Camera tắt
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center gap-4 p-8 text-center">
            <div className="relative">
              <Avatar src={peerAvatar} name={peerName} size="xl" />
              {phase === 'ringing_out' && (
                <span className="absolute -inset-2 rounded-full border-2 border-amber-400/50 animate-ping pointer-events-none" />
              )}
            </div>
            <div className="font-display text-2xl font-bold">{peerName}</div>
            <div className="text-sm text-slate-300 tabular-nums">
              {phase === 'connected' && mediaConnected
                ? formatDuration(durationSec)
                : statusLabel}
            </div>
          </div>
        )}

        {(mediaError || audioBlocked || iceFailed || (iceSlow && !mediaConnected)) && (
          <div className="absolute top-4 left-4 right-4 max-w-md mx-auto space-y-2 z-10">
            {mediaError && (
              <div className="rounded-xl bg-amber-950/90 border border-amber-700/70 px-4 py-2.5 text-xs text-amber-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{mediaError}</span>
              </div>
            )}

            {audioBlocked && (
              <button
                type="button"
                onClick={handleManualPlayAudio}
                className="w-full min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-4 py-2 inline-flex items-center justify-center gap-2 cursor-pointer shadow-lg"
              >
                <Volume2 className="w-4 h-4" aria-hidden="true" />
                <span>Bấm vào đây để bật âm thanh cuộc gọi</span>
              </button>
            )}

            {(iceFailed || (iceSlow && !mediaConnected)) && (
              <div className="rounded-xl bg-rose-950/90 border border-rose-700/70 px-4 py-2.5 text-xs text-rose-100 leading-relaxed">
                {iceFailed
                  ? 'Không thể kết nối trực tiếp giữa hai thiết bị. Hãy kết thúc và thử gọi lại.'
                  : 'Đang kết nối hơi lâu (có thể do 2 mạng khác nhau hoặc tường lửa). Vui lòng đợi thêm vài giây hoặc bấm Kết thúc rồi gọi lại.'}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="max-w-md w-full mx-auto flex items-center justify-center gap-4 pb-2">
        <button
          type="button"
          onClick={toggleMic}
          aria-label={micEnabled ? 'Tắt micro' : 'Bật micro'}
          className={`min-h-[52px] min-w-[52px] px-4 rounded-2xl flex items-center justify-center gap-2 text-sm font-medium transition-colors cursor-pointer ${
            micEnabled
              ? 'bg-slate-800 hover:bg-slate-700 text-white'
              : 'bg-amber-500 text-slate-950'
          }`}
        >
          {micEnabled ? (
            <Mic className="w-5 h-5" aria-hidden="true" />
          ) : (
            <MicOff className="w-5 h-5" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">
            {micEnabled ? 'Micro' : 'Đã tắt mic'}
          </span>
        </button>

        {mode === 'video' && (
          <button
            type="button"
            onClick={toggleCam}
            aria-label={camEnabled ? 'Tắt camera' : 'Bật camera'}
            className={`min-h-[52px] min-w-[52px] px-4 rounded-2xl flex items-center justify-center gap-2 text-sm font-medium transition-colors cursor-pointer ${
              camEnabled
                ? 'bg-slate-800 hover:bg-slate-700 text-white'
                : 'bg-amber-500 text-slate-950'
            }`}
          >
            {camEnabled ? (
              <Video className="w-5 h-5" aria-hidden="true" />
            ) : (
              <VideoOff className="w-5 h-5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {camEnabled ? 'Camera' : 'Đã tắt cam'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={handleHangUp}
          aria-label="Kết thúc cuộc gọi"
          className="min-h-[52px] px-6 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <PhoneOff className="w-5 h-5" aria-hidden="true" />
          <span>Kết thúc</span>
        </button>
      </div>
    </div>
  );
}
