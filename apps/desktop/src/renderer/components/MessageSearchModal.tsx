import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, FileText, MessageSquare, Search, X, Zap } from 'lucide-react';
import type { LocalSearchEntityType, LocalSearchHit } from '@onechat/shared';
import { getBridge } from '../lib/bridge';
import { useTranslation, type TranslationKey } from '../lib/i18n';
import { normalizeSearchText } from '../lib/utils';
import { useAppStore } from '../stores/useAppStore';
import { ServiceIcon } from './ServiceIcon';

type TypeFilter = 'all' | LocalSearchEntityType;

const TYPE_FILTERS: ReadonlyArray<{ id: TypeFilter; label: TranslationKey }> = [
  { id: 'all', label: 'All' },
  { id: 'message', label: 'Messages' },
  { id: 'notification', label: 'Notifications' },
  { id: 'snippet', label: 'Snippets' },
  { id: 'shelf', label: 'Shared shelf' },
];

const SEARCH_LIMIT = 100;
const SEARCH_DEBOUNCE_MS = 180;

/**
 * Splits `text` into plain and highlighted parts wherever `query` matches, ignoring case and
 * Vietnamese diacritics (so "tin nhan" highlights "tin nhắn").
 *
 * @param text - Text to display.
 * @param query - Raw search query.
 * @returns Ordered parts with a `match` flag.
 */
export function splitHighlight(
  text: string,
  query: string,
): Array<{ text: string; match: boolean }> {
  const needle = normalizeSearchText(query.trim());
  if (!needle || !text) {
    return [{ text, match: false }];
  }
  // normalizeSearchText keeps one output char per input char for Latin text, so indexes line up.
  const haystack = normalizeSearchText(text);
  if (haystack.length !== text.length) {
    return [{ text, match: false }];
  }
  const parts: Array<{ text: string; match: boolean }> = [];
  let cursor = 0;
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    if (index > cursor) {
      parts.push({ text: text.slice(cursor, index), match: false });
    }
    parts.push({ text: text.slice(index, index + needle.length), match: true });
    cursor = index + needle.length;
    index = haystack.indexOf(needle, cursor);
  }
  if (cursor < text.length) {
    parts.push({ text: text.slice(cursor), match: false });
  }
  return parts;
}

/**
 * Formats an ISO timestamp as a short local date/time ("14:05" today, otherwise "12/03 14:05").
 *
 * @param iso - ISO timestamp.
 * @returns Short label, or '' when invalid.
 */
export function formatHitTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  if (date.toDateString() === now.toDateString()) {
    return time;
  }
  const day = `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}`;
  return `${day} ${time}`;
}

function Highlighted({ text, query }: { text: string; query: string }): React.ReactElement {
  let offset = 0;
  const nodes = splitHighlight(text, query).map((part) => {
    const start = offset;
    offset += part.text.length;
    return part.match ? (
      <mark
        key={`m${start}`}
        className="rounded bg-amber-200/80 px-0.5 text-inherit dark:bg-amber-400/30"
      >
        {part.text}
      </mark>
    ) : (
      <React.Fragment key={`t${start}`}>{part.text}</React.Fragment>
    );
  });
  return <span>{nodes}</span>;
}

/**
 * Ctrl+Shift+F global search across saved messages, notifications, snippets and shelf files of
 * every app, with type and app filters, keyword highlighting and jump-to-app.
 */
export function MessageSearchModal(): React.ReactElement {
  const t = useTranslation();
  const config = useAppStore((s) => s.config);
  const closeModal = useAppStore((s) => s.closeModal);
  const selectService = useAppStore((s) => s.selectService);
  const toggleDrawer = useAppStore((s) => s.toggleDrawer);

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [serviceFilter, setServiceFilter] = useState<string>('all');
  const [hits, setHits] = useState<LocalSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const searchAvailable = Boolean(getBridge().search);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    const bridge = getBridge();
    if (trimmed.length < 2 || !bridge.search) {
      setHits([]);
      setSearching(false);
      return undefined;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      bridge
        .search!.query(trimmed, SEARCH_LIMIT)
        .then((result) => {
          if (!cancelled) {
            setHits(result);
            setSelectedIndex(0);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setHits([]);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setSearching(false);
          }
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const servicesById = useMemo(
    () => new Map(config.services.map((svc) => [svc.id, svc])),
    [config.services],
  );

  const filtered = useMemo(
    () =>
      hits.filter(
        (hit) =>
          (typeFilter === 'all' || hit.entityType === typeFilter) &&
          (serviceFilter === 'all' || hit.serviceId === serviceFilter),
      ),
    [hits, typeFilter, serviceFilter],
  );

  const countsByType = useMemo(() => {
    const counts: Record<TypeFilter, number> = {
      all: 0,
      message: 0,
      notification: 0,
      snippet: 0,
      shelf: 0,
    };
    hits.forEach((hit) => {
      if (serviceFilter === 'all' || hit.serviceId === serviceFilter) {
        counts.all += 1;
        counts[hit.entityType] += 1;
      }
    });
    return counts;
  }, [hits, serviceFilter]);

  const safeIndex = filtered.length > 0 ? Math.min(selectedIndex, filtered.length - 1) : 0;

  const openHit = (hit: LocalSearchHit): void => {
    closeModal();
    if (hit.entityType === 'snippet') {
      toggleDrawer('snippets');
      return;
    }
    if (hit.entityType === 'shelf') {
      toggleDrawer('shelf');
      return;
    }
    if (hit.serviceId && servicesById.has(hit.serviceId)) {
      selectService(hit.serviceId, false);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal();
      return;
    }
    if (filtered.length === 0) {
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % filtered.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      openHit(filtered[safeIndex]);
    }
  };

  const renderHitIcon = (hit: LocalSearchHit): React.ReactElement => {
    const service = hit.serviceId ? servicesById.get(hit.serviceId) : undefined;
    if (service) {
      return <ServiceIcon service={service} className="h-7 w-7 rounded-lg text-[9px]" />;
    }
    const iconClass = 'h-4 w-4';
    let icon = <MessageSquare className={`${iconClass} text-sky-500`} />;
    if (hit.entityType === 'notification')
      icon = <Bell className={`${iconClass} text-amber-500`} />;
    if (hit.entityType === 'snippet') icon = <Zap className={`${iconClass} text-amber-500`} />;
    if (hit.entityType === 'shelf') icon = <FileText className={`${iconClass} text-blue-500`} />;
    return (
      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800">
        {icon}
      </span>
    );
  };

  let body: React.ReactNode;
  if (!searchAvailable) {
    body = (
      <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
        {t('Message search is not available in this build.')}
      </p>
    );
  } else if (query.trim().length < 2) {
    body = (
      <div className="space-y-1 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
        <p>{t('Type at least 2 characters to search every app.')}</p>
        <p className="text-[11px] text-slate-400 dark:text-slate-500">
          {t('Searches saved messages, notifications, snippets and shared files on this computer.')}
        </p>
      </div>
    );
  } else if (filtered.length === 0) {
    body = (
      <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
        {searching ? t('Searching...') : t('No messages found.')}
      </p>
    );
  } else {
    body = filtered.map((hit, idx) => {
      const isSelected = idx === safeIndex;
      return (
        <button
          key={`${hit.entityType}:${hit.entityId}`}
          type="button"
          onClick={() => openHit(hit)}
          onMouseEnter={() => setSelectedIndex(idx)}
          data-testid={`message-search-hit-${hit.entityType}-${hit.entityId}`}
          className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left text-xs transition ${
            isSelected
              ? 'bg-blue-600/10 text-slate-900 dark:bg-blue-500/20 dark:text-slate-50'
              : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
          }`}
        >
          {renderHitIcon(hit)}
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-2">
              <span className="truncate font-semibold">
                <Highlighted text={hit.title} query={query} />
              </span>
              <span className="shrink-0 text-[10px] text-slate-400 dark:text-slate-500">
                {formatHitTime(hit.timestamp)}
              </span>
            </span>
            <span className="line-clamp-2 block text-[11px] text-slate-600 dark:text-slate-400">
              <Highlighted text={hit.preview} query={query} />
            </span>
            <span className="mt-0.5 block truncate text-[10px] text-slate-400 dark:text-slate-500">
              {hit.sourceLabel}
            </span>
          </span>
        </button>
      );
    });
  }

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-start justify-center
        bg-slate-950/60 pt-14 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t('Search messages')}
      data-testid="modal-message-search"
    >
      <button
        type="button"
        aria-label={t('Close message search')}
        onClick={closeModal}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div
        className="animate-modal-in relative z-10 flex max-h-[75vh] w-full max-w-2xl flex-col
          overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl
          dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t('Search messages in every app...')}
            aria-label={t('Search messages')}
            data-testid="input-message-search"
            className="flex-1 bg-transparent text-sm text-slate-800 placeholder:text-slate-400
              focus:outline-none dark:text-slate-100"
          />
          <select
            value={serviceFilter}
            onChange={(event) => setServiceFilter(event.target.value)}
            aria-label={t('Filter by app')}
            data-testid="message-search-service-filter"
            className="max-w-[160px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs
              text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="all">{t('All apps')}</option>
            {config.services.map((svc) => (
              <option key={svc.id} value={svc.id}>
                {svc.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={closeModal}
            aria-label={t('Close message search')}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200/80 px-4 py-2 dark:border-slate-800">
          {TYPE_FILTERS.map((filter) => {
            const active = typeFilter === filter.id;
            const count = countsByType[filter.id];
            return (
              <button
                key={filter.id}
                type="button"
                onClick={() => {
                  setTypeFilter(filter.id);
                  setSelectedIndex(0);
                }}
                data-testid={`message-search-type-${filter.id}`}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {t(filter.label)}
                {query.trim().length >= 2 && count > 0 ? ` · ${count}` : ''}
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-1.5" data-testid="message-search-results">
          {body}
        </div>

        <div
          className="flex items-center gap-3 border-t border-slate-200/80 px-4 py-1.5 text-[10px]
            text-slate-400 dark:border-slate-800 dark:text-slate-500"
        >
          <span>
            <kbd className="font-sans font-semibold">↑↓</kbd> {t('Navigate')}
          </span>
          <span>
            <kbd className="font-sans font-semibold">Enter</kbd> {t('Open')}
          </span>
          <span className="ml-auto">
            <kbd className="font-sans font-semibold">Esc</kbd> {t('Close')}
          </span>
        </div>
      </div>
    </div>
  );
}
