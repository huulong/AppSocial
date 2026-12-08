import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Check,
  CheckCheck,
  MessageSquare,
  Phone,
  Send,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CallMode,
  Conversation,
  DirectMessage,
  formatTimeAgo,
  PublicProfile,
} from '../types/social';
import {
  isSoundEnabled,
  setSoundEnabled,
  unlockAudio,
} from '../utils/soundEffects';
import { Avatar } from './Avatar';

interface MessagesViewProps {
  currentUser: PublicProfile;
  profiles: PublicProfile[];
  conversations: Conversation[];
  initialTargetUser?: PublicProfile | null;
  onActiveConvChange?: (convId: string | null) => void;
  onStartCall: (target: PublicProfile, mode: CallMode) => void;
}

export function getConversationId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

export function MessagesView({
  currentUser,
  profiles,
  conversations,
  initialTargetUser,
  onActiveConvChange,
  onStartCall,
}: MessagesViewProps) {
  const [activeConvId, setActiveConvId] = useState<string | null>(
    initialTargetUser
      ? getConversationId(currentUser.uid, initialTargetUser.uid)
      : null
  );
  const [activeTarget, setActiveTarget] = useState<PublicProfile | null>(
    initialTargetUser || null
  );
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const seenMarkedKeyRef = useRef<string>('');

  // Notify parent of active conversation id
  useEffect(() => {
    onActiveConvChange?.(activeConvId);
    return () => onActiveConvChange?.(null);
  }, [activeConvId, onActiveConvChange]);

  // Sync if user jumped from Explore/Profile/Toast "Nhắn tin"
  useEffect(() => {
    if (initialTargetUser) {
      setActiveTarget(initialTargetUser);
      setActiveConvId(
        getConversationId(currentUser.uid, initialTargetUser.uid)
      );
    }
  }, [initialTargetUser, currentUser.uid]);

  // Listen to messages in active conversation if it already exists
  const existingConv = useMemo(
    () => conversations.find((c) => c.id === activeConvId) || null,
    [conversations, activeConvId]
  );

  useEffect(() => {
    if (!activeConvId || !existingConv) {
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
  }, [activeConvId, existingConv]);

  // Mark active conversation as "seen" when viewing incoming messages
  useEffect(() => {
    if (!existingConv || !existingConv.updatedAt) return;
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
  }, [existingConv, currentUser.uid]);

  const otherPeople = useMemo(
    () => profiles.filter((p) => p.uid !== currentUser.uid),
    [profiles, currentUser.uid]
  );

  const selectConversation = (conv: Conversation) => {
    unlockAudio();
    setActiveConvId(conv.id);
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

  const selectPerson = (person: PublicProfile) => {
    unlockAudio();
    setActiveTarget(person);
    setActiveConvId(getConversationId(currentUser.uid, person.uid));
  };

  const toggleSoundPref = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) unlockAudio();
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId || !activeTarget) return;
    const trimmed = text.trim().slice(0, 1000);
    if (!trimmed || sending) return;

    unlockAudio();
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
          lastMessage: trimmed.slice(0, 500),
          lastSenderId: currentUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(convRef, {
          lastMessage: trimmed.slice(0, 500),
          lastSenderId: currentUser.uid,
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(msgRef, {
        senderId: currentUser.uid,
        senderName: currentUser.displayName.slice(0, 80),
        text: trimmed,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setText('');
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

  // Compute delivery/seen timestamps of the peer for the active conversation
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

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[560px]">
      {/* Left Conversation & Member List */}
      <div className="md:col-span-5 lg:col-span-4 border-b md:border-b-0 md:border-r border-slate-200 flex flex-col">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-2">
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900">
              Tin nhắn
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Trò chuyện trực tiếp 1-1 riêng tư
            </p>
          </div>
          <button
            type="button"
            onClick={toggleSoundPref}
            aria-label={soundOn ? 'Tắt âm báo tin nhắn' : 'Bật âm báo tin nhắn'}
            title={soundOn ? 'Đang bật âm thanh thông báo' : 'Đang tắt âm thanh thông báo'}
            className={`min-h-[38px] min-w-[38px] rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
              soundOn
                ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
                : 'border-slate-200 bg-slate-100 text-slate-400'
            }`}
          >
            {soundOn ? (
              <Volume2 className="w-4 h-4 text-[#0066D6]" aria-hidden="true" />
            ) : (
              <VolumeX className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {conversations.map((conv) => {
            const isA = conv.participantAId === currentUser.uid;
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
            const selected = conv.id === activeConvId;

            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => selectConversation(conv)}
                className={`w-full p-3.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                  selected
                    ? 'bg-[#0066D6]/8'
                    : isUnread
                      ? 'bg-[#0066D6]/[0.03] hover:bg-slate-50'
                      : 'hover:bg-slate-50'
                }`}
              >
                <div className="relative shrink-0">
                  <Avatar src={otherAvatar} name={otherName} size="md" />
                  {isUnread && (
                    <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#0066D6] ring-2 ring-white" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-sm truncate ${
                        isUnread
                          ? 'font-bold text-slate-950'
                          : 'font-semibold text-slate-900'
                      }`}
                    >
                      {otherName}
                    </span>
                    <span
                      className={`text-[11px] shrink-0 ${
                        isUnread ? 'text-[#0066D6] font-semibold' : 'text-slate-400'
                      }`}
                    >
                      {formatTimeAgo(conv.updatedAt)}
                    </span>
                  </div>
                  <p
                    className={`text-xs truncate mt-0.5 ${
                      isUnread
                        ? 'text-slate-800 font-semibold'
                        : 'text-slate-500'
                    }`}
                  >
                    {conv.lastSenderId === currentUser.uid ? 'Bạn: ' : ''}
                    {conv.lastMessage}
                  </p>
                </div>
              </button>
            );
          })}

          {otherPeople.length > 0 && (
            <div className="p-3 bg-slate-50/70">
              <div className="text-xs font-semibold text-slate-500 px-1 mb-2">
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
                  .map((person) => (
                    <button
                      key={person.uid}
                      type="button"
                      onClick={() => selectPerson(person)}
                      className={`w-full min-h-[44px] px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                        activeTarget?.uid === person.uid
                          ? 'bg-white border border-slate-200'
                          : 'hover:bg-white'
                      }`}
                    >
                      <Avatar
                        src={person.avatarUrl}
                        name={person.displayName}
                        size="sm"
                      />
                      <span className="text-sm font-medium text-slate-800 truncate">
                        {person.displayName}
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          )}

          {conversations.length === 0 && otherPeople.length === 0 && (
            <div className="p-6 text-center text-xs text-slate-500">
              Chưa có cuộc trò chuyện nào. Hãy khám phá thành viên để bắt đầu nhắn tin.
            </div>
          )}
        </div>
      </div>

      {/* Right Chat Window */}
      <div className="md:col-span-7 lg:col-span-8 flex flex-col bg-slate-50/40 min-h-[420px]">
        {!activeTarget ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-500 space-y-2">
            <MessageSquare className="w-8 h-8 text-slate-300" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-700">
              Chọn một cuộc trò chuyện để bắt đầu
            </p>
            <p className="text-xs text-slate-500 max-w-xs">
              Tin nhắn được đồng bộ trực tiếp, có trạng thái Đã gửi / Đã nhận / Đã xem.
            </p>
          </div>
        ) : (
          <>
            <div className="p-4 bg-white border-b border-slate-200/80 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar
                  src={activeTarget.avatarUrl}
                  name={activeTarget.displayName}
                  size="md"
                />
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm text-slate-900 truncate">
                    {activeTarget.displayName}
                  </div>
                  <div className="text-xs text-slate-500 truncate">
                    @{activeTarget.handle}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onStartCall(activeTarget, 'audio')}
                  aria-label="Gọi thoại"
                  title="Gọi thoại"
                  className="min-h-[42px] min-w-[42px] px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 inline-flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer"
                >
                  <Phone className="w-4 h-4 text-[#0066D6]" aria-hidden="true" />
                  <span className="hidden sm:inline">Gọi thoại</span>
                </button>
                <button
                  type="button"
                  onClick={() => onStartCall(activeTarget, 'video')}
                  aria-label="Gọi video"
                  title="Gọi video"
                  className="min-h-[42px] min-w-[42px] px-3 rounded-xl bg-[#0066D6] hover:bg-[#0055B8] text-white inline-flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer"
                >
                  <Video className="w-4 h-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Video</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 max-h-[420px]">
              {messages.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  Hãy gửi lời chào đầu tiên tới {activeTarget.displayName}!
                </div>
              ) : (
                messages.map((msg) => {
                  const isMine = msg.senderId === currentUser.uid;
                  const msgMs = msg.createdAt?.toMillis?.() ?? 0;
                  const isLastMine = isMine && msg.id === lastMyMessageId;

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
                      className={`flex flex-col ${
                        isMine ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed break-words ${
                          isMine
                            ? 'bg-[#0066D6] text-white'
                            : 'bg-white border border-slate-200 text-slate-900'
                        }`}
                      >
                        {msg.text}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 px-1 flex items-center gap-1.5">
                        <span>{formatTimeAgo(msg.createdAt)}</span>
                        {isMine && (
                          <span
                            className={`inline-flex items-center gap-0.5 ${
                              receiptState === 'seen'
                                ? 'text-[#0066D6] font-medium'
                                : 'text-slate-400'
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
              <div ref={messagesEndRef} />
            </div>

            <form
              onSubmit={handleSendMessage}
              className="p-3.5 bg-white border-t border-slate-200/80 flex items-center gap-2"
            >
              <label htmlFor="dm-input" className="sr-only">
                Nhập tin nhắn
              </label>
              <input
                id="dm-input"
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, 1000))}
                placeholder={`Nhắn cho ${activeTarget.displayName}...`}
                maxLength={1000}
                className="flex-1 min-h-[44px] rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#0066D6] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!text.trim() || sending}
                className="min-h-[44px] px-4 rounded-full bg-[#0066D6] text-white text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[#0055B8] disabled:opacity-45 cursor-pointer shrink-0"
              >
                <span>Gửi</span>
                <Send className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
