import type { OneChatApi } from '@onechat/shared';

declare global {
  interface Window {
    onechat?: OneChatApi;
  }
}

export {};
