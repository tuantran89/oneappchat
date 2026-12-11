import fs from 'fs';
import path from 'path';
import { Database } from 'node-sqlite3-wasm';
import type {
  LocalSearchEntityType,
  LocalSearchHit,
  NativeChatMessage,
  NativeChatThread,
  NativeConnectorId,
  NotificationRecord,
  SharedShelfItem,
  Snippet,
} from '@onechat/shared';

const MAX_QUERY_TOKENS = 12;
const MAX_PREVIEW_LENGTH = 240;

/**
 * Converts arbitrary user search input into a safe SQLite FTS5 prefix MATCH expression.
 * Strips punctuation and operators so special characters never cause FTS5 syntax errors.
 *
 * @param rawQuery - Raw user query string.
 * @returns Sanitized FTS5 MATCH string, or empty string if no searchable tokens exist.
 */
export function buildSafeFtsQuery(rawQuery: string): string {
  if (typeof rawQuery !== 'string') {
    return '';
  }
  const matches = rawQuery.trim().match(/[\p{L}\p{N}_]+/gu);
  if (!matches || matches.length === 0) {
    return '';
  }
  return matches
    .slice(0, MAX_QUERY_TOKENS)
    .map((token) => `"${token.replace(/"/g, '')}"*`)
    .join(' ');
}

/**
 * Truncates text to a clean preview string for search hits and thread summaries.
 *
 * @param value - Raw text value.
 * @param maxLength - Maximum character count.
 * @returns Trimmed preview string.
 */
function toPreview(value: string, maxLength: number = MAX_PREVIEW_LENGTH): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 1)}…`;
}

/**
 * Local SQLite + FTS5 full-text search engine and native message store.
 * Persists notifications, shelf items, snippets, and native connector messages in
 * `onechat-local.sqlite` with Unicode diacritic-insensitive FTS5 indexing.
 */
export class SqliteSearchStore {
  private readonly db: Database;

  private readonly dbPath: string;

  /**
   * Opens or creates the local SQLite database inside `userDataDir`.
   *
   * @param userDataDir - Electron userData directory (or `':memory:'` for in-memory tests).
   * @param dbFileName - Database filename inside `userDataDir`.
   */
  constructor(userDataDir: string, dbFileName: string = 'onechat-local.sqlite') {
    if (userDataDir === ':memory:') {
      this.dbPath = ':memory:';
    } else {
      fs.mkdirSync(userDataDir, { recursive: true });
      this.dbPath = path.join(userDataDir, dbFileName);
    }

    this.db = new Database(this.dbPath);
    this.initSchema();
  }

  /**
   * Returns the resolved SQLite database path.
   *
   * @returns File path or `':memory:'`.
   */
  public getDbPath(): string {
    return this.dbPath;
  }

  /**
   * Replaces all indexed notification records with the provided snapshot.
   *
   * @param records - Current notification history records.
   */
  public syncNotifications(records: NotificationRecord[]): void {
    this.runInTransaction(() => {
      this.db.run('DELETE FROM notifications');
      this.db.run("DELETE FROM search_index_fts WHERE entity_type = 'notification'");
      records.forEach((record) => {
        this.insertNotificationRow(record);
      });
    });
  }

  /**
   * Inserts or updates a single notification record and its FTS5 index row.
   *
   * @param record - Notification record to upsert.
   */
  public upsertNotification(record: NotificationRecord): void {
    this.runInTransaction(() => {
      this.db.run(
        "DELETE FROM search_index_fts WHERE entity_type = 'notification' AND entity_id = ?",
        [record.id],
      );
      this.insertNotificationRow(record);
    });
  }

  /** Clears all notification rows from both the relational table and FTS5 index. */
  public clearNotifications(): void {
    this.runInTransaction(() => {
      this.db.run('DELETE FROM notifications');
      this.db.run("DELETE FROM search_index_fts WHERE entity_type = 'notification'");
    });
  }

  /**
   * Replaces all indexed Shared Shelf items with the provided snapshot.
   *
   * @param items - Current SharedShelfItem list.
   */
  public syncShelfItems(items: SharedShelfItem[]): void {
    this.runInTransaction(() => {
      this.db.run('DELETE FROM shelf_items');
      this.db.run("DELETE FROM search_index_fts WHERE entity_type = 'shelf'");

      items.forEach((item) => {
        this.db.run(
          `INSERT OR REPLACE INTO shelf_items (
            id, kind, file_name, file_path, mime_type, size_bytes,
            source_service_id, source_name, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.id,
            item.kind,
            item.fileName,
            item.filePath,
            item.mimeType,
            item.sizeBytes,
            item.sourceServiceId,
            item.sourceName,
            item.createdAt,
          ],
        );

        const body = `${item.kind} ${item.mimeType} ${item.sourceName}`.trim();
        this.db.run(
          `INSERT INTO search_index_fts (
            entity_type, entity_id, service_id, title, body, source_label, timestamp
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            'shelf',
            item.id,
            item.sourceServiceId,
            item.fileName,
            body,
            item.sourceName,
            item.createdAt,
          ],
        );
      });
    });
  }

  /**
   * Replaces all indexed quick-reply snippets with the provided snapshot.
   *
   * @param snippets - Current Snippet list from AppConfig.
   */
  public syncSnippets(snippets: Snippet[]): void {
    const indexedAt = new Date().toISOString();
    this.runInTransaction(() => {
      this.db.run('DELETE FROM snippets');
      this.db.run("DELETE FROM search_index_fts WHERE entity_type = 'snippet'");

      snippets.forEach((snippet) => {
        this.db.run(
          `INSERT OR REPLACE INTO snippets (id, title, content, sort_order)
           VALUES (?, ?, ?, ?)`,
          [snippet.id, snippet.title, snippet.content, snippet.order],
        );

        this.db.run(
          `INSERT INTO search_index_fts (
            entity_type, entity_id, service_id, title, body, source_label, timestamp
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          ['snippet', snippet.id, null, snippet.title, snippet.content, 'Snippet', indexedAt],
        );
      });
    });
  }

  /**
   * Persists a normalized native connector message and updates its FTS5 search index entry.
   *
   * @param msg - Normalized NativeChatMessage.
   * @param serviceId - Optional linked OneChat service ID.
   */
  public upsertNativeMessage(msg: NativeChatMessage, serviceId: string | null = null): void {
    this.runInTransaction(() => {
      this.db.run(
        `INSERT OR REPLACE INTO native_messages (
          id, connector_id, chat_id, chat_title, sender_name, text, timestamp, outgoing
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          msg.id,
          msg.connectorId,
          msg.chatId,
          msg.chatTitle,
          msg.senderName,
          msg.text,
          msg.timestamp,
          msg.outgoing ? 1 : 0,
        ],
      );

      this.db.run("DELETE FROM search_index_fts WHERE entity_type = 'message' AND entity_id = ?", [
        msg.id,
      ]);

      this.db.run(
        `INSERT INTO search_index_fts (
          entity_type, entity_id, service_id, title, body, source_label, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          'message',
          msg.id,
          serviceId,
          msg.chatTitle,
          `${msg.senderName}: ${msg.text}`,
          `${msg.connectorId} · ${msg.senderName}`,
          msg.timestamp,
        ],
      );
    });
  }

  /**
   * Lists aggregated native chat threads ordered by most recent activity first.
   *
   * @param connectorId - Optional connector filter.
   * @returns Sorted array of NativeChatThread summaries.
   */
  public listNativeThreads(connectorId?: NativeConnectorId): NativeChatThread[] {
    const rows = connectorId
      ? this.db.all(
          `SELECT connector_id, chat_id, chat_title, text, timestamp, outgoing
           FROM native_messages
           WHERE connector_id = ?
           ORDER BY timestamp DESC, id DESC`,
          [connectorId],
        )
      : this.db.all(
          `SELECT connector_id, chat_id, chat_title, text, timestamp, outgoing
           FROM native_messages
           ORDER BY timestamp DESC, id DESC`,
        );

    const threadMap = new Map<string, NativeChatThread>();
    rows.forEach((raw) => {
      const row = raw as Record<string, string | number | null>;
      const rowConnector = String(row.connector_id) as NativeConnectorId;
      const chatId = String(row.chat_id);
      const key = `${rowConnector}:${chatId}`;
      const isIncoming = Number(row.outgoing) === 0;

      const existing = threadMap.get(key);
      if (!existing) {
        threadMap.set(key, {
          chatId,
          connectorId: rowConnector,
          title: String(row.chat_title || chatId),
          unreadCount: isIncoming ? 1 : 0,
          lastMessagePreview: toPreview(String(row.text ?? ''), 160),
          lastTimestamp: String(row.timestamp ?? ''),
        });
      } else if (isIncoming) {
        existing.unreadCount += 1;
      }
    });

    return Array.from(threadMap.values()).sort((a, b) =>
      b.lastTimestamp.localeCompare(a.lastTimestamp),
    );
  }

  /**
   * Lists recent messages for a specific native connector conversation in chronological order.
   *
   * @param connectorId - Native connector identifier.
   * @param chatId - Conversation chat ID.
   * @param limit - Maximum messages to return (clamped to 1..200, default 50).
   * @returns Chronologically ordered NativeChatMessage array.
   */
  public listNativeMessages(
    connectorId: NativeConnectorId,
    chatId: string,
    limit: number = 50,
  ): NativeChatMessage[] {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit || 50)));
    const rows = this.db.all(
      `SELECT id, connector_id, chat_id, chat_title, sender_name, text, timestamp, outgoing
       FROM native_messages
       WHERE connector_id = ? AND chat_id = ?
       ORDER BY timestamp DESC, id DESC
       LIMIT ?`,
      [connectorId, chatId, safeLimit],
    );

    return rows
      .map((raw) => {
        const row = raw as Record<string, string | number | null>;
        return {
          id: String(row.id),
          connectorId: String(row.connector_id) as NativeConnectorId,
          chatId: String(row.chat_id),
          chatTitle: String(row.chat_title ?? ''),
          senderName: String(row.sender_name ?? ''),
          text: String(row.text ?? ''),
          timestamp: String(row.timestamp ?? ''),
          outgoing: Number(row.outgoing) === 1,
        };
      })
      .reverse();
  }

  /**
   * Removes all persisted messages and FTS5 entries belonging to a specific native connector.
   *
   * @param connectorId - Native connector identifier.
   */
  public clearConnectorMessages(connectorId: NativeConnectorId): void {
    this.runInTransaction(() => {
      this.db.run(
        `DELETE FROM search_index_fts
         WHERE entity_type = 'message'
           AND entity_id IN (SELECT id FROM native_messages WHERE connector_id = ?)`,
        [connectorId],
      );
      this.db.run('DELETE FROM native_messages WHERE connector_id = ?', [connectorId]);
    });
  }

  /**
   * Executes a diacritic-insensitive BM25-ranked FTS5 prefix search across notifications,
   * snippets, Shared Shelf items, and native connector messages.
   *
   * @param rawQuery - Free-form search query string.
   * @param limit - Maximum number of hits to return (clamped to 1..100, default 25).
   * @returns Ranked LocalSearchHit array.
   */
  public search(rawQuery: string, limit: number = 25): LocalSearchHit[] {
    const ftsQuery = buildSafeFtsQuery(rawQuery);
    if (!ftsQuery) {
      return [];
    }

    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit || 25)));
    const rows = this.db.all(
      `SELECT
         entity_type,
         entity_id,
         service_id,
         title,
         body,
         source_label,
         timestamp,
         bm25(search_index_fts) AS rank_score
       FROM search_index_fts
       WHERE search_index_fts MATCH ?
       ORDER BY rank_score ASC, timestamp DESC
       LIMIT ?`,
      [ftsQuery, safeLimit],
    );

    return rows.map((raw) => {
      const row = raw as Record<string, string | number | null>;
      const rawScore = Number(row.rank_score);
      const score = Number.isFinite(rawScore)
        ? Math.round(Math.abs(rawScore) * 10_000) / 10_000
        : 0;
      return {
        entityType: String(row.entity_type) as LocalSearchEntityType,
        entityId: String(row.entity_id),
        serviceId: row.service_id === null ? null : String(row.service_id),
        title: String(row.title ?? ''),
        preview: toPreview(String(row.body ?? '')),
        sourceLabel: String(row.source_label ?? ''),
        timestamp: String(row.timestamp ?? ''),
        score,
      };
    });
  }

  /** Closes the underlying SQLite database handle cleanly. */
  public close(): void {
    if (this.db.isOpen) {
      this.db.close();
    }
  }

  /** Initializes relational tables and the Unicode FTS5 virtual table if missing. */
  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        service_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL,
        service_name TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        read INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS shelf_items (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        file_name TEXT NOT NULL,
        file_path TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        source_service_id TEXT,
        source_name TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS snippets (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        sort_order INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS native_messages (
        id TEXT PRIMARY KEY,
        connector_id TEXT NOT NULL,
        chat_id TEXT NOT NULL,
        chat_title TEXT NOT NULL,
        sender_name TEXT NOT NULL,
        text TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        outgoing INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_native_messages_connector_chat_ts
        ON native_messages (connector_id, chat_id, timestamp DESC);

      CREATE VIRTUAL TABLE IF NOT EXISTS search_index_fts USING fts5(
        entity_type UNINDEXED,
        entity_id UNINDEXED,
        service_id UNINDEXED,
        title,
        body,
        source_label,
        timestamp UNINDEXED,
        tokenize = 'unicode61 remove_diacritics 2'
      );
    `);
  }

  /** Inserts a single notification into both `notifications` and `search_index_fts`. */
  private insertNotificationRow(record: NotificationRecord): void {
    this.db.run(
      `INSERT OR REPLACE INTO notifications (
        id, service_id, workspace_id, service_name, title, body, timestamp, read
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        record.serviceId,
        record.workspaceId,
        record.serviceName,
        record.title,
        record.body,
        record.timestamp,
        record.read ? 1 : 0,
      ],
    );

    this.db.run(
      `INSERT INTO search_index_fts (
        entity_type, entity_id, service_id, title, body, source_label, timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        'notification',
        record.id,
        record.serviceId,
        record.title,
        record.body,
        record.serviceName,
        record.timestamp,
      ],
    );
  }

  /** Executes a series of SQLite mutations inside an atomic transaction. */
  private runInTransaction(work: () => void): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      work();
      this.db.exec('COMMIT');
    } catch (error) {
      if (this.db.inTransaction) {
        this.db.exec('ROLLBACK');
      }
      throw error;
    }
  }
}
