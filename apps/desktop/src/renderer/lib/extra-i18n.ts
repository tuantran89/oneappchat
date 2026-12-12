import { useAppStore } from '../stores/useAppStore';

const english: Record<string, string> = {
  'Đăng nhập OAuth': 'Sign in with OAuth',
  'Kết nối': 'Connect',
  'Hội thoại hợp nhất': 'Unified conversations',
  'thiết bị': 'devices',
  'Mã QR đăng nhập': 'Login QR code',
  'Đã kết nối': 'Connected',
  'Đang xác thực': 'Authenticating',
  'Chưa kết nối': 'Not connected',
  'Hộp thư API hợp nhất': 'Unified API inbox',
  'Mở giao diện web đầy đủ': 'Open the full web interface',
  'Mở WebView': 'Open WebView',
  'Mã hóa cục bộ bằng Windows DPAPI / OS Keychain.':
    'Encrypted locally using Windows DPAPI / OS Keychain.',
  'Ngắt kết nối': 'Disconnect',
  'Nhập mã OTP Telegram...': 'Enter Telegram OTP...',
  'Mã OTP Telegram': 'Telegram OTP',
  'Nhập mật khẩu xác thực 2 bước (2FA)...': 'Enter your two-factor authentication password...',
  'Mật khẩu 2FA Telegram': 'Telegram 2FA password',
  'Xác nhận đăng nhập': 'Confirm sign-in',
  'Tài khoản (MTProto)': 'Account (MTProto)',
  'Số điện thoại (+84...)': 'Phone number (+84...)',
  'Số điện thoại Telegram': 'Telegram phone number',
  'Slack Token (xoxb-... hoặc xoxp-...)': 'Slack token (xoxb-... or xoxp-...)',
  'Client ID (tùy chọn)': 'Client ID (optional)',
  'Tenant ID (tùy chọn)': 'Tenant ID (optional)',
  'Client Secret (tùy chọn)': 'Client Secret (optional)',
  'Đang chờ tin nhắn mới từ các tài khoản đã kết nối...':
    'Waiting for new messages from connected accounts...',
  'Kết nối một tài khoản ở trên để xem hội thoại.':
    'Connect an account above to view conversations.',
  'Chọn một hội thoại để xem tin nhắn và trả lời nhanh.':
    'Select a conversation to view messages and reply.',
  'Chưa có tin nhắn nào trong hội thoại này.': 'There are no messages in this conversation.',
  'Nhập câu trả lời nhanh...': 'Type a quick reply...',
  'Chọn hội thoại để trả lời...': 'Select a conversation to reply...',
  'Tin nhắn trả lời nhanh': 'Quick reply message',
  Gửi: 'Send',
  'Liên kết tài khoản điện thoại': 'Link phone account',
  'Đóng nền Liên kết điện thoại': 'Close phone link backdrop',
  'Đăng nhập nhanh trên máy tính bằng các ứng dụng đã đăng nhập sẵn trên Android.':
    'Sign in on your computer using apps already signed in on Android.',
  'Đóng Liên kết điện thoại': 'Close phone link',
  'Cách 1 · Chuyển tiếp 1 chạm': 'Option 1 · One-tap relay',
  'LAN đang bật': 'LAN is on',
  'Đang tắt': 'Off',
  'OneChatApp Android đã ghép đôi (QR LAN)': 'Paired OneChatApp Android (LAN QR)',
  'Ghép đôi điện thoại qua Wi-Fi nội bộ, sau đó nhấn': 'Pair your phone over local Wi-Fi, then tap',
  'Xác nhận đăng nhập máy tính': 'Confirm desktop sign-in',
  'trên điện thoại để mở Telegram, Zalo hoặc Discord mà không cần giơ camera lên màn hình.':
    'on your phone to open Telegram, Zalo or Discord without holding a camera up to the screen.',
  'Đồng bộ LAN đang tắt (bật trong Cài đặt để mở ghép đôi HTTPS cục bộ).':
    'LAN sync is off. Enable it in Settings to pair over local HTTPS.',
  'Mở Cài đặt để bật đồng bộ LAN': 'Open Settings to enable LAN sync',
  'Bắt đầu ghép đôi QR LAN': 'Start LAN QR pairing',
  'Mã QR ghép đôi LAN': 'LAN pairing QR code',
  'Đã sao chép mã ghép đôi LAN JSON vào khay nhớ tạm.': 'LAN pairing JSON copied to clipboard.',
  'Sao chép JSON': 'Copy JSON',
  Dừng: 'Stop',
  'Cách 2 · Quét trực tiếp': 'Option 2 · Scan directly',
  'Mã QR phóng to': 'Enlarged QR code',
  'Mã QR / Mã ghép đôi trực tiếp từ khung chat': 'Live QR code or pairing code from the chat',
  'Quét mã QR phóng to dưới đây bằng ứng dụng trên điện thoại hoặc nhập mã ghép đôi tương ứng.':
    'Scan the enlarged QR code below with your phone app or enter the pairing code.',
  'Đang chụp mã QR đăng nhập...': 'Capturing login QR code...',
  'Mở màn hình đăng nhập trong ứng dụng đang chọn rồi nhấn Làm mới mã QR.':
    'Open the sign-in screen in the selected app, then refresh the QR code.',
  'Mã ghép đôi điện thoại': 'Phone pairing code',
  'Đã sao chép mã ghép đôi vào khay nhớ tạm.': 'Pairing code copied to clipboard.',
  'Sao chép': 'Copy',
  'Làm mới mã QR': 'Refresh QR code',
};

export function useExtraTranslation(): (text: string) => string {
  const language = useAppStore((state) => state.config.settings.language);
  return (text) => (language === 'vi' ? text : (english[text] ?? text));
}
