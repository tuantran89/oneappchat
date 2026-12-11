import React, { useEffect } from 'react';
import {
  Columns2,
  HelpCircle,
  Keyboard,
  Paperclip,
  QrCode,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { DESKTOP_SHORTCUT_TABLE } from '@onechat/shared';
import { getActiveWorkspace, useAppStore } from '../stores/useAppStore';

/**
 * In-app Vietnamese Help, Quick Guide, Troubleshooting, and Keyboard Shortcuts modal
 * synchronized directly with `DESKTOP_SHORTCUT_TABLE` from `@onechat/shared`.
 */
export function HelpModal(): React.ReactElement {
  const config = useAppStore((s) => s.config);
  const closeModal = useAppStore((s) => s.closeModal);
  const toggleDrawer = useAppStore((s) => s.toggleDrawer);
  const reloadService = useAppStore((s) => s.reloadService);
  const resetServiceSession = useAppStore((s) => s.resetServiceSession);

  const activeWorkspace = getActiveWorkspace(config);
  const activeServiceId = activeWorkspace?.activeServiceId ?? null;

  useEffect(() => {
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        closeModal();
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [closeModal]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4
        backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Trợ giúp và Phím tắt"
      data-testid="modal-help"
    >
      <button
        type="button"
        aria-label="Đóng nền Trợ giúp"
        onClick={closeModal}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div
        className="relative z-10 flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden
          rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700
          dark:bg-slate-900"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5
            dark:border-slate-800"
        >
          <div className="flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-blue-500" />
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              Trợ giúp &amp; Bảng phím tắt OneChatApp
            </h2>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Đóng Trợ giúp"
            data-testid="btn-close-help"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto p-5 text-xs">
          {/* Quick Feature Cards */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                <span>Chỉnh sửa hoặc xóa ứng dụng</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                Nhấn nút <strong>Sửa</strong> / <strong>Xóa</strong> trên thanh công cụ phía trên
                hoặc chuột phải vào biểu tượng ứng dụng ở thanh bên trái.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <Columns2 className="h-3.5 w-3.5 text-violet-500" />
                <span>Đa tài khoản &amp; Chia khung</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                Mỗi ứng dụng có phiên đăng nhập riêng biệt. Nhấn giữ <strong>Shift + Click</strong>{' '}
                hoặc chọn bố cục trên thanh công cụ để xem 2–3 khung cùng lúc.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <Paperclip className="h-3.5 w-3.5 text-blue-500" />
                <span>Kệ tệp gửi chéo giữa các chat</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                Kéo thả tệp hoặc ảnh vào <strong>Kệ tệp</strong> để sao chép, dán nhanh hoặc gửi
                hàng loạt tới nhiều cuộc trò chuyện.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <QrCode className="h-3.5 w-3.5 text-emerald-500" />
                <span>Đồng bộ QR LAN với Android</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                Nhấn <strong>📱 Liên kết ĐT</strong> hoặc mở <strong>Kệ tệp</strong> để ghép đôi
                OneChatApp Android qua Wi-Fi nội bộ và gửi ảnh/tệp nhanh.
              </p>
            </div>
          </div>

          {/* Quick Troubleshooting Actions */}
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5">
            <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
              <RotateCcw className="h-3.5 w-3.5 text-amber-500" />
              <span>Khắc phục sự cố khung chat đang mở</span>
            </div>
            <p className="mb-2.5 text-slate-600 dark:text-slate-400">
              Nếu ứng dụng web hiển thị trang cũ hoặc lỗi trình duyệt, hãy thử Tải lại bỏ bộ nhớ đệm
              trước hoặc Đặt lại phiên đăng nhập bên dưới:
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!activeServiceId}
                onClick={() => {
                  if (activeServiceId) {
                    reloadService(activeServiceId, true);
                    closeModal();
                  }
                }}
                data-testid="btn-help-hard-reload"
                className="rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white
                  hover:bg-blue-500 disabled:opacity-40"
              >
                Tải lại bỏ cache
              </button>
              <button
                type="button"
                disabled={!activeServiceId}
                onClick={() => {
                  if (activeServiceId) {
                    resetServiceSession(activeServiceId);
                    closeModal();
                  }
                }}
                data-testid="btn-help-reset-session"
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium
                  text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700
                  dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Đặt lại phiên đăng nhập
              </button>
              <button
                type="button"
                onClick={() => {
                  closeModal();
                  toggleDrawer('shelf');
                }}
                data-testid="btn-help-open-lan-sync"
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium
                  text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200
                  dark:hover:bg-slate-800"
              >
                Mở Đồng bộ QR LAN
              </button>
            </div>
          </div>

          {/* Keyboard Shortcuts Table */}
          <div>
            <div className="mb-2 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
              <Keyboard className="h-3.5 w-3.5 text-blue-500" />
              <span>Bảng phím tắt</span>
            </div>
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              {DESKTOP_SHORTCUT_TABLE.map((item) => (
                <div
                  key={item.keys}
                  className="flex items-center justify-between gap-3 border-b border-slate-100
                    px-3 py-1.5 last:border-b-0 dark:border-slate-800/80"
                >
                  <span className="text-slate-600 dark:text-slate-300">{item.descriptionVi}</span>
                  <kbd
                    className="shrink-0 rounded border border-slate-300 bg-slate-100 px-2 py-0.5
                      font-mono text-[11px] font-semibold text-slate-800 dark:border-slate-700
                      dark:bg-slate-800 dark:text-slate-200"
                  >
                    {item.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
