import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  NativeChatMessage,
  NotificationRecord,
  SharedShelfItem,
  Snippet,
} from '@onechat/shared';
import { SqliteSearchStore, buildSafeFtsQuery } from '../sqlite-store';

describe('SqliteSearchStore (SQLite FTS5 local search)', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onechat-sqlite-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('sanitizes arbitrary queries into safe FTS5 prefix tokens', () => {
    expect(buildSafeFtsQuery('')).toBe('');
    expect(buildSafeFtsQuery('   !!! --- ***   ')).toBe('');
    expect(buildSafeFtsQuery(null as unknown as string)).toBe('');
    expect(buildSafeFtsQuery('bao cao')).toBe('"bao"* "cao"*');
    expect(buildSafeFtsQuery('NOT (invoice:2026) "OR" -draft*')).toBe(
      '"NOT"* "invoice"* "2026"* "OR"* "draft"*',
    );
    const longTokens = buildSafeFtsQuery('a b c d e f g h i j k l m n o');
    expect(longTokens.split(' ')).toHaveLength(12);
  });

  it('indexes notifications, snippets, shelf items, and native messages with Vietnamese diacritic-insensitive matching', () => {
    const store = new SqliteSearchStore(tmpDir);
    expect(store.getDbPath()).toBe(path.join(tmpDir, 'onechat-local.sqlite'));
    expect(fs.existsSync(store.getDbPath())).toBe(true);

    const notifications: NotificationRecord[] = [
      {
        id: 'notif-1',
        serviceId: 'svc-zalo-work',
        workspaceId: 'ws-work',
        serviceName: 'Zalo',
        title: 'Báo cáo tiến độ tuần 12',
        body: 'Anh gửi bản kế hoạch ngân sách quý 2 nhé',
        timestamp: '2026-12-10T09:00:00.000Z',
        read: false,
      },
      {
        id: 'notif-2',
        serviceId: 'svc-teams-work',
        workspaceId: 'ws-work',
        serviceName: 'Microsoft Teams',
        title: 'Sprint Standup',
        body: 'Deployment checklist approved by QA',
        timestamp: '2026-12-10T10:00:00.000Z',
        read: true,
      },
    ];
    store.syncNotifications(notifications);

    const snippets: Snippet[] = [
      {
        id: 'snip-1',
        title: 'Báo giá khách hàng',
        content: 'Gửi anh/chị bảng báo giá cập nhật mới nhất.',
        order: 0,
      },
    ];
    store.syncSnippets(snippets);

    const shelfItems: SharedShelfItem[] = [
      {
        id: 'shelf-1',
        kind: 'file',
        fileName: 'Bao-cao-tai-chinh-Q4.pdf',
        filePath: path.join(tmpDir, 'Bao-cao-tai-chinh-Q4.pdf'),
        mimeType: 'application/pdf',
        sizeBytes: 1024,
        sourceServiceId: 'svc-zalo-work',
        sourceName: 'Zalo',
        createdAt: '2026-12-10T11:00:00.000Z',
      },
    ];
    store.syncShelfItems(shelfItems);

    const msg1: NativeChatMessage = {
      id: 'tg:1001:1',
      connectorId: 'telegram',
      chatId: '1001',
      chatTitle: 'Product Ops',
      senderName: 'Minh Nguyen',
      text: 'Đã hoàn thành báo cáo tiến độ phát hành v1.2',
      timestamp: '2026-12-10T12:00:00.000Z',
      outgoing: false,
    };
    const msg2: NativeChatMessage = {
      id: 'tg:1001:2',
      connectorId: 'telegram',
      chatId: '1001',
      chatTitle: 'Product Ops',
      senderName: 'You',
      text: 'Cảm ơn Minh, mình đang xem.',
      timestamp: '2026-12-10T12:05:00.000Z',
      outgoing: true,
    };
    store.upsertNativeMessage(msg1, 'svc-telegram-work');
    store.upsertNativeMessage(msg2, 'svc-telegram-work');

    // Vietnamese diacritic-insensitive query:
    // "bao cao" matches "Báo cáo tiến độ" and "Bao-cao-tai-chinh"
    const hits = store.search('bao cao', 25);
    expect(hits.length).toBeGreaterThanOrEqual(3);
    const entityTypes = new Set(hits.map((hit) => hit.entityType));
    expect(entityTypes.has('notification')).toBe(true);
    expect(entityTypes.has('shelf')).toBe(true);
    expect(entityTypes.has('message')).toBe(true);
    expect(hits.some((hit) => hit.title.includes('Báo cáo tiến độ'))).toBe(true);

    // Snippet search
    const snippetHits = store.search('khach hang');
    expect(snippetHits).toHaveLength(1);
    expect(snippetHits[0].entityType).toBe('snippet');
    expect(snippetHits[0].entityId).toBe('snip-1');

    // Special punctuation and FTS operators never throw
    expect(() => store.search('OR (NOT: "bao"* -cao^)')).not.toThrow();
    expect(store.search('   ---   ')).toEqual([]);

    // Upsert & clear notifications
    store.upsertNotification({
      ...notifications[0],
      title: 'Báo cáo đã cập nhật',
    });
    expect(store.search('cap nhat').some((hit) => hit.entityId === 'notif-1')).toBe(true);

    store.clearNotifications();
    expect(store.search('Standup')).toEqual([]);

    // Native thread and message queries
    const threads = store.listNativeThreads('telegram');
    expect(threads).toHaveLength(1);
    expect(threads[0].chatId).toBe('1001');
    expect(threads[0].unreadCount).toBe(1);
    expect(threads[0].lastMessagePreview).toContain('Cảm ơn Minh');

    expect(store.listNativeThreads()).toHaveLength(1);

    const messages = store.listNativeMessages('telegram', '1001', 10);
    expect(messages).toHaveLength(2);
    expect(messages[0].id).toBe('tg:1001:1');
    expect(messages[1].id).toBe('tg:1001:2');
    expect(messages[1].outgoing).toBe(true);

    store.clearConnectorMessages('telegram');
    expect(store.listNativeThreads('telegram')).toEqual([]);
    expect(store.listNativeMessages('telegram', '1001')).toEqual([]);
    expect(store.search('phat hanh')).toEqual([]);

    store.close();
    store.close(); // Idempotent close
  });

  it('supports :memory: databases and persists data across reopen on disk', () => {
    const memStore = new SqliteSearchStore(':memory:');
    expect(memStore.getDbPath()).toBe(':memory:');
    memStore.syncSnippets([
      { id: 's-mem', title: 'Long preview test', content: 'x'.repeat(300), order: 0 },
    ]);
    const hits = memStore.search('preview', 5);
    expect(hits).toHaveLength(1);
    expect(hits[0].preview.endsWith('…')).toBe(true);
    memStore.close();

    const diskStore1 = new SqliteSearchStore(tmpDir);
    diskStore1.upsertNativeMessage({
      id: 'tg:2002:1',
      connectorId: 'telegram',
      chatId: '2002',
      chatTitle: 'Ops Alerts',
      senderName: 'Bot',
      text: 'Server latency nominal',
      timestamp: '2026-12-11T01:00:00.000Z',
      outgoing: false,
    });
    diskStore1.close();

    const diskStore2 = new SqliteSearchStore(tmpDir);
    const persisted = diskStore2.search('latency');
    expect(persisted).toHaveLength(1);
    expect(persisted[0].entityId).toBe('tg:2002:1');
    diskStore2.close();
  });
});
