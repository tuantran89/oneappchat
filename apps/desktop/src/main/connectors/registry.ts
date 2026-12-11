import type {
  ActionResult,
  ConnectorAuthStepInput,
  NativeChatMessage,
  NativeChatThread,
  NativeConnectorId,
  NativeConnectorStatus,
  TelegramConnectorConfigInput,
} from '@onechat/shared';
import type { SqliteSearchStore } from '../search/sqlite-store';
import type { CredentialVault } from './credential-vault';
import { DiscordNativeConnector } from './discord-connector';
import { GoogleNativeConnector } from './google-connector';
import { MicrosoftGraphConnector } from './microsoft-graph-connector';
import { SlackNativeConnector } from './slack-connector';
import { TelegramNativeConnector } from './telegram-connector';
import { GramJsMtprotoTransport } from './telegram-mtproto';
import type { NativeConnector, NativeConnectorCallbacks } from './types';

/** Options for `createDefaultConnectorRegistry`. */
export interface DefaultConnectorRegistryOptions {
  vault: CredentialVault;
  searchStore: SqliteSearchStore;
  callbacks?: NativeConnectorCallbacks;
  openExternalUrl?: (url: string) => Promise<void>;
}

/**
 * Central registry managing lifecycle, auto-reconnection, interactive auth steps,
 * message lookup, and sending across all registered native protocol connectors.
 */
export class ConnectorRegistry {
  private readonly connectors = new Map<NativeConnectorId, NativeConnector>();

  private readonly searchStore: Pick<SqliteSearchStore, 'listNativeThreads' | 'listNativeMessages'>;

  /**
   * Creates a new ConnectorRegistry backed by the local SQLite search store.
   *
   * @param searchStore - SQLite store used for thread and message queries.
   */
  constructor(searchStore: Pick<SqliteSearchStore, 'listNativeThreads' | 'listNativeMessages'>) {
    this.searchStore = searchStore;
  }

  /**
   * Registers a native connector instance under its unique `NativeConnectorId`.
   *
   * @param connector - Concrete NativeConnector implementation.
   */
  public register(connector: NativeConnector): void {
    this.connectors.set(connector.id, connector);
  }

  /**
   * Returns current lifecycle status snapshots for every registered connector.
   *
   * @returns Array of NativeConnectorStatus objects.
   */
  public getStatuses(): NativeConnectorStatus[] {
    return Array.from(this.connectors.values()).map((connector) => connector.getStatus());
  }

  /**
   * Connects any registered native connector by its `NativeConnectorId`.
   *
   * @param connectorId - Target NativeConnectorId.
   * @param input - Connector-specific configuration payload.
   * @returns Updated NativeConnectorStatus snapshot.
   */
  public async connect(
    connectorId: NativeConnectorId,
    input: unknown,
  ): Promise<NativeConnectorStatus> {
    const connector = this.connectors.get(connectorId);
    if (!connector) {
      return {
        connectorId,
        state: 'error',
        accountLabel: null,
        username: null,
        linkedServiceId: null,
        lastSyncAt: null,
        error: `Connector '${connectorId}' is not registered.`,
        authStep: 'none',
      };
    }
    return connector.connect(input);
  }

  /**
   * Submits an interactive authentication step (e.g., Telegram OTP code or 2FA password)
   * to a registered connector.
   *
   * @param connectorId - Target NativeConnectorId.
   * @param input - Interactive step payload.
   * @returns Updated NativeConnectorStatus snapshot.
   */
  public async submitAuthStep(
    connectorId: NativeConnectorId,
    input: ConnectorAuthStepInput,
  ): Promise<NativeConnectorStatus> {
    const connector = this.connectors.get(connectorId);
    if (!connector) {
      return {
        connectorId,
        state: 'error',
        accountLabel: null,
        username: null,
        linkedServiceId: null,
        lastSyncAt: null,
        error: `Connector '${connectorId}' is not registered.`,
        authStep: 'none',
      };
    }
    if (!connector.submitAuthStep) {
      return {
        ...connector.getStatus(),
        state: 'error',
        error: `Connector '${connectorId}' does not support interactive auth steps.`,
      };
    }
    return connector.submitAuthStep(input);
  }

  /**
   * Connects the registered Telegram native connector using the provided input.
   *
   * @param input - Telegram connector configuration payload.
   * @returns Updated NativeConnectorStatus snapshot.
   */
  public async connectTelegram(
    input: TelegramConnectorConfigInput,
  ): Promise<NativeConnectorStatus> {
    return this.connect('telegram', input);
  }

  /**
   * Disconnects a registered native connector and erases its stored credentials.
   *
   * @param connectorId - Target NativeConnectorId.
   * @returns Disconnected NativeConnectorStatus snapshot.
   */
  public async disconnect(connectorId: NativeConnectorId): Promise<NativeConnectorStatus> {
    const connector = this.connectors.get(connectorId);
    if (!connector) {
      return {
        connectorId,
        state: 'disconnected',
        accountLabel: null,
        username: null,
        linkedServiceId: null,
        lastSyncAt: null,
        error: 'Connector is not registered.',
        authStep: 'none',
      };
    }
    return connector.disconnect();
  }

  /**
   * Lists persisted native chat threads across one or all connectors.
   *
   * @param connectorId - Optional connector filter.
   * @returns Sorted array of NativeChatThread summaries.
   */
  public listThreads(connectorId?: NativeConnectorId): NativeChatThread[] {
    return this.searchStore.listNativeThreads(connectorId);
  }

  /**
   * Lists persisted messages for a specific native chat conversation.
   *
   * @param connectorId - Native connector ID.
   * @param chatId - Conversation chat ID.
   * @param limit - Maximum messages to retrieve.
   * @returns Chronological array of NativeChatMessage records.
   */
  public listMessages(
    connectorId: NativeConnectorId,
    chatId: string,
    limit: number = 50,
  ): NativeChatMessage[] {
    return this.searchStore.listNativeMessages(connectorId, chatId, limit);
  }

  /**
   * Sends a native message through the specified registered connector.
   *
   * @param connectorId - Native connector ID.
   * @param chatId - Destination chat ID.
   * @param text - Message text body.
   * @returns ActionResult indicating success or error.
   */
  public async sendMessage(
    connectorId: NativeConnectorId,
    chatId: string,
    text: string,
  ): Promise<ActionResult> {
    const connector = this.connectors.get(connectorId);
    if (!connector) {
      return { ok: false, error: `Connector '${connectorId}' is not registered.` };
    }
    return connector.sendMessage(chatId, text);
  }

  /**
   * Attempts to reconnect all registered connectors that have encrypted vault credentials.
   *
   * @returns Resulting statuses for all registered connectors.
   */
  public async reconnectAllFromVault(): Promise<NativeConnectorStatus[]> {
    const tasks = Array.from(this.connectors.values()).map((connector) =>
      connector.reconnectFromVault(),
    );
    return Promise.all(tasks);
  }

  /** Gracefully disposes all registered connectors on app shutdown. */
  public async disposeAll(): Promise<void> {
    const tasks = Array.from(this.connectors.values()).map((connector) => connector.dispose());
    await Promise.all(tasks);
  }
}

/**
 * Builds and registers the default 5-provider `ConnectorRegistry` (`telegram` with
 * `GramJsMtprotoTransport`, `slack`, `discord`, `microsoft-graph`, and `google`).
 *
 * @param options - Vault, SQLite search store, event callbacks, and optional external URL opener.
 * @returns Fully populated `ConnectorRegistry`.
 */
export function createDefaultConnectorRegistry(
  options: DefaultConnectorRegistryOptions,
): ConnectorRegistry {
  const { vault, searchStore, callbacks, openExternalUrl } = options;
  const registry = new ConnectorRegistry(searchStore);

  registry.register(
    new TelegramNativeConnector({
      vault,
      searchStore,
      callbacks,
      mtprotoTransport: new GramJsMtprotoTransport(),
    }),
  );
  registry.register(
    new SlackNativeConnector({
      vault,
      searchStore,
      callbacks,
    }),
  );
  registry.register(
    new DiscordNativeConnector({
      vault,
      searchStore,
      callbacks,
    }),
  );
  registry.register(
    new MicrosoftGraphConnector({
      vault,
      searchStore,
      callbacks,
      openExternalUrl,
    }),
  );
  registry.register(
    new GoogleNativeConnector({
      vault,
      searchStore,
      callbacks,
      openExternalUrl,
    }),
  );

  return registry;
}
