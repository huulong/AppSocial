import React, { useEffect, useRef } from 'react';
import { Cookie, FileText, ShieldCheck, X } from 'lucide-react';

export type LegalTab = 'terms' | 'privacy' | 'cookies';

interface LegalModalProps {
  openTab: LegalTab | null;
  onChangeTab: (tab: LegalTab) => void;
  onClose: () => void;
}

const LEGAL_TABS: { id: LegalTab; label: string; icon: React.ReactNode }[] = [
  {
    id: 'terms',
    label: 'Điều khoản sử dụng',
    icon: <FileText className="w-4 h-4" aria-hidden="true" />,
  },
  {
    id: 'privacy',
    label: 'Chính sách bảo mật',
    icon: <ShieldCheck className="w-4 h-4" aria-hidden="true" />,
  },
  {
    id: 'cookies',
    label: 'Cookie & Lưu trữ',
    icon: <Cookie className="w-4 h-4" aria-hidden="true" />,
  },
];

export function LegalModal({
  openTab,
  onChangeTab,
  onClose,
}: LegalModalProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!openTab) return;
    closeBtnRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openTab, onClose]);

  if (!openTab) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <h2
            id="legal-modal-title"
            className="font-display font-bold text-base sm:text-lg text-slate-900 dark:text-slate-100"
          >
            Pháp lý &amp; Quyền riêng tư SocialApp
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại pháp lý"
            className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0066D6]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Danh mục tài liệu pháp lý"
          className="px-5 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800 flex flex-wrap gap-1.5 shrink-0 bg-slate-50/70 dark:bg-slate-900"
        >
          {LEGAL_TABS.map((tab) => {
            const active = openTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeTab(tab.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0066D6] text-white'
                    : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          {openTab === 'terms' && (
            <>
              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-slate-900 dark:text-slate-100">
                  1. Quy tắc cộng đồng
                </h3>
                <p>
                  Khi sử dụng SocialApp, bạn cam kết không đăng tải nội dung thù ghét, quấy rối, lừa đảo, phát tán spam hoặc vi phạm pháp luật và quyền sở hữu trí tuệ của người khác.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-slate-900 dark:text-slate-100">
                  2. Kiểm duyệt &amp; Thực thi
                </h3>
                <p>
                  Ban điều hành có quyền xem xét báo cáo vi phạm từ thành viên và gỡ bỏ bài viết, bình luận hoặc khoảnh khắc không phù hợp. Mọi thao tác kiểm duyệt đều được ghi nhận trong nhật ký hệ thống để đảm bảo minh bạch.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-slate-900 dark:text-slate-100">
                  3. Quyền sở hữu nội dung
                </h3>
                <p>
                  Bạn giữ toàn quyền đối với bài viết, hình ảnh và tin nhắn mình tạo ra, đồng thời có thể chỉnh sửa hoặc xóa nội dung bất kỳ lúc nào.
                </p>
              </section>
            </>
          )}

          {openTab === 'privacy' && (
            <>
              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-slate-900 dark:text-slate-100">
                  1. Dữ liệu chúng tôi thu thập
                </h3>
                <p>
                  SocialApp sử dụng đăng nhập Google để xác thực tài khoản. Email cá nhân được lưu riêng tư trong hồ sơ bảo mật và không hiển thị công khai trên bảng tin; chỉ tên hiển thị, ảnh đại diện và thông tin bạn chủ động cập nhật mới hiển thị cho cộng đồng.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-slate-900 dark:text-slate-100">
                  2. Chặn người dùng &amp; Kiểm soát riêng tư
                </h3>
                <p>
                  Bạn có thể chặn hoặc báo cáo bất kỳ tài khoản nào. Khi đã chặn, nội dung và tương tác từ người dùng đó sẽ bị ẩn khỏi bảng tin, danh sách khám phá và hộp thoại nhắn tin của bạn.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-slate-900 dark:text-slate-100">
                  3. Xuất dữ liệu &amp; Xóa tài khoản
                </h3>
                <p>
                  Trong mục <strong>Trang cá nhân &rarr; Quyền riêng tư &amp; Dữ liệu</strong>, bạn có thể tải xuống toàn bộ dữ liệu cá nhân dạng tệp JSON hoặc tự xóa vĩnh viễn tài khoản cùng bài viết, khoảnh khắc và tệp đính kèm của mình.
                </p>
              </section>
            </>
          )}

          {openTab === 'cookies' && (
            <>
              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-slate-900 dark:text-slate-100">
                  1. Lưu trữ thiết yếu
                </h3>
                <p>
                  SocialApp sử dụng bộ nhớ cục bộ của trình duyệt (IndexedDB / localStorage) và Service Worker cho các chức năng thiết yếu: duy trì phiên đăng nhập Firebase, lưu lựa chọn giao diện sáng/tối, âm báo tin nhắn và bộ nhớ đệm ngoại tuyến PWA.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-slate-900 dark:text-slate-100">
                  2. Không theo dõi quảng cáo bên thứ ba
                </h3>
                <p>
                  Ứng dụng không chèn cookie quảng cáo hoặc trình theo dõi hành vi bên thứ ba. Bạn có thể xóa dữ liệu trang web bất kỳ lúc nào trong cài đặt trình duyệt.
                </p>
              </section>
            </>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex justify-end shrink-0 bg-slate-50/50 dark:bg-slate-900">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-5 rounded-xl bg-[#0066D6] hover:bg-[#0055B8] text-white text-xs font-semibold cursor-pointer"
          >
            Đã hiểu
          </button>
        </div>
      </div>
    </div>
  );
}
