import React, { useState } from 'react';
import {
  deleteDoc,
  doc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  CheckCircle2,
  History,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  APP_OPERATOR,
  AdminRecord,
  AuditLogEntry,
  ContentReport,
  formatTimeAgo,
  getPostImages,
  Post,
  PublicProfile,
  Story,
} from '../types/social';
import { deleteMediaByRefs } from '../utils/mediaUpload';
import { Avatar } from './Avatar';

interface OperatorPanelViewProps {
  currentUser: PublicProfile;
  profiles: PublicProfile[];
  posts: Post[];
  stories: Story[];
  reports: ContentReport[];
  admins: AdminRecord[];
  auditLogs?: AuditLogEntry[];
  onSelectProfile: (uid: string) => void;
}

export function OperatorPanelView({
  currentUser,
  profiles,
  posts,
  stories,
  reports,
  admins,
  auditLogs = [],
  onSelectProfile,
}: OperatorPanelViewProps) {
  const [subTab, setSubTab] = useState<'reports' | 'content' | 'team' | 'audit'>(
    'reports'
  );
  const [busyId, setBusyId] = useState<string | null>(null);

  const pendingReports = reports.filter((r) => r.status === 'pending');

  const recordAuditLog = async (
    action: string,
    targetType: AuditLogEntry['targetType'],
    targetId: string,
    summary: string
  ) => {
    const logId = `log_${Date.now()}_${currentUser.uid.slice(0, 5)}`;
    try {
      await setDoc(doc(db, 'auditLogs', logId), {
        actorId: currentUser.uid,
        actorName: currentUser.displayName.slice(0, 80),
        action: action.slice(0, 64),
        targetType,
        targetId: targetId.slice(0, 128),
        summary: summary.slice(0, 240),
        createdAt: serverTimestamp(),
      });
    } catch {
      // Ignore silent audit failure so moderation action completes cleanly
    }
  };

  const handleResolveAndDeletePost = async (report: ContentReport) => {
    if (busyId) return;
    setBusyId(report.id);
    const isUserReport = report.targetType === 'user';
    try {
      const batch = writeBatch(db);
      const targetPost = isUserReport
        ? undefined
        : posts.find((p) => p.id === report.postId);
      if (targetPost) {
        batch.delete(doc(db, 'posts', report.postId));
        const authorExists = profiles.some((p) => p.uid === report.postAuthorId);
        if (authorExists) {
          batch.update(doc(db, 'publicProfiles', report.postAuthorId), {
            postsCount: increment(-1),
            updatedAt: serverTimestamp(),
          });
        }
      }
      batch.update(doc(db, 'reports', report.id), {
        status: 'resolved',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      if (targetPost) {
        await deleteMediaByRefs(getPostImages(targetPost));
      }
      await recordAuditLog(
        isUserReport ? 'resolve_user_report' : 'remove_reported_post',
        isUserReport ? 'user' : 'post',
        isUserReport ? report.postAuthorId : report.postId,
        isUserReport
          ? `Đã xử lý báo cáo tài khoản ${report.postAuthorName}: ${report.reason}`
          : `Đã gỡ bài viết của ${report.postAuthorName}: ${report.reason}`
      );
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `reports/${report.id}`
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDismissReport = async (reportId: string) => {
    if (busyId) return;
    setBusyId(reportId);
    try {
      await updateDoc(doc(db, 'reports', reportId), {
        status: 'dismissed',
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog(
        'dismiss_report',
        'report',
        reportId,
        'Đã bỏ qua báo cáo vi phạm'
      );
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `reports/${reportId}`
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleModeratorDeletePost = async (post: Post) => {
    if (busyId) return;
    setBusyId(post.id);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'posts', post.id));
      const authorExists = profiles.some((p) => p.uid === post.authorId);
      if (authorExists) {
        batch.update(doc(db, 'publicProfiles', post.authorId), {
          postsCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      await deleteMediaByRefs(getPostImages(post));
      await recordAuditLog(
        'moderator_delete_post',
        'post',
        post.id,
        `Gỡ bài viết của ${post.authorName}`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `posts/${post.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleModeratorDeleteStory = async (story: Story) => {
    if (busyId) return;
    setBusyId(story.id);
    try {
      await deleteDoc(doc(db, 'stories', story.id));
      await deleteMediaByRefs([story.imageUrl]);
      await recordAuditLog(
        'moderator_delete_story',
        'story',
        story.id,
        `Gỡ khoảnh khắc của ${story.authorName}`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `stories/${story.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleGrantModerator = async (person: PublicProfile) => {
    if (busyId) return;
    setBusyId(person.uid);
    try {
      await setDoc(doc(db, 'admins', person.uid), {
        uid: person.uid,
        displayName: person.displayName.slice(0, 80),
        role: 'moderator',
        assignedBy: currentUser.uid,
        createdAt: serverTimestamp(),
      });
      await recordAuditLog(
        'grant_moderator',
        'admin',
        person.uid,
        `Cấp quyền kiểm duyệt viên cho ${person.displayName}`
      );
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `admins/${person.uid}`
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeModerator = async (adminUid: string) => {
    if (busyId || adminUid === currentUser.uid) return;
    setBusyId(adminUid);
    try {
      await deleteDoc(doc(db, 'admins', adminUid));
      await recordAuditLog(
        'revoke_moderator',
        'admin',
        adminUid,
        `Thu hồi quyền kiểm duyệt viên (${adminUid})`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `admins/${adminUid}`);
    } finally {
      setBusyId(null);
    }
  };

  const adminUidSet = new Set(admins.map((a) => a.uid));

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#0066D6]/10 dark:bg-sky-500/20 text-[#0066D6] dark:text-sky-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-6 h-6" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                Trung tâm điều hành SocialApp
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
                {APP_OPERATOR.role}:{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {APP_OPERATOR.name}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setSubTab('reports')}
              className={`flex-1 sm:flex-initial min-h-[38px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                subTab === 'reports'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Báo cáo ({pendingReports.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('content')}
              className={`flex-1 sm:flex-initial min-h-[38px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                subTab === 'content'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Kiểm duyệt
            </button>
            <button
              type="button"
              onClick={() => setSubTab('team')}
              className={`flex-1 sm:flex-initial min-h-[38px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                subTab === 'team'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Đội ngũ
            </button>
            <button
              type="button"
              onClick={() => setSubTab('audit')}
              className={`flex-1 sm:flex-initial min-h-[38px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                subTab === 'audit'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Nhật ký ({auditLogs.length})
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
          <div>
            <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {profiles.length}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Thành viên
            </div>
          </div>
          <div>
            <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {posts.length}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Bài viết
            </div>
          </div>
          <div>
            <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {stories.length}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Khoảnh khắc
            </div>
          </div>
          <div>
            <div className="text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
              {pendingReports.length}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Báo cáo chờ xử lý
            </div>
          </div>
        </div>
      </div>

      {/* Reports Tab */}
      {subTab === 'reports' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800">
            <h2 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
              Báo cáo nội dung từ cộng đồng
            </h2>
          </div>

          {reports.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-400">
              Chưa có báo cáo vi phạm nào cần xử lý.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {reports.map((rep) => {
                const isUserReport = rep.targetType === 'user';
                return (
                <li
                  key={rep.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {rep.reporterName}
                      </span>
                      <span>
                        {isUserReport ? 'báo cáo tài khoản' : 'báo cáo bài của'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectProfile(rep.postAuthorId)}
                        className="font-semibold text-slate-900 dark:text-slate-100 hover:text-[#0066D6] dark:hover:text-sky-400 cursor-pointer"
                      >
                        {rep.postAuthorName}
                      </button>
                      <span aria-hidden="true">·</span>
                      <span>{formatTimeAgo(rep.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          rep.status === 'pending'
                            ? 'text-amber-700 dark:text-amber-400 font-semibold'
                            : rep.status === 'resolved'
                              ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                              : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {rep.status === 'pending'
                          ? 'Chờ xử lý'
                          : rep.status === 'resolved'
                            ? isUserReport
                              ? 'Đã xử lý'
                              : 'Đã gỡ bài'
                            : 'Đã bỏ qua'}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-rose-700 dark:text-rose-400">
                      Lý do: {rep.reason}
                    </p>
                    {rep.postPreview && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                        “{rep.postPreview}”
                      </p>
                    )}
                  </div>

                  {rep.status === 'pending' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === rep.id}
                        onClick={() => handleResolveAndDeletePost(rep)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        <span>{isUserReport ? 'Xác nhận xử lý' : 'Gỡ bài & Đóng'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === rep.id}
                        onClick={() => handleDismissReport(rep.id)}
                        className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <XCircle className="w-4 h-4" aria-hidden="true" />
                        <span>Bỏ qua</span>
                      </button>
                    </div>
                  )}
                </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Content Moderation Tab */}
      {subTab === 'content' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800">
              <h2 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                Kiểm duyệt bài viết ({posts.length})
              </h2>
            </div>
            {posts.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Chưa có bài viết nào.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {posts.map((post) => (
                  <li
                    key={post.id}
                    className="p-4 flex items-start justify-between gap-4"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <button
                          type="button"
                          onClick={() => onSelectProfile(post.authorId)}
                          className="font-semibold text-slate-900 dark:text-slate-100 hover:text-[#0066D6] dark:hover:text-sky-400 cursor-pointer"
                        >
                          {post.authorName}
                        </button>
                        <span aria-hidden="true">·</span>
                        <span>{post.topic}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatTimeAgo(post.createdAt)}</span>
                      </div>
                      <p className="text-sm text-slate-800 dark:text-slate-200 line-clamp-2">
                        {post.text}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={busyId === post.id}
                      onClick={() => handleModeratorDeletePost(post)}
                      className="min-h-[40px] px-3 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                      <span>Gỡ bài</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800">
              <h2 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                Kiểm duyệt khoảnh khắc ({stories.length})
              </h2>
            </div>
            {stories.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Chưa có khoảnh khắc nào.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {stories.map((st) => (
                  <li
                    key={st.id}
                    className="p-4 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {st.authorName} ·{' '}
                        <span className="font-normal text-slate-500 dark:text-slate-400">
                          {formatTimeAgo(st.createdAt)}
                        </span>
                      </div>
                      <p className="text-sm text-slate-700 dark:text-slate-300 truncate mt-0.5">
                        {st.text}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === st.id}
                      onClick={() => handleModeratorDeleteStory(st)}
                      className="min-h-[40px] px-3 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                      <span>Gỡ tin</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Team Tab */}
      {subTab === 'team' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 space-y-1">
            <h2 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
              Ban điều hành &amp; Phân quyền kiểm duyệt
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Người điều hành chính: <strong>{APP_OPERATOR.name}</strong> ({APP_OPERATOR.email})
            </p>
          </div>

          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {profiles.map((person) => {
              const isPrimary =
                person.uid === currentUser.uid &&
                admins.some(
                  (a) => a.uid === person.uid && a.role === 'operator'
                );
              const isMod = adminUidSet.has(person.uid);

              return (
                <li
                  key={person.uid}
                  className="p-4 flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      src={person.avatarUrl}
                      name={person.displayName}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                        {person.displayName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        @{person.handle} ·{' '}
                        {isPrimary
                          ? 'Người điều hành chính'
                          : isMod
                            ? 'Kiểm duyệt viên'
                            : 'Thành viên'}
                      </div>
                    </div>
                  </div>

                  {person.uid !== currentUser.uid && (
                    <div>
                      {isMod ? (
                        <button
                          type="button"
                          disabled={busyId === person.uid}
                          onClick={() => handleRevokeModerator(person.uid)}
                          className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 dark:hover:text-rose-400 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Shield className="w-4 h-4" aria-hidden="true" />
                          <span>Thu hồi quyền</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === person.uid}
                          onClick={() => handleGrantModerator(person)}
                          className="min-h-[40px] px-3.5 rounded-xl bg-[#0066D6] hover:bg-[#0055B8] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <UserPlus className="w-4 h-4" aria-hidden="true" />
                          <span>Cấp quyền điều hành</span>
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Audit Log Tab */}
      {subTab === 'audit' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
            <History className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
            <h2 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
              Nhật ký kiểm duyệt (bất biến)
            </h2>
          </div>
          {auditLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Chưa có thao tác kiểm duyệt nào được ghi nhận.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {auditLogs.map((log) => (
                <li
                  key={log.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {log.actorName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[11px] text-[#0066D6] dark:text-sky-400">
                        {log.action}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatTimeAgo(log.createdAt)}</span>
                    </div>
                    <p className="text-sm text-slate-800 dark:text-slate-200 break-words">
                      {log.summary}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
