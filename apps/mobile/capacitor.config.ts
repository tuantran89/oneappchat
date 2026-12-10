import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.onechatapp.mobile',
  appName: 'OneChatApp',
  webDir: 'dist',
  backgroundColor: '#090e1a',
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
