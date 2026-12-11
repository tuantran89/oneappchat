import React, { useState } from 'react';
import { Plus, Send, Trash2, X, Zap } from 'lucide-react';
import { useAppStore } from '../stores/useAppStore';

/**
 * Floating Esc- and outside-click-dismissible panel (`z-40`) for managing and
 * 1-click inserting canned Quick Snippets into the active WebContentsView.
 */
export function SnippetsDrawer(): React.ReactElement {
  const snippets = useAppStore((s) => s.config.snippets);
  const closeDrawer = useAppStore((s) => s.closeDrawer);
  const addSnippet = useAppStore((s) => s.addSnippet);
  const deleteSnippet = useAppStore((s) => s.deleteSnippet);
  const insertSnippet = useAppStore((s) => s.insertSnippet);

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');

  const handleAdd = (event: React.FormEvent): void => {
    event.preventDefault();
    if (!title.trim() || !content.trim()) {
      return;
    }
    addSnippet(title, content);
    setTitle('');
    setContent('');
  };

  return (
    <>
      <button
        type="button"
        aria-label="Đóng bảng tin nhắn mẫu"
        onClick={closeDrawer}
        className="fixed inset-0 z-30 cursor-default bg-transparent"
      />
      <aside
        className="fixed bottom-8 right-3 top-[80px] z-40 flex w-[310px] flex-col overflow-hidden
          rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700
          dark:bg-slate-900"
        aria-label="Tin nhắn mẫu"
        data-testid="drawer-snippets"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2.5 dark:border-slate-800">
          <div className="flex items-center gap-1.5">
            <Zap className="h-4 w-4 text-amber-500" />
            <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              Tin nhắn mẫu
            </h2>
          </div>
          <button
            type="button"
            onClick={closeDrawer}
            aria-label="Đóng tin nhắn mẫu"
            className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Add Snippet Form */}
        <form
          onSubmit={handleAdd}
          className="space-y-2 border-b border-slate-200 p-2.5 text-xs dark:border-slate-800"
        >
          <input
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Tiêu đề mẫu (vd: Đang họp, gửi lại sau)"
            aria-label="Tiêu đề mẫu"
            data-testid="input-snippet-title"
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs
              focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
          />
          <textarea
            rows={2}
            value={content}
            onChange={(event) => setContent(event.target.value)}
            placeholder="Nội dung tin nhắn để chèn nhanh..."
            aria-label="Nội dung mẫu"
            data-testid="input-snippet-content"
            className="w-full resize-none rounded-lg border border-slate-300 bg-white px-2.5 py-1.5
              text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700
              dark:bg-slate-950"
          />
          <button
            type="submit"
            data-testid="btn-add-snippet"
            className="flex w-full items-center justify-center gap-1 rounded-lg bg-blue-600 px-3
              py-1.5 text-xs font-semibold text-white transition hover:bg-blue-500"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Thêm mẫu tin nhắn</span>
          </button>
        </form>

        {/* Snippets List */}
        <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
          {snippets.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Lưu các câu trả lời hay dùng tại đây để chèn chỉ với 1 lần nhấn.
            </div>
          ) : (
            snippets.map((snippet) => (
              <div
                key={snippet.id}
                data-testid={`snippet-item-${snippet.id}`}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-xs
                  dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-slate-800 dark:text-slate-100">
                    {snippet.title}
                  </p>
                  <button
                    type="button"
                    onClick={() => deleteSnippet(snippet.id)}
                    aria-label={`Xóa mẫu ${snippet.title}`}
                    className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-rose-500
                      dark:hover:bg-slate-800"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-[11px] text-slate-600 dark:text-slate-300">
                  {snippet.content}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    insertSnippet(snippet.content);
                    closeDrawer();
                  }}
                  data-testid={`btn-insert-snippet-${snippet.id}`}
                  className="mt-2 inline-flex items-center gap-1 rounded-md bg-blue-600/15 px-2.5
                    py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-600/25
                    dark:text-blue-300"
                >
                  <Send className="h-3 w-3" />
                  <span>Chèn vào chat</span>
                </button>
              </div>
            ))
          )}
        </div>
      </aside>
    </>
  );
}
