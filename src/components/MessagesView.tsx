import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Ban,
  Check,
  CheckCheck,
  CornerUpLeft,
  FolderOpen,
  Forward,
  Image as ImageIcon,
  LogOut,
  MessageSquare,
  Mic,
  Pencil,
  Phone,
  PhoneMissed,
  PhoneOff,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Search,
  Send,
  SmilePlus,
  Square,
  UserPlus,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CallMode,
  Conversation,
  DirectMessage,
  formatLastSeenLabel,
  formatTimeAgo,
  GroupChat,
  GroupMessage,
  isPresenceOnline,
  PresenceRecord,
  PublicProfile,
  REACTION_OPTIONS,
  ReactionType,
} from '../types/social';
import {
  deleteMediaByRefs,
  uploadAudioToMedia,
  uploadImageToMedia,
} from '../utils/mediaUpload';
import {
  isSoundEnabled,
  setSoundEnabled,
  unlockAudio,
} from '../utils/soundEffects';
import { Avatar } from './Avatar';
import { ResolvedAudio } from './ResolvedAudio';
import { ResolvedImage } from './ResolvedImage';

interface MessagesViewProps {
  currentUser: PublicProfile;
  profiles: PublicProfile[];
  conversations: Conversation[];
  groupChats: GroupChat[];
  presenceMap: Map<string, PresenceRecord>;
  blockedIds?: Set<string>;
  initialTargetUser?: PublicProfile | null;
  initialGroupId?: string | null;
  onActiveConvChange?: (convId: string | null) => void;
  onTypingTargetChange?: (convId: string) => void;
  onStartCall: (target: PublicProfile, mode: CallMode) => void;
}

export function getConversationId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

function isTypingFresh(presence?: PresenceRecord | null): boolean {
  if (!presence || !presence.typingInConvId) return false;
  const lastMs = presence.lastActiveAt?.toMillis?.() ?? 0;
  return Date.now() - lastMs < 15_000;
}

export function MessagesView({
  currentUser,
  profiles,
  conversations,
  groupChats,
  presenceMap,
  blockedIds,
  initialTargetUser,
  initialGroupId,
  onActiveConvChange,
  onTypingTargetChange,
  onStartCall,
}: MessagesViewProps) {
  const [chatFilter, setChatFilter] = useState<'all' | 'direct' | 'group'>('all');
  const [activeConvId, setActiveConvId] = useState<string | null>(
    initialTargetUser
      ? getConversationId(currentUser.uid, initialTargetUser.uid)
      : null
  );
  const [activeTarget, setActiveTarget] = useState<PublicProfile | null>(
    initialTargetUser || null
  );
  const [activeGroupId, setActiveGroupId] = useState<string | null>(
    initialGroupId || null
  );

  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [groupMessages, setGroupMessages] = useState<GroupMessage[]>([]);
  const [text, setText] = useState('');
  const [pendingImageUrl, setPendingImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [sending, setSending] = useState(false);
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());
  const [openReactionMsgId, setOpenReactionMsgId] = useState<string | null>(null);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [sharedMediaOpen, setSharedMediaOpen] = useState(false);
  const [sharedMediaFilter, setSharedMediaFilter] = useState<'all' | 'image' | 'audio'>('all');

  // Reply, Search, & Voice Note states
  const [replyTarget, setReplyTarget] = useState<{
    id: string;
    senderName: string;
    preview: string;
  } | null>(null);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [uploadingAudio, setUploadingAudio] = useState(false);

  // Create Group Modal State
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<Set<string>>(
    new Set()
  );
  const [creatingGroup, setCreatingGroup] = useState(false);

  // Group Info Modal State
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [addMemberUid, setAddMemberUid] = useState('');
  const [groupActionBusy, setGroupActionBusy] = useState(false);
  const [editingGroupName, setEditingGroupName] = useState(false);
  const [groupNameDraft, setGroupNameDraft] = useState('');

  // Pin & Forward states
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [forwardSource, setForwardSource] = useState<{
    text: string;
    imageUrl?: string;
    audioUrl?: string;
  } | null>(null);
  const [forwardingId, setForwardingId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerInputRef = useRef<HTMLInputElement>(null);
  const seenMarkedKeyRef = useRef<string>('');
  const groupSeenMarkedKeyRef = useRef<string>('');
  const typingTimeoutRef = useRef<number | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const cancelRecordingRef = useRef(false);

  const cleanupRecording = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recordStreamRef.current) {
      recordStreamRef.current.getTracks().forEach((t) => t.stop());
      recordStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    setRecording(false);
    setRecordSeconds(0);
  };

  useEffect(() => {
    return () => {
      cancelRecordingRef.current = true;
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== 'inactive'
      ) {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore recorder stop failure on unmount
        }
      }
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
      }
      if (recordStreamRef.current) {
        recordStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // Notify parent of active conversation or group id
  useEffect(() => {
    const activeKey = activeGroupId ? `group_${activeGroupId}` : activeConvId;
    onActiveConvChange?.(activeKey);
    return () => {
      onActiveConvChange?.(null);
      onTypingTargetChange?.('');
    };
  }, [activeConvId, activeGroupId, onActiveConvChange, onTypingTargetChange]);

  // Sync if user jumped from Explore/Profile/Toast "Nhắn tin"
  useEffect(() => {
    if (initialTargetUser) {
      setActiveGroupId(null);
      setActiveTarget(initialTargetUser);
      setActiveConvId(
        getConversationId(currentUser.uid, initialTargetUser.uid)
      );
      setPendingImageUrl('');
      setUploadError('');
      setReplyTarget(null);
      setChatSearchOpen(false);
      setChatSearchQuery('');
    }
  }, [initialTargetUser, currentUser.uid]);

  useEffect(() => {
    if (initialGroupId) {
      setActiveTarget(null);
      setActiveConvId(null);
      setActiveGroupId(initialGroupId);
      setPendingImageUrl('');
      setUploadError('');
      setReplyTarget(null);
      setChatSearchOpen(false);
      setChatSearchQuery('');
    }
  }, [initialGroupId]);

  const existingConv = useMemo(
    () =>
      activeConvId
        ? conversations.find((c) => c.id === activeConvId) || null
        : null,
    [conversations, activeConvId]
  );

  const activeGroup = useMemo(
    () =>
      activeGroupId
        ? groupChats.find((g) => g.id === activeGroupId) || null
        : null,
    [groupChats, activeGroupId]
  );

  // Subscribe 1-1 messages
  useEffect(() => {
    if (!activeConvId || !existingConv || activeGroupId) {
      setMessages([]);
      return;
    }

    const path = `conversations/${activeConvId}/messages`;
    const q = query(collection(db, path), limit(80));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: DirectMessage[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<DirectMessage, 'id'>),
        }));
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? Date.now();
          const tb = b.createdAt?.toMillis?.() ?? Date.now();
          return ta - tb;
        });
        setMessages(list);
        window.setTimeout(
          () => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }),
          50
        );
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
    return unsubscribe;
  }, [activeConvId, existingConv, activeGroupId]);

  // Subscribe Group Chat messages
  useEffect(() => {
    if (!activeGroupId || !activeGroup) {
      setGroupMessages([]);
      return;
    }

    const path = `groupChats/${activeGroupId}/messages`;
    const q = query(collection(db, path), limit(80));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: GroupMessage[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<GroupMessage, 'id'>),
        }));
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? Date.now();
          const tb = b.createdAt?.toMillis?.() ?? Date.now();
          return ta - tb;
        });
        setGroupMessages(list);
        window.setTimeout(
          () => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }),
          50
        );
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
    return unsubscribe;
  }, [activeGroupId, activeGroup]);

  // Mark 1-1 active conversation as "seen"
  useEffect(() => {
    if (!existingConv || !existingConv.updatedAt || activeGroupId) return;
    if (existingConv.lastSenderId === currentUser.uid) return;

    const isA = existingConv.participantAId === currentUser.uid;
    const mySeenAt = isA
      ? existingConv.participantASeenAt
      : existingConv.participantBSeenAt;
    const myDeliveredAt = isA
      ? existingConv.participantADeliveredAt
      : existingConv.participantBDeliveredAt;
    const updatedMs = existingConv.updatedAt.toMillis();
    const seenMs = mySeenAt?.toMillis?.() ?? 0;

    if (seenMs >= updatedMs) return;

    const dedupeKey = `${existingConv.id}:${updatedMs}`;
    if (seenMarkedKeyRef.current === dedupeKey) return;
    seenMarkedKeyRef.current = dedupeKey;

    const payload: Record<string, unknown> = isA
      ? { participantASeenAt: serverTimestamp() }
      : { participantBSeenAt: serverTimestamp() };

    if ((myDeliveredAt?.toMillis?.() ?? 0) < updatedMs) {
      if (isA) {
        payload.participantADeliveredAt = serverTimestamp();
      } else {
        payload.participantBDeliveredAt = serverTimestamp();
      }
    }

    void updateDoc(doc(db, 'conversations', existingConv.id), payload).catch(
      () => {
        seenMarkedKeyRef.current = '';
      }
    );
  }, [existingConv, currentUser.uid, activeGroupId]);

  // Mark Group Chat as "seen" for current user
  useEffect(() => {
    if (!activeGroup || !activeGroup.updatedAt) return;
    if (activeGroup.lastSenderId === currentUser.uid) return;
    const updatedMs = activeGroup.updatedAt.toMillis();
    const mySeenMs = activeGroup.seenBy?.[currentUser.uid]?.toMillis?.() ?? 0;
    if (mySeenMs >= updatedMs) return;

    const dedupeKey = `${activeGroup.id}:${updatedMs}`;
    if (groupSeenMarkedKeyRef.current === dedupeKey) return;
    groupSeenMarkedKeyRef.current = dedupeKey;

    void updateDoc(doc(db, 'groupChats', activeGroup.id), {
      [`seenBy.${currentUser.uid}`]: serverTimestamp(),
    }).catch(() => {
      groupSeenMarkedKeyRef.current = '';
    });
  }, [activeGroup, currentUser.uid]);

  const otherPeople = useMemo(
    () =>
      profiles.filter(
        (p) => p.uid !== currentUser.uid && !blockedIds?.has(p.uid)
      ),
    [profiles, currentUser.uid, blockedIds]
  );

  // Unified sorted chat threads list
  const unifiedThreads = useMemo(() => {
    const items: Array<
      | { kind: 'direct'; updatedMs: number; conv: Conversation }
      | { kind: 'group'; updatedMs: number; group: GroupChat }
    > = [];

    if (chatFilter === 'all' || chatFilter === 'direct') {
      conversations.forEach((conv) => {
        const otherId =
          conv.participantAId === currentUser.uid
            ? conv.participantBId
            : conv.participantAId;
        if (blockedIds?.has(otherId)) return;
        items.push({
          kind: 'direct',
          updatedMs: conv.updatedAt?.toMillis?.() ?? 0,
          conv,
        });
      });
    }

    if (chatFilter === 'all' || chatFilter === 'group') {
      groupChats.forEach((group) => {
        items.push({
          kind: 'group',
          updatedMs: group.updatedAt?.toMillis?.() ?? 0,
          group,
        });
      });
    }

    items.sort((a, b) => b.updatedMs - a.updatedMs);
    return items;
  }, [conversations, groupChats, chatFilter, blockedIds, currentUser.uid]);

  const selectConversation = (conv: Conversation) => {
    unlockAudio();
    onTypingTargetChange?.('');
    cleanupRecording();
    setActiveGroupId(null);
    setActiveConvId(conv.id);
    setPendingImageUrl('');
    setUploadError('');
    setReplyTarget(null);
    setChatSearchOpen(false);
    setChatSearchQuery('');
    const isA = conv.participantAId === currentUser.uid;
    const otherId = isA ? conv.participantBId : conv.participantAId;
    const foundProfile = profiles.find((p) => p.uid === otherId) || {
      uid: otherId,
      displayName: isA ? conv.participantBName : conv.participantAName,
      handle: 'user',
      bio: '',
      location: '',
      work: '',
      avatarUrl: isA ? conv.participantBAvatar : conv.participantAAvatar,
      coverUrl: '',
      followersCount: 0,
      followingCount: 0,
      postsCount: 0,
    };
    setActiveTarget(foundProfile);
  };

  const selectGroup = (group: GroupChat) => {
    unlockAudio();
    onTypingTargetChange?.('');
    cleanupRecording();
    setActiveTarget(null);
    setActiveConvId(null);
    setActiveGroupId(group.id);
    setPendingImageUrl('');
    setUploadError('');
    setReplyTarget(null);
    setChatSearchOpen(false);
    setChatSearchQuery('');
  };

  const selectPerson = (person: PublicProfile) => {
    unlockAudio();
    onTypingTargetChange?.('');
    cleanupRecording();
    setActiveGroupId(null);
    setActiveTarget(person);
    setActiveConvId(getConversationId(currentUser.uid, person.uid));
    setPendingImageUrl('');
    setUploadError('');
    setReplyTarget(null);
    setChatSearchOpen(false);
    setChatSearchQuery('');
  };

  const toggleSoundPref = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) unlockAudio();
  };

  const handleInputTextChange = (val: string) => {
    const clipped = val.slice(0, 1000);
    setText(clipped);

    const typingKey = activeGroupId
      ? `group_${activeGroupId}`
      : activeConvId || '';
    if (!typingKey) return;

    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }

    if (clipped.trim().length > 0) {
      onTypingTargetChange?.(typingKey);
      typingTimeoutRef.current = window.setTimeout(() => {
        onTypingTargetChange?.('');
      }, 3000);
    } else {
      onTypingTargetChange?.('');
    }
  };

  const handleSelectChatImage = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadingImage) return;

    setUploadError('');
    setUploadingImage(true);
    try {
      const mediaRef = await uploadImageToMedia(file, currentUser.uid, 'chat');
      setPendingImageUrl(mediaRef);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Không thể tải ảnh lên.'
      );
    } finally {
      setUploadingImage(false);
    }
  };

  const dispatchChatPayload = async (opts: {
    textVal: string;
    imageUrlVal: string;
    audioUrlVal: string;
  }) => {
    if (activeTarget && !activeGroup && blockedIds?.has(activeTarget.uid)) {
      setUploadError('Bạn đã chặn người dùng này.');
      return;
    }

    const trimmed = opts.textVal.trim().slice(0, 1000);
    const cleanImg = opts.imageUrlVal.trim().slice(0, 500);
    const cleanAudio = opts.audioUrlVal.trim().slice(0, 500);
    if (!trimmed && !cleanImg && !cleanAudio) return;

    const replyFields = replyTarget
      ? {
          replyToId: replyTarget.id.slice(0, 128),
          replyToSenderName: replyTarget.senderName.slice(0, 80),
          replyToText: replyTarget.preview.slice(0, 240),
        }
      : {};

    const summary = cleanAudio
      ? '🎤 Tin nhắn thoại'
      : cleanImg && !trimmed
        ? '📷 Đã gửi một hình ảnh'
        : trimmed;

    const msgType = cleanAudio ? 'audio' : cleanImg ? 'image' : 'text';

    // Group Chat Send
    if (activeGroup) {
      setSending(true);
      const msgId = `gm_${Date.now()}_${currentUser.uid.slice(0, 6)}`;
      const groupRef = doc(db, 'groupChats', activeGroup.id);
      const msgRef = doc(db, 'groupChats', activeGroup.id, 'messages', msgId);

      try {
        const batch = writeBatch(db);
        batch.update(groupRef, {
          lastMessage: summary.slice(0, 500),
          lastSenderId: currentUser.uid,
          lastSenderName: currentUser.displayName.slice(0, 80),
          updatedAt: serverTimestamp(),
        });
        batch.set(msgRef, {
          senderId: currentUser.uid,
          senderName: currentUser.displayName.slice(0, 80),
          senderAvatar: currentUser.avatarUrl.slice(0, 500),
          text: trimmed,
          ...(cleanImg ? { imageUrl: cleanImg } : {}),
          ...(cleanAudio ? { audioUrl: cleanAudio } : {}),
          msgType,
          ...replyFields,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        setText('');
        setPendingImageUrl('');
        setReplyTarget(null);
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.WRITE,
          `groupChats/${activeGroup.id}/messages/${msgId}`
        );
      } finally {
        setSending(false);
      }
      return;
    }

    // 1-1 Direct Chat Send
    if (!activeConvId || !activeTarget) return;
    setSending(true);
    const msgId = `m_${Date.now()}_${currentUser.uid.slice(0, 6)}`;
    const convRef = doc(db, 'conversations', activeConvId);
    const msgRef = doc(db, 'conversations', activeConvId, 'messages', msgId);

    try {
      const batch = writeBatch(db);
      if (!existingConv) {
        const sortedIds = [currentUser.uid, activeTarget.uid].sort();
        const isCurrentA = sortedIds[0] === currentUser.uid;
        const pA = isCurrentA ? currentUser : activeTarget;
        const pB = isCurrentA ? activeTarget : currentUser;

        batch.set(convRef, {
          participants: sortedIds,
          participantAId: pA.uid,
          participantBId: pB.uid,
          participantAName: pA.displayName.slice(0, 80),
          participantBName: pB.displayName.slice(0, 80),
          participantAAvatar: pA.avatarUrl.slice(0, 500),
          participantBAvatar: pB.avatarUrl.slice(0, 500),
          lastMessage: summary.slice(0, 500),
          lastSenderId: currentUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(convRef, {
          lastMessage: summary.slice(0, 500),
          lastSenderId: currentUser.uid,
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(msgRef, {
        senderId: currentUser.uid,
        senderName: currentUser.displayName.slice(0, 80),
        text: trimmed,
        ...(cleanImg ? { imageUrl: cleanImg } : {}),
        ...(cleanAudio ? { audioUrl: cleanAudio } : {}),
        msgType,
        ...replyFields,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setText('');
      setPendingImageUrl('');
      setReplyTarget(null);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `conversations/${activeConvId}/messages/${msgId}`
      );
    } finally {
      setSending(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending || uploadingImage || uploadingAudio) return;
    unlockAudio();
    onTypingTargetChange?.('');
    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    await dispatchChatPayload({
      textVal: text,
      imageUrlVal: pendingImageUrl,
      audioUrlVal: '',
    });
  };

  const handleStartRecording = async () => {
    if (recording || uploadingAudio || sending) return;
    if (activeTarget && !activeGroup && blockedIds?.has(activeTarget.uid)) return;
    setUploadError('');
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setUploadError('Trình duyệt hiện tại không hỗ trợ ghi âm.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordStreamRef.current = stream;

      const mimeCandidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg',
      ];
      const chosenMime =
        mimeCandidates.find((m) => MediaRecorder.isTypeSupported?.(m)) || '';

      const recorder = new MediaRecorder(stream, {
        ...(chosenMime ? { mimeType: chosenMime } : {}),
        audioBitsPerSecond: 24000,
      });

      audioChunksRef.current = [];
      cancelRecordingRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const wasCancelled = cancelRecordingRef.current;
        const chunks = [...audioChunksRef.current];
        const finalType = recorder.mimeType || chosenMime || 'audio/webm';
        cleanupRecording();

        if (wasCancelled || chunks.length === 0) return;

        const blob = new Blob(chunks, { type: finalType });
        setUploadingAudio(true);
        try {
          const audioRefUrl = await uploadAudioToMedia(blob, currentUser.uid);
          await dispatchChatPayload({
            textVal: '',
            imageUrlVal: '',
            audioUrlVal: audioRefUrl,
          });
        } catch (err) {
          setUploadError(
            err instanceof Error ? err.message : 'Không thể gửi tin nhắn thoại.'
          );
        } finally {
          setUploadingAudio(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
      setRecordSeconds(0);

      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          if (next >= 25) {
            if (
              mediaRecorderRef.current &&
              mediaRecorderRef.current.state !== 'inactive'
            ) {
              mediaRecorderRef.current.stop();
            }
            return 25;
          }
          return next;
        });
      }, 1000);
    } catch {
      cleanupRecording();
      setUploadError('Không thể truy cập micro. Vui lòng cấp quyền ghi âm.');
    }
  };

  const handleStopAndSendRecording = () => {
    cancelRecordingRef.current = false;
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== 'inactive'
    ) {
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecording();
    }
  };

  const handleCancelRecording = () => {
    cancelRecordingRef.current = true;
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== 'inactive'
    ) {
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecording();
    }
  };

  const getMessagePreviewText = (msg: {
    text: string;
    imageUrl?: string;
    audioUrl?: string;
  }) => {
    if (msg.text?.trim()) return msg.text.trim().slice(0, 240);
    if (msg.audioUrl) return '🎤 Tin nhắn thoại';
    if (msg.imageUrl) return '📷 Hình ảnh';
    return 'Tin nhắn';
  };

  const scrollToMessage = (msgId: string) => {
    const el = document.getElementById(`msg-${msgId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(msgId);
      window.setTimeout(() => {
        setHighlightedMsgId((prev) => (prev === msgId ? null : prev));
      }, 1800);
    }
  };

  const startReplyTo = (msg: {
    id: string;
    senderName: string;
    text: string;
    imageUrl?: string;
    audioUrl?: string;
  }) => {
    setReplyTarget({
      id: msg.id,
      senderName: msg.senderName,
      preview: getMessagePreviewText(msg).slice(0, 120),
    });
    window.setTimeout(() => composerInputRef.current?.focus(), 40);
  };

  const handleRecallDirectMessage = async (msg: DirectMessage) => {
    if (!activeConvId || msg.senderId !== currentUser.uid || msg.isRecalled) return;
    try {
      const mediaRefs = [msg.imageUrl, msg.audioUrl];
      await updateDoc(doc(db, 'conversations', activeConvId, 'messages', msg.id), {
        text: '',
        imageUrl: '',
        audioUrl: '',
        isRecalled: true,
      });
      if (existingConv?.pinnedMessageId === msg.id) {
        await updateDoc(doc(db, 'conversations', activeConvId), {
          pinnedMessageId: '',
          pinnedText: '',
          pinnedSenderName: '',
          pinnedBy: '',
        });
      }
      await deleteMediaByRefs(mediaRefs);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `conversations/${activeConvId}/messages/${msg.id}`
      );
    }
  };

  const handleRecallGroupMessage = async (msg: GroupMessage) => {
    if (!activeGroup || msg.senderId !== currentUser.uid || msg.isRecalled) return;
    try {
      const mediaRefs = [msg.imageUrl, msg.audioUrl];
      await updateDoc(doc(db, 'groupChats', activeGroup.id, 'messages', msg.id), {
        text: '',
        imageUrl: '',
        audioUrl: '',
        isRecalled: true,
      });
      if (activeGroup.pinnedMessageId === msg.id) {
        await updateDoc(doc(db, 'groupChats', activeGroup.id), {
          pinnedMessageId: '',
          pinnedText: '',
          pinnedSenderName: '',
          pinnedBy: '',
        });
      }
      await deleteMediaByRefs(mediaRefs);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `groupChats/${activeGroup.id}/messages/${msg.id}`
      );
    }
  };

  const handlePinDirectMessage = async (msg: DirectMessage) => {
    if (!activeConvId || !existingConv || msg.isRecalled) return;
    const isAlreadyPinned = existingConv.pinnedMessageId === msg.id;
    try {
      await updateDoc(doc(db, 'conversations', activeConvId), {
        pinnedMessageId: isAlreadyPinned ? '' : msg.id.slice(0, 128),
        pinnedText: isAlreadyPinned ? '' : getMessagePreviewText(msg),
        pinnedSenderName: isAlreadyPinned ? '' : msg.senderName.slice(0, 80),
        pinnedBy: isAlreadyPinned ? '' : currentUser.uid,
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `conversations/${activeConvId}`
      );
    }
  };

  const handlePinGroupMessage = async (msg: GroupMessage) => {
    if (!activeGroup || msg.isRecalled) return;
    const isAlreadyPinned = activeGroup.pinnedMessageId === msg.id;
    try {
      await updateDoc(doc(db, 'groupChats', activeGroup.id), {
        pinnedMessageId: isAlreadyPinned ? '' : msg.id.slice(0, 128),
        pinnedText: isAlreadyPinned ? '' : getMessagePreviewText(msg),
        pinnedSenderName: isAlreadyPinned ? '' : msg.senderName.slice(0, 80),
        pinnedBy: isAlreadyPinned ? '' : currentUser.uid,
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `groupChats/${activeGroup.id}`
      );
    }
  };

  const handleUnpinActiveThread = async () => {
    if (activeGroup) {
      try {
        await updateDoc(doc(db, 'groupChats', activeGroup.id), {
          pinnedMessageId: '',
          pinnedText: '',
          pinnedSenderName: '',
          pinnedBy: '',
        });
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `groupChats/${activeGroup.id}`
        );
      }
      return;
    }
    if (activeConvId && existingConv) {
      try {
        await updateDoc(doc(db, 'conversations', activeConvId), {
          pinnedMessageId: '',
          pinnedText: '',
          pinnedSenderName: '',
          pinnedBy: '',
        });
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `conversations/${activeConvId}`
        );
      }
    }
  };

  const handleForwardToPerson = async (target: PublicProfile) => {
    if (!forwardSource || forwardingId) return;
    setForwardingId(`u_${target.uid}`);

    const convId = getConversationId(currentUser.uid, target.uid);
    const convExisting = conversations.find((c) => c.id === convId);
    const cleanText = (forwardSource.text || '').trim().slice(0, 1000);
    const cleanImg = (forwardSource.imageUrl || '').trim().slice(0, 500);
    const cleanAudio = (forwardSource.audioUrl || '').trim().slice(0, 500);
    const summary = cleanAudio
      ? '🎤 Tin nhắn thoại (chuyển tiếp)'
      : cleanImg && !cleanText
        ? '📷 Hình ảnh (chuyển tiếp)'
        : cleanText;
    const msgType = cleanAudio ? 'audio' : cleanImg ? 'image' : 'text';
    const msgId = `m_${Date.now()}_${currentUser.uid.slice(0, 6)}`;

    try {
      const batch = writeBatch(db);
      const convRef = doc(db, 'conversations', convId);
      if (!convExisting) {
        const sortedIds = [currentUser.uid, target.uid].sort();
        const isCurrentA = sortedIds[0] === currentUser.uid;
        const pA = isCurrentA ? currentUser : target;
        const pB = isCurrentA ? target : currentUser;
        batch.set(convRef, {
          participants: sortedIds,
          participantAId: pA.uid,
          participantBId: pB.uid,
          participantAName: pA.displayName.slice(0, 80),
          participantBName: pB.displayName.slice(0, 80),
          participantAAvatar: pA.avatarUrl.slice(0, 500),
          participantBAvatar: pB.avatarUrl.slice(0, 500),
          lastMessage: summary.slice(0, 500),
          lastSenderId: currentUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(convRef, {
          lastMessage: summary.slice(0, 500),
          lastSenderId: currentUser.uid,
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(doc(db, 'conversations', convId, 'messages', msgId), {
        senderId: currentUser.uid,
        senderName: currentUser.displayName.slice(0, 80),
        text: cleanText,
        ...(cleanImg ? { imageUrl: cleanImg } : {}),
        ...(cleanAudio ? { audioUrl: cleanAudio } : {}),
        msgType,
        isForwarded: true,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setForwardSource(null);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `conversations/${convId}/messages/${msgId}`
      );
    } finally {
      setForwardingId(null);
    }
  };

  const handleForwardToGroup = async (group: GroupChat) => {
    if (!forwardSource || forwardingId) return;
    setForwardingId(`g_${group.id}`);

    const cleanText = (forwardSource.text || '').trim().slice(0, 1000);
    const cleanImg = (forwardSource.imageUrl || '').trim().slice(0, 500);
    const cleanAudio = (forwardSource.audioUrl || '').trim().slice(0, 500);
    const summary = cleanAudio
      ? '🎤 Tin nhắn thoại (chuyển tiếp)'
      : cleanImg && !cleanText
        ? '📷 Hình ảnh (chuyển tiếp)'
        : cleanText;
    const msgType = cleanAudio ? 'audio' : cleanImg ? 'image' : 'text';
    const msgId = `gm_${Date.now()}_${currentUser.uid.slice(0, 6)}`;

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'groupChats', group.id), {
        lastMessage: summary.slice(0, 500),
        lastSenderId: currentUser.uid,
        lastSenderName: currentUser.displayName.slice(0, 80),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'groupChats', group.id, 'messages', msgId), {
        senderId: currentUser.uid,
        senderName: currentUser.displayName.slice(0, 80),
        senderAvatar: currentUser.avatarUrl.slice(0, 500),
        text: cleanText,
        ...(cleanImg ? { imageUrl: cleanImg } : {}),
        ...(cleanAudio ? { audioUrl: cleanAudio } : {}),
        msgType,
        isForwarded: true,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setForwardSource(null);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `groupChats/${group.id}/messages/${msgId}`
      );
    } finally {
      setForwardingId(null);
    }
  };

  const handleReactDirectMessage = async (
    msg: DirectMessage,
    reaction: ReactionType
  ) => {
    if (!activeConvId) return;
    setOpenReactionMsgId(null);
    const nextReactions: Record<string, ReactionType> = {
      ...(msg.reactions || {}),
    };
    if (nextReactions[currentUser.uid] === reaction) {
      delete nextReactions[currentUser.uid];
    } else {
      nextReactions[currentUser.uid] = reaction;
    }

    try {
      await updateDoc(doc(db, 'conversations', activeConvId, 'messages', msg.id), {
        reactions: nextReactions,
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `conversations/${activeConvId}/messages/${msg.id}`
      );
    }
  };

  const handleReactGroupMessage = async (
    msg: GroupMessage,
    reaction: ReactionType
  ) => {
    if (!activeGroup) return;
    setOpenReactionMsgId(null);
    const nextReactions: Record<string, ReactionType> = {
      ...(msg.reactions || {}),
    };
    if (nextReactions[currentUser.uid] === reaction) {
      delete nextReactions[currentUser.uid];
    } else {
      nextReactions[currentUser.uid] = reaction;
    }

    try {
      await updateDoc(doc(db, 'groupChats', activeGroup.id, 'messages', msg.id), {
        reactions: nextReactions,
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `groupChats/${activeGroup.id}/messages/${msg.id}`
      );
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newGroupName.trim().slice(0, 80);
    if (!cleanName || selectedMemberIds.size < 1 || creatingGroup) return;

    setCreatingGroup(true);
    const groupId = `grp_${Date.now()}_${currentUser.uid.slice(0, 6)}`;
    const memberIds = [currentUser.uid, ...Array.from(selectedMemberIds)].slice(
      0,
      30
    );

    const memberNames: Record<string, string> = {
      [currentUser.uid]: currentUser.displayName.slice(0, 80),
    };
    const memberAvatars: Record<string, string> = {
      [currentUser.uid]: currentUser.avatarUrl.slice(0, 500),
    };

    selectedMemberIds.forEach((uid) => {
      const p = profiles.find((pr) => pr.uid === uid);
      if (p) {
        memberNames[uid] = p.displayName.slice(0, 80);
        memberAvatars[uid] = p.avatarUrl.slice(0, 500);
      }
    });

    try {
      await setDoc(doc(db, 'groupChats', groupId), {
        name: cleanName,
        creatorId: currentUser.uid,
        memberIds,
        memberNames,
        memberAvatars,
        lastMessage: `${currentUser.displayName} đã tạo nhóm`,
        lastSenderId: currentUser.uid,
        lastSenderName: currentUser.displayName.slice(0, 80),
        seenBy: {
          [currentUser.uid]: serverTimestamp(),
        },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCreateGroupOpen(false);
      setNewGroupName('');
      setSelectedMemberIds(new Set());
      setActiveTarget(null);
      setActiveConvId(null);
      setActiveGroupId(groupId);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `groupChats/${groupId}`);
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleAddGroupMember = async () => {
    if (!activeGroup || !addMemberUid || groupActionBusy) return;
    if (activeGroup.memberIds.includes(addMemberUid)) return;
    const person = profiles.find((p) => p.uid === addMemberUid);
    if (!person) return;

    setGroupActionBusy(true);
    try {
      const nextIds = [...activeGroup.memberIds, person.uid].slice(0, 30);
      const nextNames = {
        ...activeGroup.memberNames,
        [person.uid]: person.displayName.slice(0, 80),
      };
      const nextAvatars = {
        ...activeGroup.memberAvatars,
        [person.uid]: person.avatarUrl.slice(0, 500),
      };
      await updateDoc(doc(db, 'groupChats', activeGroup.id), {
        name: activeGroup.name,
        memberIds: nextIds,
        memberNames: nextNames,
        memberAvatars: nextAvatars,
        lastMessage: `${currentUser.displayName} đã thêm ${person.displayName} vào nhóm`,
        lastSenderId: currentUser.uid,
        lastSenderName: currentUser.displayName.slice(0, 80),
        updatedAt: serverTimestamp(),
      });
      setAddMemberUid('');
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `groupChats/${activeGroup.id}`
      );
    } finally {
      setGroupActionBusy(false);
    }
  };

  const handleRenameGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || groupActionBusy) return;
    const cleanName = groupNameDraft.trim().slice(0, 80);
    if (!cleanName || cleanName === activeGroup.name) {
      setEditingGroupName(false);
      return;
    }

    setGroupActionBusy(true);
    try {
      await updateDoc(doc(db, 'groupChats', activeGroup.id), {
        name: cleanName,
        lastMessage: `${currentUser.displayName} đã đổi tên nhóm thành "${cleanName}"`.slice(0, 500),
        lastSenderId: currentUser.uid,
        lastSenderName: currentUser.displayName.slice(0, 80),
        updatedAt: serverTimestamp(),
      });
      setEditingGroupName(false);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `groupChats/${activeGroup.id}`
      );
    } finally {
      setGroupActionBusy(false);
    }
  };

  const handleLeaveGroup = async () => {
    if (!activeGroup || groupActionBusy) return;
    setGroupActionBusy(true);
    try {
      const nextIds = activeGroup.memberIds.filter((id) => id !== currentUser.uid);
      const nextNames = { ...activeGroup.memberNames };
      const nextAvatars = { ...activeGroup.memberAvatars };
      delete nextNames[currentUser.uid];
      delete nextAvatars[currentUser.uid];

      await updateDoc(doc(db, 'groupChats', activeGroup.id), {
        name: activeGroup.name,
        memberIds: nextIds,
        memberNames: nextNames,
        memberAvatars: nextAvatars,
        lastMessage: `${currentUser.displayName} đã rời nhóm`,
        lastSenderId: currentUser.uid,
        lastSenderName: currentUser.displayName.slice(0, 80),
        updatedAt: serverTimestamp(),
      });
      setGroupInfoOpen(false);
      setActiveGroupId(null);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `groupChats/${activeGroup.id}`
      );
    } finally {
      setGroupActionBusy(false);
    }
  };

  const peerReceipt = useMemo(() => {
    if (!existingConv) return { deliveredMs: 0, seenMs: 0 };
    const isA = existingConv.participantAId === currentUser.uid;
    const peerDelivered = isA
      ? existingConv.participantBDeliveredAt
      : existingConv.participantADeliveredAt;
    const peerSeen = isA
      ? existingConv.participantBSeenAt
      : existingConv.participantASeenAt;
    return {
      deliveredMs: peerDelivered?.toMillis?.() ?? 0,
      seenMs: peerSeen?.toMillis?.() ?? 0,
    };
  }, [existingConv, currentUser.uid]);

  const lastMyMessageId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].senderId === currentUser.uid) {
        return messages[i].id;
      }
    }
    return null;
  }, [messages, currentUser.uid]);

  const activeTargetPresence = activeTarget
    ? presenceMap.get(activeTarget.uid)
    : undefined;
  const activeTargetOnline = isPresenceOnline(activeTargetPresence);
  const activeTargetTyping =
    Boolean(activeConvId) &&
    activeTargetPresence?.typingInConvId === activeConvId &&
    isTypingFresh(activeTargetPresence);

  const activeGroupTypingNames = useMemo(() => {
    if (!activeGroup) return [];
    const expectedKey = `group_${activeGroup.id}`;
    return activeGroup.memberIds
      .filter((id) => id !== currentUser.uid)
      .filter((id) => {
        const p = presenceMap.get(id);
        return p?.typingInConvId === expectedKey && isTypingFresh(p);
      })
      .map((id) => activeGroup.memberNames[id] || 'Thành viên');
  }, [activeGroup, currentUser.uid, presenceMap]);

  const normalizedSearch = chatSearchQuery.trim().toLowerCase();

  const visibleMessages = useMemo(() => {
    if (!normalizedSearch) return messages;
    return messages.filter(
      (m) =>
        !m.isRecalled &&
        (m.text.toLowerCase().includes(normalizedSearch) ||
          m.senderName.toLowerCase().includes(normalizedSearch) ||
          (m.replyToText || '').toLowerCase().includes(normalizedSearch))
    );
  }, [messages, normalizedSearch]);

  const visibleGroupMessages = useMemo(() => {
    if (!normalizedSearch) return groupMessages;
    return groupMessages.filter(
      (m) =>
        !m.isRecalled &&
        (m.text.toLowerCase().includes(normalizedSearch) ||
          m.senderName.toLowerCase().includes(normalizedSearch) ||
          (m.replyToText || '').toLowerCase().includes(normalizedSearch))
    );
  }, [groupMessages, normalizedSearch]);

  const isBlockedPeer = Boolean(
    activeTarget && !activeGroup && blockedIds?.has(activeTarget.uid)
  );

  const sharedMediaItems = useMemo(() => {
    const source: Array<DirectMessage | GroupMessage> = activeGroup
      ? groupMessages
      : messages;
    return source
      .filter((m) => !m.isRecalled && (Boolean(m.imageUrl) || Boolean(m.audioUrl)))
      .filter((m) => {
        if (sharedMediaFilter === 'image') return Boolean(m.imageUrl);
        if (sharedMediaFilter === 'audio') return Boolean(m.audioUrl);
        return true;
      })
      .slice()
      .reverse();
  }, [activeGroup, groupMessages, messages, sharedMediaFilter]);

  const renderHighlightedText = (raw: string) => {
    if (!normalizedSearch) return raw;
    const escaped = normalizedSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escaped})`, 'ig');
    const parts = raw.split(regex);
    return parts.map((part, idx) =>
      part.toLowerCase() === normalizedSearch ? (
        <mark
          key={idx}
          className="bg-amber-300/80 dark:bg-amber-500/45 text-slate-900 dark:text-white rounded px-0.5"
        >
          {part}
        </mark>
      ) : (
        <React.Fragment key={idx}>{part}</React.Fragment>
      )
    );
  };

  const renderReactionsSummary = (
    reactions: Record<string, ReactionType> | undefined,
    isMine: boolean
  ) => {
    if (!reactions) return null;
    const entries = Object.values(reactions);
    if (entries.length === 0) return null;
    const counts = new Map<ReactionType, number>();
    entries.forEach((r) => counts.set(r, (counts.get(r) || 0) + 1));

    return (
      <div
        className={`flex flex-wrap items-center gap-1 mt-1 ${
          isMine ? 'justify-end' : 'justify-start'
        }`}
      >
        {Array.from(counts.entries()).map(([rType, count]) => {
          const meta = REACTION_OPTIONS.find((o) => o.type === rType);
          if (!meta) return null;
          return (
            <span
              key={rType}
              className="inline-flex items-center gap-0.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 text-[11px] shadow-2xs text-slate-700 dark:text-slate-200"
            >
              <span>{meta.emoji}</span>
              {count > 1 && <span className="font-semibold tabular-nums">{count}</span>}
            </span>
          );
        })}
      </div>
    );
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[580px]">
      {/* Left Conversation, Group & Member List */}
      <div className="md:col-span-5 lg:col-span-4 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 flex flex-col">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                Tin nhắn
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Trò chuyện 1-1 &amp; Nhóm trực tiếp
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCreateGroupOpen(true)}
                aria-label="Tạo nhóm chat mới"
                title="Tạo nhóm chat mới"
                className="min-h-[38px] px-2.5 rounded-xl bg-[#0066D6]/10 dark:bg-sky-500/15 hover:bg-[#0066D6]/15 dark:hover:bg-sky-500/25 text-[#0066D6] dark:text-sky-400 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Nhóm</span>
              </button>
              <button
                type="button"
                onClick={toggleSoundPref}
                aria-label={soundOn ? 'Tắt âm báo tin nhắn' : 'Bật âm báo tin nhắn'}
                title={soundOn ? 'Đang bật âm thanh thông báo' : 'Đang tắt âm thanh thông báo'}
                className={`min-h-[38px] min-w-[38px] rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                  soundOn
                    ? 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-400'
                }`}
              >
                {soundOn ? (
                  <Volume2 className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                ) : (
                  <VolumeX className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium">
            <button
              type="button"
              onClick={() => setChatFilter('all')}
              className={`py-1.5 rounded-lg transition-colors cursor-pointer ${
                chatFilter === 'all'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs font-semibold'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Tất cả
            </button>
            <button
              type="button"
              onClick={() => setChatFilter('direct')}
              className={`py-1.5 rounded-lg transition-colors cursor-pointer ${
                chatFilter === 'direct'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs font-semibold'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Cá nhân
            </button>
            <button
              type="button"
              onClick={() => setChatFilter('group')}
              className={`py-1.5 rounded-lg transition-colors cursor-pointer ${
                chatFilter === 'group'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs font-semibold'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Nhóm ({groupChats.length})
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px]">
          {unifiedThreads.map((item) => {
            if (item.kind === 'group') {
              const g = item.group;
              const updatedMs = g.updatedAt?.toMillis?.() ?? 0;
              const mySeenMs = g.seenBy?.[currentUser.uid]?.toMillis?.() ?? 0;
              const isUnread =
                g.lastSenderId !== currentUser.uid && updatedMs > mySeenMs;
              const selected = activeGroupId === g.id;

              return (
                <button
                  key={`g_${g.id}`}
                  type="button"
                  onClick={() => selectGroup(g)}
                  className={`w-full p-3.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#0066D6]/8 dark:bg-sky-500/15'
                      : isUnread
                        ? 'bg-[#0066D6]/[0.03] dark:bg-sky-500/[0.06] hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="relative shrink-0 w-10 h-10 rounded-full bg-[#0066D6]/12 dark:bg-sky-500/20 text-[#0066D6] dark:text-sky-400 flex items-center justify-center">
                    <Users className="w-5 h-5" aria-hidden="true" />
                    {isUnread && (
                      <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#0066D6] dark:bg-sky-400 ring-2 ring-white dark:ring-slate-900" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm truncate ${
                          isUnread
                            ? 'font-bold text-slate-950 dark:text-white'
                            : 'font-semibold text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {g.name}
                      </span>
                      <span
                        className={`text-[11px] shrink-0 ${
                          isUnread
                            ? 'text-[#0066D6] dark:text-sky-400 font-semibold'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {formatTimeAgo(g.updatedAt)}
                      </span>
                    </div>
                    <p
                      className={`text-xs truncate mt-0.5 ${
                        isUnread
                          ? 'text-slate-800 dark:text-slate-200 font-semibold'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {g.lastSenderId === currentUser.uid
                        ? 'Bạn: '
                        : `${g.lastSenderName}: `}
                      {g.lastMessage}
                    </p>
                  </div>
                </button>
              );
            }

            const conv = item.conv;
            const isA = conv.participantAId === currentUser.uid;
            const otherId = isA ? conv.participantBId : conv.participantAId;
            const otherName = isA ? conv.participantBName : conv.participantAName;
            const otherAvatar = isA
              ? conv.participantBAvatar
              : conv.participantAAvatar;
            const mySeenAt = isA
              ? conv.participantASeenAt
              : conv.participantBSeenAt;
            const updatedMs = conv.updatedAt?.toMillis?.() ?? 0;
            const isUnread =
              conv.lastSenderId !== currentUser.uid &&
              updatedMs > (mySeenAt?.toMillis?.() ?? 0);
            const selected = !activeGroupId && conv.id === activeConvId;
            const peerPres = presenceMap.get(otherId);
            const peerOnline = isPresenceOnline(peerPres);
            const peerTyping =
              peerPres?.typingInConvId === conv.id && isTypingFresh(peerPres);

            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => selectConversation(conv)}
                className={`w-full p-3.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                  selected
                    ? 'bg-[#0066D6]/8 dark:bg-sky-500/15'
                    : isUnread
                      ? 'bg-[#0066D6]/[0.03] dark:bg-sky-500/[0.06] hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="relative shrink-0">
                  <Avatar src={otherAvatar} name={otherName} size="md" />
                  {peerOnline && (
                    <span
                      title="Đang hoạt động"
                      className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
                    />
                  )}
                  {isUnread && (
                    <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#0066D6] dark:bg-sky-400 ring-2 ring-white dark:ring-slate-900" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-sm truncate ${
                        isUnread
                          ? 'font-bold text-slate-950 dark:text-white'
                          : 'font-semibold text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {otherName}
                    </span>
                    <span
                      className={`text-[11px] shrink-0 ${
                        isUnread
                          ? 'text-[#0066D6] dark:text-sky-400 font-semibold'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {formatTimeAgo(conv.updatedAt)}
                    </span>
                  </div>
                  <p
                    className={`text-xs truncate mt-0.5 ${
                      peerTyping
                        ? 'text-[#0066D6] dark:text-sky-400 font-medium italic'
                        : isUnread
                          ? 'text-slate-800 dark:text-slate-200 font-semibold'
                          : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {peerTyping
                      ? 'Đang nhập...'
                      : `${conv.lastSenderId === currentUser.uid ? 'Bạn: ' : ''}${conv.lastMessage}`}
                  </p>
                </div>
              </button>
            );
          })}

          {chatFilter !== 'group' && otherPeople.length > 0 && (
            <div className="p-3 bg-slate-50/70 dark:bg-slate-800/40">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1 mb-2">
                Thành viên khác
              </div>
              <div className="space-y-1">
                {otherPeople
                  .filter(
                    (p) =>
                      !conversations.some(
                        (c) => c.id === getConversationId(currentUser.uid, p.uid)
                      )
                  )
                  .map((person) => {
                    const online = isPresenceOnline(presenceMap.get(person.uid));
                    return (
                      <button
                        key={person.uid}
                        type="button"
                        onClick={() => selectPerson(person)}
                        className={`w-full min-h-[44px] px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                          !activeGroupId && activeTarget?.uid === person.uid
                            ? 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'
                            : 'hover:bg-white dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="relative shrink-0">
                          <Avatar
                            src={person.avatarUrl}
                            name={person.displayName}
                            size="sm"
                          />
                          {online && (
                            <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900" />
                          )}
                        </div>
                        <span className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
                          {person.displayName}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          {unifiedThreads.length === 0 && otherPeople.length === 0 && (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Chưa có cuộc trò chuyện nào. Hãy khám phá thành viên để bắt đầu nhắn tin.
            </div>
          )}
        </div>
      </div>

      {/* Right Chat Window */}
      <div className="md:col-span-7 lg:col-span-8 flex flex-col bg-slate-50/40 dark:bg-slate-950/50 min-h-[460px]">
        {!activeTarget && !activeGroup ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-500 dark:text-slate-400 space-y-2">
            <MessageSquare
              className="w-8 h-8 text-slate-300 dark:text-slate-600"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Chọn một cuộc trò chuyện hoặc tạo nhóm mới
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs">
              Hỗ trợ gửi ảnh, thả cảm xúc tin nhắn, hiển thị trạng thái Online / Đang nhập và gọi trực tiếp.
            </p>
          </div>
        ) : activeGroup ? (
          <>
            {/* Group Chat Header */}
            <div className="p-4 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#0066D6]/12 dark:bg-sky-500/20 text-[#0066D6] dark:text-sky-400 flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                    {activeGroup.name}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {activeGroupTypingNames.length > 0 ? (
                      <span className="text-[#0066D6] dark:text-sky-400 font-medium">
                        {activeGroupTypingNames[0]} đang nhập...
                      </span>
                    ) : (
                      `${activeGroup.memberIds.length} thành viên`
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSharedMediaFilter('all');
                    setSharedMediaOpen(true);
                  }}
                  aria-label="Kho ảnh và thoại"
                  title="Kho ảnh & thoại"
                  className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                >
                  <FolderOpen className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setChatSearchOpen((v) => !v);
                    if (chatSearchOpen) setChatSearchQuery('');
                  }}
                  aria-label="Tìm tin nhắn"
                  title="Tìm kiếm trong nhóm"
                  className={`min-h-[40px] min-w-[40px] rounded-xl border flex items-center justify-center cursor-pointer ${
                    chatSearchOpen
                      ? 'border-[#0066D6] bg-[#0066D6]/10 text-[#0066D6] dark:text-sky-400'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Search className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setGroupInfoOpen(true)}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Users className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                  <span>Thành viên</span>
                </button>
              </div>
            </div>

            {activeGroup.pinnedMessageId && (
              <div className="px-4 py-2 bg-sky-50/80 dark:bg-sky-950/35 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => scrollToMessage(activeGroup.pinnedMessageId!)}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <Pin className="w-3.5 h-3.5 text-[#0066D6] dark:text-sky-400 shrink-0" aria-hidden="true" />
                  <div className="min-w-0 text-xs">
                    <span className="font-semibold text-[#0066D6] dark:text-sky-400">
                      Tin nhắn đã ghim · {activeGroup.pinnedSenderName}:{' '}
                    </span>
                    <span className="text-slate-700 dark:text-slate-200 truncate">
                      {activeGroup.pinnedText}
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={handleUnpinActiveThread}
                  aria-label="Bỏ ghim tin nhắn"
                  title="Bỏ ghim"
                  className="w-7 h-7 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <PinOff className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {chatSearchOpen && (
              <div className="px-4 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 flex items-center gap-2">
                <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <input
                  type="search"
                  value={chatSearchQuery}
                  onChange={(e) => setChatSearchQuery(e.target.value)}
                  placeholder="Tìm kiếm tin nhắn trong nhóm..."
                  autoFocus
                  className="flex-1 text-sm bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                />
                {normalizedSearch && (
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                    {visibleGroupMessages.length} kết quả
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setChatSearchOpen(false);
                    setChatSearchQuery('');
                  }}
                  aria-label="Đóng tìm kiếm"
                  className="w-7 h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-400 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* Group Messages List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[420px]">
              {visibleGroupMessages.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                  {normalizedSearch
                    ? 'Không tìm thấy tin nhắn nào khớp từ khóa.'
                    : `Nhóm ${activeGroup.name} đã sẵn sàng. Hãy gửi tin nhắn đầu tiên!`}
                </div>
              ) : (
                visibleGroupMessages.map((msg) => {
                  const isMine = msg.senderId === currentUser.uid;
                  const pickerOpen = openReactionMsgId === msg.id;
                  const isPinned = activeGroup.pinnedMessageId === msg.id;
                  const isHighlighted = highlightedMsgId === msg.id;

                  return (
                    <div
                      key={msg.id}
                      id={`msg-${msg.id}`}
                      className={`flex gap-2.5 rounded-2xl transition-colors ${
                        isMine ? 'justify-end' : 'justify-start'
                      } ${isHighlighted ? 'bg-sky-500/10 p-1 -m-1' : ''}`}
                    >
                      {!isMine && (
                        <Avatar
                          src={msg.senderAvatar}
                          name={msg.senderName}
                          size="sm"
                        />
                      )}
                      <div
                        className={`flex flex-col max-w-[78%] ${
                          isMine ? 'items-end' : 'items-start'
                        }`}
                      >
                        {!isMine && (
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5 px-1">
                            {msg.senderName}
                          </span>
                        )}
                        <div className="relative group flex items-center gap-1">
                          {isMine && !msg.isRecalled && (
                            <div className="opacity-75 sm:opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity shrink-0">
                              <button
                                type="button"
                                onClick={() => handleRecallGroupMessage(msg)}
                                aria-label="Thu hồi tin nhắn"
                                title="Thu hồi tin nhắn"
                                className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-rose-500 flex items-center justify-center cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePinGroupMessage(msg)}
                                aria-label={isPinned ? 'Bỏ ghim tin nhắn' : 'Ghim tin nhắn'}
                                title={isPinned ? 'Bỏ ghim' : 'Ghim tin nhắn'}
                                className={`w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer ${
                                  isPinned ? 'text-[#0066D6] dark:text-sky-400' : 'text-slate-400 hover:text-[#0066D6]'
                                }`}
                              >
                                <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setForwardSource({
                                    text: msg.text,
                                    imageUrl: msg.imageUrl,
                                    audioUrl: msg.audioUrl,
                                  })
                                }
                                aria-label="Chuyển tiếp tin nhắn"
                                title="Chuyển tiếp"
                                className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-[#0066D6] flex items-center justify-center cursor-pointer"
                              >
                                <Forward className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => startReplyTo(msg)}
                                aria-label="Trả lời tin nhắn"
                                title="Trả lời"
                                className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-[#0066D6] flex items-center justify-center cursor-pointer"
                              >
                                <CornerUpLeft className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenReactionMsgId(pickerOpen ? null : msg.id)
                                }
                                aria-label="Thả cảm xúc"
                                className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 flex items-center justify-center cursor-pointer"
                              >
                                <SmilePlus className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          )}

                          {msg.isRecalled ? (
                            <div className="rounded-2xl px-3.5 py-2 text-xs italic border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400">
                              Tin nhắn đã được thu hồi
                            </div>
                          ) : (
                            <div
                              className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed break-words space-y-2 ${
                                isMine
                                  ? 'bg-[#0066D6] text-white'
                                  : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {msg.isForwarded && (
                                <div
                                  className={`flex items-center gap-1 text-[11px] font-medium ${
                                    isMine
                                      ? 'text-white/80'
                                      : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  <Forward className="w-3 h-3" aria-hidden="true" />
                                  <span>Đã chuyển tiếp</span>
                                </div>
                              )}
                              {msg.replyToId && (
                                <div
                                  className={`rounded-xl px-2.5 py-1.5 text-xs border ${
                                    isMine
                                      ? 'bg-white/15 border-white/25 text-white/95'
                                      : 'bg-slate-100 dark:bg-slate-700/70 border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200'
                                  }`}
                                >
                                  <div className="font-semibold truncate">
                                    {msg.replyToSenderName}
                                  </div>
                                  <div className="truncate opacity-85">
                                    {msg.replyToText}
                                  </div>
                                </div>
                              )}
                              {msg.imageUrl && (
                                <button
                                  type="button"
                                  onClick={() => setLightboxSrc(msg.imageUrl || null)}
                                  className="block rounded-xl overflow-hidden max-w-[240px] cursor-pointer"
                                >
                                  <ResolvedImage
                                    src={msg.imageUrl}
                                    alt="Ảnh trong nhóm chat"
                                    className="max-h-56 w-auto rounded-xl object-cover"
                                  />
                                </button>
                              )}
                              {msg.audioUrl && (
                                <ResolvedAudio src={msg.audioUrl} isMine={isMine} />
                              )}
                              {msg.text && <p>{renderHighlightedText(msg.text)}</p>}
                            </div>
                          )}

                          {!isMine && !msg.isRecalled && (
                            <div className="opacity-75 sm:opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenReactionMsgId(pickerOpen ? null : msg.id)
                                }
                                aria-label="Thả cảm xúc"
                                className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 flex items-center justify-center cursor-pointer"
                              >
                                <SmilePlus className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => startReplyTo(msg)}
                                aria-label="Trả lời tin nhắn"
                                title="Trả lời"
                                className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-[#0066D6] flex items-center justify-center cursor-pointer"
                              >
                                <CornerUpLeft className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setForwardSource({
                                    text: msg.text,
                                    imageUrl: msg.imageUrl,
                                    audioUrl: msg.audioUrl,
                                  })
                                }
                                aria-label="Chuyển tiếp tin nhắn"
                                title="Chuyển tiếp"
                                className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-[#0066D6] flex items-center justify-center cursor-pointer"
                              >
                                <Forward className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePinGroupMessage(msg)}
                                aria-label={isPinned ? 'Bỏ ghim tin nhắn' : 'Ghim tin nhắn'}
                                title={isPinned ? 'Bỏ ghim' : 'Ghim tin nhắn'}
                                className={`w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer ${
                                  isPinned ? 'text-[#0066D6] dark:text-sky-400' : 'text-slate-400 hover:text-[#0066D6]'
                                }`}
                              >
                                <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          )}

                          {pickerOpen && !msg.isRecalled && (
                            <div
                              className={`absolute bottom-full mb-1.5 z-20 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-lg px-2 py-1 flex items-center gap-1 ${
                                isMine ? 'right-0' : 'left-0'
                              }`}
                            >
                              {REACTION_OPTIONS.map((opt) => (
                                <button
                                  key={opt.type}
                                  type="button"
                                  onClick={() =>
                                    handleReactGroupMessage(msg, opt.type)
                                  }
                                  title={opt.label}
                                  className="w-8 h-8 rounded-xl text-base hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer"
                                >
                                  {opt.emoji}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {!msg.isRecalled && renderReactionsSummary(msg.reactions, isMine)}
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 px-1">
                          {formatTimeAgo(msg.createdAt)}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>
          </>
        ) : (
          <>
            {/* 1-1 Direct Chat Header */}
            <div className="p-4 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative shrink-0">
                  <Avatar
                    src={activeTarget!.avatarUrl}
                    name={activeTarget!.displayName}
                    size="md"
                  />
                  {activeTargetOnline && (
                    <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                    {activeTarget!.displayName}
                  </div>
                  <div className="text-xs truncate">
                    {activeTargetTyping ? (
                      <span className="text-[#0066D6] dark:text-sky-400 font-medium">
                        Đang nhập...
                      </span>
                    ) : activeTargetOnline ? (
                      <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                        Đang hoạt động
                      </span>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">
                        {formatLastSeenLabel(activeTargetPresence) ||
                          `@${activeTarget!.handle}`}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSharedMediaFilter('all');
                    setSharedMediaOpen(true);
                  }}
                  aria-label="Kho ảnh và thoại"
                  title="Kho ảnh & thoại"
                  className="min-h-[42px] min-w-[42px] rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                >
                  <FolderOpen className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setChatSearchOpen((v) => !v);
                    if (chatSearchOpen) setChatSearchQuery('');
                  }}
                  aria-label="Tìm tin nhắn"
                  title="Tìm kiếm tin nhắn"
                  className={`min-h-[42px] min-w-[42px] rounded-xl border flex items-center justify-center cursor-pointer ${
                    chatSearchOpen
                      ? 'border-[#0066D6] bg-[#0066D6]/10 text-[#0066D6] dark:text-sky-400'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Search className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={isBlockedPeer}
                  onClick={() => onStartCall(activeTarget!, 'audio')}
                  aria-label="Gọi thoại"
                  title="Gọi thoại"
                  className="min-h-[42px] min-w-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Phone className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                  <span className="hidden sm:inline">Gọi thoại</span>
                </button>
                <button
                  type="button"
                  disabled={isBlockedPeer}
                  onClick={() => onStartCall(activeTarget!, 'video')}
                  aria-label="Gọi video"
                  title="Gọi video"
                  className="min-h-[42px] min-w-[42px] px-3 rounded-xl bg-[#0066D6] hover:bg-[#0055B8] text-white inline-flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Video className="w-4 h-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Video</span>
                </button>
              </div>
            </div>

            {existingConv?.pinnedMessageId && (
              <div className="px-4 py-2 bg-sky-50/80 dark:bg-sky-950/35 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => scrollToMessage(existingConv.pinnedMessageId!)}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <Pin className="w-3.5 h-3.5 text-[#0066D6] dark:text-sky-400 shrink-0" aria-hidden="true" />
                  <div className="min-w-0 text-xs">
                    <span className="font-semibold text-[#0066D6] dark:text-sky-400">
                      Tin nhắn đã ghim · {existingConv.pinnedSenderName}:{' '}
                    </span>
                    <span className="text-slate-700 dark:text-slate-200 truncate">
                      {existingConv.pinnedText}
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={handleUnpinActiveThread}
                  aria-label="Bỏ ghim tin nhắn"
                  title="Bỏ ghim"
                  className="w-7 h-7 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <PinOff className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {chatSearchOpen && (
              <div className="px-4 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 flex items-center gap-2">
                <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <input
                  type="search"
                  value={chatSearchQuery}
                  onChange={(e) => setChatSearchQuery(e.target.value)}
                  placeholder="Tìm kiếm tin nhắn..."
                  autoFocus
                  className="flex-1 text-sm bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                />
                {normalizedSearch && (
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                    {visibleMessages.length} kết quả
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setChatSearchOpen(false);
                    setChatSearchQuery('');
                  }}
                  aria-label="Đóng tìm kiếm"
                  className="w-7 h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-400 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* 1-1 Messages List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 max-h-[420px]">
              {visibleMessages.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                  {normalizedSearch
                    ? 'Không tìm thấy tin nhắn nào khớp từ khóa.'
                    : `Hãy gửi lời chào đầu tiên tới ${activeTarget!.displayName}!`}
                </div>
              ) : (
                visibleMessages.map((msg) => {
                  const isMine = msg.senderId === currentUser.uid;
                  const msgMs = msg.createdAt?.toMillis?.() ?? 0;
                  const isLastMine = isMine && msg.id === lastMyMessageId;
                  const pickerOpen = openReactionMsgId === msg.id;
                  const isPinned = existingConv?.pinnedMessageId === msg.id;
                  const isHighlighted = highlightedMsgId === msg.id;

                  // Render Call Log System Card
                  if (
                    msg.msgType === 'call_ended' ||
                    msg.msgType === 'call_missed' ||
                    msg.msgType === 'call_declined'
                  ) {
                    const isMissed = msg.msgType === 'call_missed';
                    const isDeclined = msg.msgType === 'call_declined';
                    return (
                      <div key={msg.id} className="flex justify-center my-1.5">
                        <div
                          className={`inline-flex items-center gap-2 rounded-2xl border px-3.5 py-2 text-xs font-medium ${
                            isMissed
                              ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                              : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {isMissed ? (
                            <PhoneMissed className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          ) : isDeclined ? (
                            <PhoneOff className="w-3.5 h-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                          ) : (
                            <Phone className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                          )}
                          <span>{msg.text}</span>
                          <span className="text-[11px] opacity-70">
                            · {formatTimeAgo(msg.createdAt)}
                          </span>
                        </div>
                      </div>
                    );
                  }

                  let receiptState: 'sending' | 'sent' | 'delivered' | 'seen' =
                    'sending';
                  if (msgMs > 0) {
                    if (peerReceipt.seenMs >= msgMs) {
                      receiptState = 'seen';
                    } else if (peerReceipt.deliveredMs >= msgMs) {
                      receiptState = 'delivered';
                    } else {
                      receiptState = 'sent';
                    }
                  }

                  return (
                    <div
                      key={msg.id}
                      id={`msg-${msg.id}`}
                      className={`flex flex-col rounded-2xl transition-colors ${
                        isMine ? 'items-end' : 'items-start'
                      } ${isHighlighted ? 'bg-sky-500/10 p-1 -m-1' : ''}`}
                    >
                      <div className="relative group flex items-center gap-1 max-w-[82%]">
                        {isMine && !msg.isRecalled && (
                          <div className="opacity-75 sm:opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity shrink-0">
                            <button
                              type="button"
                              onClick={() => handleRecallDirectMessage(msg)}
                              aria-label="Thu hồi tin nhắn"
                              title="Thu hồi tin nhắn"
                              className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-rose-500 flex items-center justify-center cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePinDirectMessage(msg)}
                              aria-label={isPinned ? 'Bỏ ghim tin nhắn' : 'Ghim tin nhắn'}
                              title={isPinned ? 'Bỏ ghim' : 'Ghim tin nhắn'}
                              className={`w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer ${
                                isPinned ? 'text-[#0066D6] dark:text-sky-400' : 'text-slate-400 hover:text-[#0066D6]'
                              }`}
                            >
                              <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setForwardSource({
                                  text: msg.text,
                                  imageUrl: msg.imageUrl,
                                  audioUrl: msg.audioUrl,
                                })
                              }
                              aria-label="Chuyển tiếp tin nhắn"
                              title="Chuyển tiếp"
                              className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-[#0066D6] flex items-center justify-center cursor-pointer"
                            >
                              <Forward className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => startReplyTo(msg)}
                              aria-label="Trả lời tin nhắn"
                              title="Trả lời"
                              className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-[#0066D6] flex items-center justify-center cursor-pointer"
                            >
                              <CornerUpLeft className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setOpenReactionMsgId(pickerOpen ? null : msg.id)
                              }
                              aria-label="Thả cảm xúc"
                              className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 flex items-center justify-center cursor-pointer"
                            >
                              <SmilePlus className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        )}

                        {msg.isRecalled ? (
                          <div className="rounded-2xl px-3.5 py-2 text-xs italic border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400">
                            Tin nhắn đã được thu hồi
                          </div>
                        ) : (
                          <div
                            className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed break-words space-y-2 ${
                              isMine
                                ? 'bg-[#0066D6] text-white'
                                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {msg.isForwarded && (
                              <div
                                className={`flex items-center gap-1 text-[11px] font-medium ${
                                  isMine
                                    ? 'text-white/80'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                <Forward className="w-3 h-3" aria-hidden="true" />
                                <span>Đã chuyển tiếp</span>
                              </div>
                            )}
                            {msg.replyToId && (
                              <div
                                className={`rounded-xl px-2.5 py-1.5 text-xs border ${
                                  isMine
                                    ? 'bg-white/15 border-white/25 text-white/95'
                                    : 'bg-slate-100 dark:bg-slate-700/70 border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200'
                                }`}
                              >
                                <div className="font-semibold truncate">
                                  {msg.replyToSenderName}
                                </div>
                                <div className="truncate opacity-85">
                                  {msg.replyToText}
                                </div>
                              </div>
                            )}
                            {msg.imageUrl && (
                              <button
                                type="button"
                                onClick={() => setLightboxSrc(msg.imageUrl || null)}
                                className="block rounded-xl overflow-hidden max-w-[240px] cursor-pointer"
                              >
                                <ResolvedImage
                                  src={msg.imageUrl}
                                  alt="Ảnh tin nhắn"
                                  className="max-h-56 w-auto rounded-xl object-cover"
                                />
                              </button>
                            )}
                            {msg.audioUrl && (
                              <ResolvedAudio src={msg.audioUrl} isMine={isMine} />
                            )}
                            {msg.text && <p>{renderHighlightedText(msg.text)}</p>}
                          </div>
                        )}

                        {!isMine && !msg.isRecalled && (
                          <div className="opacity-75 sm:opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setOpenReactionMsgId(pickerOpen ? null : msg.id)
                              }
                              aria-label="Thả cảm xúc"
                              className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 flex items-center justify-center cursor-pointer"
                            >
                              <SmilePlus className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => startReplyTo(msg)}
                              aria-label="Trả lời tin nhắn"
                              title="Trả lời"
                              className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-[#0066D6] flex items-center justify-center cursor-pointer"
                            >
                              <CornerUpLeft className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setForwardSource({
                                  text: msg.text,
                                  imageUrl: msg.imageUrl,
                                  audioUrl: msg.audioUrl,
                                })
                              }
                              aria-label="Chuyển tiếp tin nhắn"
                              title="Chuyển tiếp"
                              className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-[#0066D6] flex items-center justify-center cursor-pointer"
                            >
                              <Forward className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePinDirectMessage(msg)}
                              aria-label={isPinned ? 'Bỏ ghim tin nhắn' : 'Ghim tin nhắn'}
                              title={isPinned ? 'Bỏ ghim' : 'Ghim tin nhắn'}
                              className={`w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer ${
                                isPinned ? 'text-[#0066D6] dark:text-sky-400' : 'text-slate-400 hover:text-[#0066D6]'
                              }`}
                            >
                              <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        )}

                        {pickerOpen && !msg.isRecalled && (
                          <div
                            className={`absolute bottom-full mb-1.5 z-20 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-lg px-2 py-1 flex items-center gap-1 ${
                              isMine ? 'right-0' : 'left-0'
                            }`}
                          >
                            {REACTION_OPTIONS.map((opt) => (
                              <button
                                key={opt.type}
                                type="button"
                                onClick={() =>
                                  handleReactDirectMessage(msg, opt.type)
                                }
                                title={opt.label}
                                className="w-8 h-8 rounded-xl text-base hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer"
                              >
                                {opt.emoji}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {!msg.isRecalled && renderReactionsSummary(msg.reactions, isMine)}

                      <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-1 px-1 flex items-center gap-1.5">
                        <span>{formatTimeAgo(msg.createdAt)}</span>
                        {isMine && (
                          <span
                            className={`inline-flex items-center gap-0.5 ${
                              receiptState === 'seen'
                                ? 'text-[#0066D6] dark:text-sky-400 font-medium'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {receiptState === 'sending' && isLastMine && (
                              <span>· Đang gửi...</span>
                            )}
                            {receiptState === 'sent' && (
                              <>
                                <Check className="w-3 h-3" aria-hidden="true" />
                                {isLastMine && <span>Đã gửi</span>}
                              </>
                            )}
                            {receiptState === 'delivered' && (
                              <>
                                <CheckCheck
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                                {isLastMine && <span>Đã nhận</span>}
                              </>
                            )}
                            {receiptState === 'seen' && (
                              <>
                                <CheckCheck
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                                {isLastMine && <span>Đã xem</span>}
                              </>
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}

              {activeTargetTyping && (
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 px-1 py-1">
                  <span className="inline-flex gap-1 items-center bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl px-3 py-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce" />
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:120ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:240ms]" />
                  </span>
                  <span>{activeTarget!.displayName} đang nhập...</span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          </>
        )}

        {/* Shared Composer Footer for active Direct or Group Chat */}
        {(activeTarget || activeGroup) && (
          <div className="bg-white dark:bg-slate-900 border-t border-slate-200/80 dark:border-slate-800">
            {isBlockedPeer ? (
              <div className="px-4 py-3.5 flex items-center justify-center gap-2 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60">
                <Ban className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
                <span>
                  Bạn đã chặn người dùng này. Hãy bỏ chặn trong Trang cá nhân &rarr; Quyền riêng tư để nhắn tin lại.
                </span>
              </div>
            ) : (
              <>
            {replyTarget && (
              <div className="px-3.5 pt-2.5 flex items-center justify-between gap-2">
                <div className="flex-1 min-w-0 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs">
                  <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                    Đang trả lời {replyTarget.senderName}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 truncate">
                    {replyTarget.preview}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyTarget(null)}
                  aria-label="Hủy trả lời"
                  className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {(pendingImageUrl || uploadError) && (
              <div className="px-3.5 pt-3 flex items-center gap-3">
                {pendingImageUrl && (
                  <div className="relative w-16 h-16 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                    <ResolvedImage
                      src={pendingImageUrl}
                      alt="Ảnh chuẩn bị gửi"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setPendingImageUrl('')}
                      aria-label="Gỡ ảnh"
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                )}
                {uploadError && (
                  <span className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                    {uploadError}
                  </span>
                )}
              </div>
            )}

            {recording ? (
              <div className="p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-sm font-semibold text-rose-600 dark:text-rose-400">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                  <span className="tabular-nums">
                    Đang ghi âm · 0:{String(recordSeconds).padStart(2, '0')} / 0:25
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCancelRecording}
                    className="min-h-[42px] px-3.5 rounded-full border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={handleStopAndSendRecording}
                    className="min-h-[42px] px-4 rounded-full bg-[#0066D6] hover:bg-[#0055B8] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    <span>Gửi ghi âm</span>
                  </button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleSendMessage}
                className="p-3.5 flex items-center gap-2"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleSelectChatImage}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingImage || uploadingAudio}
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Gửi hình ảnh"
                  title="Gửi hình ảnh"
                  className="min-h-[44px] min-w-[44px] rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  disabled={uploadingImage || uploadingAudio || sending}
                  onClick={handleStartRecording}
                  aria-label="Ghi âm tin nhắn thoại"
                  title="Ghi âm tin nhắn thoại"
                  className="min-h-[44px] min-w-[44px] rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <Mic className="w-4 h-4 text-rose-500 dark:text-rose-400" aria-hidden="true" />
                </button>

                <label htmlFor="dm-input" className="sr-only">
                  Nhập tin nhắn
                </label>
                <input
                  ref={composerInputRef}
                  id="dm-input"
                  type="text"
                  value={text}
                  onChange={(e) => handleInputTextChange(e.target.value)}
                  onBlur={() => onTypingTargetChange?.('')}
                  placeholder={
                    uploadingAudio
                      ? 'Đang gửi ghi âm...'
                      : uploadingImage
                        ? 'Đang xử lý ảnh...'
                        : activeGroup
                          ? `Nhắn tới nhóm ${activeGroup.name}...`
                          : `Nhắn cho ${activeTarget!.displayName}...`
                  }
                  maxLength={1000}
                  className="flex-1 min-h-[44px] rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-[#0066D6] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={
                    (!text.trim() && !pendingImageUrl) ||
                    sending ||
                    uploadingImage ||
                    uploadingAudio
                  }
                  className="min-h-[44px] px-4 rounded-full bg-[#0066D6] text-white text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[#0055B8] disabled:opacity-45 cursor-pointer shrink-0"
                >
                  <span>Gửi</span>
                  <Send className="w-4 h-4" aria-hidden="true" />
                </button>
              </form>
            )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Create Group Modal */}
      {createGroupOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tạo nhóm trò chuyện"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 space-y-4 border border-slate-200 dark:border-slate-700 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                Tạo nhóm trò chuyện mới
              </h3>
              <button
                type="button"
                onClick={() => setCreateGroupOpen(false)}
                aria-label="Đóng"
                className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreateGroup} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tên nhóm
                </label>
                <input
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value.slice(0, 80))}
                  placeholder="VD: Hội bạn thân, Nhóm dự án..."
                  maxLength={80}
                  required
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[#0066D6] focus:outline-none"
                />
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Chọn thành viên ({selectedMemberIds.size} đã chọn)
                </div>
                {otherPeople.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Chưa có thành viên khác trong cộng đồng.
                  </p>
                ) : (
                  <div className="max-h-52 overflow-y-auto space-y-1.5 border border-slate-200 dark:border-slate-700 rounded-xl p-2 bg-slate-50/70 dark:bg-slate-800/50">
                    {otherPeople.map((p) => {
                      const checked = selectedMemberIds.has(p.uid);
                      return (
                        <button
                          key={p.uid}
                          type="button"
                          onClick={() => {
                            setSelectedMemberIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(p.uid)) next.delete(p.uid);
                              else next.add(p.uid);
                              return next;
                            });
                          }}
                          className={`w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                            checked
                              ? 'bg-[#0066D6]/10 dark:bg-sky-500/20'
                              : 'hover:bg-white dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Avatar src={p.avatarUrl} name={p.displayName} size="sm" />
                            <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                              {p.displayName}
                            </span>
                          </div>
                          <span
                            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-[#0066D6] border-[#0066D6] text-white'
                                : 'border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {checked && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateGroupOpen(false)}
                  className="min-h-[42px] px-4 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={!newGroupName.trim() || selectedMemberIds.size < 1 || creatingGroup}
                  className="min-h-[42px] px-5 rounded-xl bg-[#0066D6] text-white text-sm font-semibold hover:bg-[#0055B8] disabled:opacity-45 cursor-pointer"
                >
                  {creatingGroup ? 'Đang tạo...' : 'Tạo nhóm'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Group Members & Settings Modal */}
      {groupInfoOpen && activeGroup && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Thông tin nhóm chat"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 space-y-4 border border-slate-200 dark:border-slate-700 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              {editingGroupName ? (
                <form
                  onSubmit={handleRenameGroup}
                  className="flex-1 flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    value={groupNameDraft}
                    onChange={(e) => setGroupNameDraft(e.target.value.slice(0, 80))}
                    maxLength={80}
                    autoFocus
                    className="flex-1 min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-semibold text-slate-900 dark:text-slate-100 focus:border-[#0066D6] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!groupNameDraft.trim() || groupActionBusy}
                    className="min-h-[38px] px-3 rounded-xl bg-[#0066D6] text-white text-xs font-semibold cursor-pointer disabled:opacity-45"
                  >
                    Lưu
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingGroupName(false)}
                    className="min-h-[38px] px-2.5 rounded-xl text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Hủy
                  </button>
                </form>
              ) : (
                <div className="flex items-center gap-2 min-w-0">
                  <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100 truncate">
                    {activeGroup.name} · {activeGroup.memberIds.length} thành viên
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setGroupNameDraft(activeGroup.name);
                      setEditingGroupName(true);
                    }}
                    aria-label="Đổi tên nhóm"
                    title="Đổi tên nhóm"
                    className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-[#0066D6] flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setEditingGroupName(false);
                  setGroupInfoOpen(false);
                }}
                aria-label="Đóng"
                className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="max-h-56 overflow-y-auto space-y-2">
              {activeGroup.memberIds.map((mUid) => (
                <div
                  key={mUid}
                  className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar
                      src={activeGroup.memberAvatars[mUid] || ''}
                      name={activeGroup.memberNames[mUid] || 'Thành viên'}
                      size="sm"
                    />
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {activeGroup.memberNames[mUid] || 'Thành viên'}
                    </span>
                  </div>
                  {mUid === activeGroup.creatorId && (
                    <span className="text-[11px] font-semibold text-[#0066D6] dark:text-sky-400 shrink-0">
                      Trưởng nhóm
                    </span>
                  )}
                </div>
              ))}
            </div>

            {otherPeople.some((p) => !activeGroup.memberIds.includes(p.uid)) && (
              <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <select
                  value={addMemberUid}
                  onChange={(e) => setAddMemberUid(e.target.value)}
                  className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs text-slate-800 dark:text-slate-200"
                >
                  <option value="">Chọn thành viên thêm vào nhóm...</option>
                  {otherPeople
                    .filter((p) => !activeGroup.memberIds.includes(p.uid))
                    .map((p) => (
                      <option key={p.uid} value={p.uid}>
                        {p.displayName}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!addMemberUid || groupActionBusy}
                  onClick={handleAddGroupMember}
                  className="min-h-[40px] px-3 rounded-xl bg-[#0066D6] hover:bg-[#0055B8] text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-45 cursor-pointer shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Thêm</span>
                </button>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center">
              <button
                type="button"
                disabled={groupActionBusy}
                onClick={handleLeaveGroup}
                className="min-h-[40px] px-3.5 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                <span>Rời nhóm</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingGroupName(false);
                  setGroupInfoOpen(false);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Forward Message Modal */}
      {forwardSource && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Chuyển tiếp tin nhắn"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 space-y-4 border border-slate-200 dark:border-slate-700 shadow-xl max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between shrink-0">
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Forward className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                <span>Chuyển tiếp tin nhắn</span>
              </h3>
              <button
                type="button"
                onClick={() => setForwardSource(null)}
                aria-label="Đóng"
                className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs text-slate-600 dark:text-slate-300 truncate shrink-0">
              {getMessagePreviewText(forwardSource)}
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {groupChats.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 px-1">
                    Nhóm trò chuyện
                  </div>
                  {groupChats.map((g) => (
                    <div
                      key={g.id}
                      className="flex items-center justify-between gap-2.5 p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-[#0066D6]/12 dark:bg-sky-500/20 text-[#0066D6] dark:text-sky-400 flex items-center justify-center shrink-0">
                          <Users className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {g.name}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(forwardingId)}
                        onClick={() => handleForwardToGroup(g)}
                        className="min-h-[36px] px-3 rounded-xl bg-[#0066D6] hover:bg-[#0055B8] text-white text-xs font-semibold disabled:opacity-45 cursor-pointer shrink-0"
                      >
                        {forwardingId === `g_${g.id}` ? 'Đang gửi...' : 'Gửi'}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {otherPeople.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 px-1">
                    Thành viên
                  </div>
                  {otherPeople.map((person) => (
                    <div
                      key={person.uid}
                      className="flex items-center justify-between gap-2.5 p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar
                          src={person.avatarUrl}
                          name={person.displayName}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {person.displayName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            @{person.handle}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(forwardingId)}
                        onClick={() => handleForwardToPerson(person)}
                        className="min-h-[36px] px-3 rounded-xl bg-[#0066D6] hover:bg-[#0055B8] text-white text-xs font-semibold disabled:opacity-45 cursor-pointer shrink-0"
                      >
                        {forwardingId === `u_${person.uid}` ? 'Đang gửi...' : 'Gửi'}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {groupChats.length === 0 && otherPeople.length === 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-6">
                  Chưa có người nhận nào khác để chuyển tiếp.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Shared Media & Voice Gallery Modal */}
      {sharedMediaOpen && (activeTarget || activeGroup) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Kho ảnh và tin nhắn thoại"
          onClick={() => setSharedMediaOpen(false)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full max-h-[82vh] flex flex-col border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <FolderOpen className="w-4 h-4 text-[#0066D6] dark:text-sky-400 shrink-0" aria-hidden="true" />
                <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100 truncate">
                  Kho ảnh &amp; thoại
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSharedMediaOpen(false)}
                aria-label="Đóng kho ảnh và thoại"
                className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="px-5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1.5 shrink-0">
              {(
                [
                  { id: 'all', label: 'Tất cả' },
                  { id: 'image', label: 'Hình ảnh' },
                  { id: 'audio', label: 'Tin nhắn thoại' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSharedMediaFilter(tab.id)}
                  className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold cursor-pointer ${
                    sharedMediaFilter === tab.id
                      ? 'bg-[#0066D6] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="p-4 overflow-y-auto flex-1 space-y-3">
              {sharedMediaItems.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Chưa có hình ảnh hoặc tin nhắn thoại nào được chia sẻ trong đoạn chat này.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {sharedMediaItems.map((item) => {
                    if (item.imageUrl) {
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setLightboxSrc(item.imageUrl!)}
                          className="group relative aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 cursor-pointer"
                        >
                          <ResolvedImage
                            src={item.imageUrl}
                            alt={`Ảnh từ ${item.senderName}`}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                          <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 py-1 text-[10px] text-white truncate text-left">
                            {item.senderName}
                          </span>
                        </button>
                      );
                    }
                    return (
                      <div
                        key={item.id}
                        className="col-span-2 sm:col-span-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            {item.senderName}
                          </span>
                          <span>{formatTimeAgo(item.createdAt)}</span>
                        </div>
                        <ResolvedAudio src={item.audioUrl!} isMine={false} />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Image Lightbox Modal */}
      {lightboxSrc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xem ảnh kích thước đầy đủ"
          onClick={() => setLightboxSrc(null)}
          className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxSrc(null)}
            aria-label="Đóng xem ảnh"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-4xl max-h-[85vh] flex items-center justify-center"
          >
            <ResolvedImage
              src={lightboxSrc}
              alt="Ảnh phóng to"
              className="max-w-full max-h-[85vh] rounded-2xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
