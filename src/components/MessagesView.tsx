import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { MessageSquare, Phone, Send, Video } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CallMode,
  Conversation,
  DirectMessage,
  formatTimeAgo,
  PublicProfile,
} from '../types/social';
import { Avatar } from './Avatar';

interface MessagesViewProps {
  currentUser: PublicProfile;
  profiles: PublicProfile[];
  initialTargetUser?: PublicProfile | null;
  onStartCall: (target: PublicProfile, mode: CallMode) => void;
}

export function getConversationId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

export function MessagesView({
  currentUser,
  profiles,
  initialTargetUser,
  onStartCall,
}: MessagesViewProps) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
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

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Sync if user jumped from Explore/Profile "Nhắn tin"
  useEffect(() => {
    if (initialTargetUser) {
      setActiveTarget(initialTargetUser);
      setActiveConvId(
        getConversationId(currentUser.uid, initialTargetUser.uid)
      );
    }
  }, [initialTargetUser, currentUser.uid]);

  // Listen to conversations where currentUser is a participant
  useEffect(() => {
    const q = query(
      collection(db, 'conversations'),
      where('participants', 'array-contains', currentUser.uid),
      limit(30)
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: Conversation[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Conversation, 'id'>),
        }));
        list.sort((a, b) => {
          const ta = a.updatedAt?.toMillis?.() ?? 0;
          const tb = b.updatedAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setConversations(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'conversations');
      }
    );
    return unsubscribe;
  }, [currentUser.uid]);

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
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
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

  const otherPeople = useMemo(
    () => profiles.filter((p) => p.uid !== currentUser.uid),
    [profiles, currentUser.uid]
  );

  const selectConversation = (conv: Conversation) => {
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
    setActiveTarget(person);
    setActiveConvId(getConversationId(currentUser.uid, person.uid));
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId || !activeTarget) return;
    const trimmed = text.trim().slice(0, 1000);
    if (!trimmed || sending) return;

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

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[560px]">
      {/* Left Conversation & Member List */}
      <div className="md:col-span-5 lg:col-span-4 border-b md:border-b-0 md:border-r border-slate-200 flex flex-col">
        <div className="p-4 border-b border-slate-100">
          <h1 className="font-display text-lg font-bold text-slate-900">
            Tin nhắn
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Trò chuyện trực tiếp 1-1 riêng tư
          </p>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {conversations.map((conv) => {
            const isA = conv.participantAId === currentUser.uid;
            const otherName = isA ? conv.participantBName : conv.participantAName;
            const otherAvatar = isA
              ? conv.participantBAvatar
              : conv.participantAAvatar;
            const selected = conv.id === activeConvId;

            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => selectConversation(conv)}
                className={`w-full p-3.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                  selected ? 'bg-[#0066D6]/8' : 'hover:bg-slate-50'
                }`}
              >
                <Avatar src={otherAvatar} name={otherName} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-slate-900 truncate">
                      {otherName}
                    </span>
                    <span className="text-[11px] text-slate-400 shrink-0">
                      {formatTimeAgo(conv.updatedAt)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 truncate mt-0.5">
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
              Tin nhắn được đồng bộ trực tiếp và bảo mật chỉ giữa hai người tham gia.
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
                      <span className="text-[11px] text-slate-400 mt-1 px-1">
                        {formatTimeAgo(msg.createdAt)}
                      </span>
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
