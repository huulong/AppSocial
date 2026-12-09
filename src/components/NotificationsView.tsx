import React from 'react';
import { doc, updateDoc, writeBatch } from 'firebase/firestore';
import {
  AtSign,
  Bell,
  CheckCheck,
  CornerDownRight,
  Heart,
  MessageCircle,
  PhoneMissed,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { formatTimeAgo, NotificationItem } from '../types/social';
import { Avatar } from './Avatar';

interface NotificationsViewProps {
  uid: string;
  notifications: NotificationItem[];
  onNavigateProfile: (actorId: string) => void;
  onNavigateExplore: () => void;
  onNavigateFeed: (postId?: string) => void;
  onNavigateChat?: (actorId: string, actorName: string, actorAvatar: string) => void;
}

export function NotificationsView({
  uid,
  notifications,
  onNavigateProfile,
  onNavigateExplore,
  onNavigateFeed,
  onNavigateChat,
}: NotificationsViewProps) {
  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleMarkRead = async (notif: NotificationItem) => {
    if (!notif.read) {
      try {
        await updateDoc(doc(db, 'users', uid, 'notifications', notif.id), {
          read: true,
        });
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `users/${uid}/notifications/${notif.id}`
        );
      }
    }

    if (notif.type === 'missed_call' && onNavigateChat) {
      onNavigateChat(notif.actorId, notif.actorName, notif.actorAvatar);
    } else if (notif.type === 'friend_request') {
      onNavigateExplore();
    } else if (notif.type === 'follow' || notif.type === 'friend_accept') {
      onNavigateProfile(notif.actorId);
    } else {
      onNavigateFeed(notif.postId || undefined);
    }
  };

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    try {
      const batch = writeBatch(db);
      unread.forEach((n) => {
        batch.update(doc(db, 'users', uid, 'notifications', n.id), {
          read: true,
        });
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `users/${uid}/notifications`
      );
    }
  };

  const renderActionLabel = (n: NotificationItem) => {
    switch (n.type) {
      case 'like':
        return 'đã bày tỏ cảm xúc với bài viết của bạn';
      case 'comment':
        return 'đã bình luận về bài viết của bạn';
      case 'reply':
        return 'đã trả lời bình luận của bạn';
      case 'mention':
        return 'đã nhắc đến bạn trong một nội dung';
      case 'friend_request':
        return 'đã gửi cho bạn lời mời kết bạn';
      case 'friend_accept':
        return 'đã chấp nhận lời mời kết bạn';
      case 'missed_call':
        return 'đã gọi cho bạn nhưng bạn chưa bắt máy';
      default:
        return 'đã bắt đầu theo dõi bạn';
    }
  };

  const renderIcon = (type: NotificationItem['type']) => {
    if (type === 'like') {
      return <Heart className="w-4 h-4 text-rose-500" aria-hidden="true" />;
    }
    if (type === 'comment') {
      return (
        <MessageCircle className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
      );
    }
    if (type === 'reply') {
      return (
        <CornerDownRight className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
      );
    }
    if (type === 'mention') {
      return <AtSign className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />;
    }
    if (type === 'missed_call') {
      return <PhoneMissed className="w-4 h-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />;
    }
    if (type === 'friend_accept') {
      return (
        <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
      );
    }
    return <UserPlus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />;
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
      <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Thông báo
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {unreadCount > 0
              ? `${unreadCount} thông báo chưa đọc`
              : 'Bạn đã xem tất cả thông báo'}
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={handleMarkAllRead}
            className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <CheckCheck className="w-4 h-4" aria-hidden="true" />
            <span>Đánh dấu đã đọc</span>
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="p-12 text-center space-y-2">
          <Bell className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" aria-hidden="true" />
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Chưa có thông báo mới nào.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {notifications.map((notif) => (
            <li key={notif.id}>
              <button
                type="button"
                onClick={() => handleMarkRead(notif)}
                className={`w-full p-4 flex items-start gap-3.5 text-left transition-colors cursor-pointer ${
                  notif.read
                    ? 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    : 'bg-[#0066D6]/5 dark:bg-sky-500/10 hover:bg-[#0066D6]/10 dark:hover:bg-sky-500/15'
                }`}
              >
                <Avatar
                  src={notif.actorAvatar}
                  name={notif.actorName}
                  size="md"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-slate-800 dark:text-slate-200 leading-snug">
                    <strong className="font-semibold text-slate-900 dark:text-slate-100">
                      {notif.actorName}
                    </strong>{' '}
                    {renderActionLabel(notif)}
                  </p>
                  {notif.preview && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-1">
                      “{notif.preview}”
                    </p>
                  )}
                  <div className="flex items-center gap-2 mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    {renderIcon(notif.type)}
                    <span>{formatTimeAgo(notif.createdAt)}</span>
                  </div>
                </div>
                {!notif.read && (
                  <span className="text-xs font-semibold text-[#0066D6] dark:text-sky-400 shrink-0">
                    Mới
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
