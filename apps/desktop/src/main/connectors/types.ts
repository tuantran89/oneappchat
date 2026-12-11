import type {
  ActionResult,
  ConnectorAuthStepInput,
  NativeChatMessage,
  NativeConnectorId,
  NativeConnectorStatus,
} from '@onechat/shared';

/** Callbacks emitted by a native protocol connector to the host application. */
export interface NativeConnectorCallbacks {
  onStatusChanged?: (status: NativeConnectorStatus) => void;
  onMessage?: (message: NativeChatMessage, linkedServiceId: string | null) => void;
}

/**
 * Provider-agnostic native protocol connector contract for open-API messaging platforms.
 * Closed platforms (Zalo, Messenger, WhatsApp) remain strictly WebView-based.
 */
export interface NativeConnector {
  readonly id: NativeConnectorId;
  getStatus(): NativeConnectorStatus;
  connect(input: unknown): Promise<NativeConnectorStatus>;
  submitAuthStep?(input: ConnectorAuthStepInput): Promise<NativeConnectorStatus>;
  reconnectFromVault(): Promise<NativeConnectorStatus>;
  disconnect(): Promise<NativeConnectorStatus>;
  sendMessage(chatId: string, text: string): Promise<ActionResult>;
  dispose(): Promise<void>;
}
