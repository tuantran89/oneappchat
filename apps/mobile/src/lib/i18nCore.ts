import React from 'react';

/**
 * Store-independent i18n core for the Android mobile shell: language type, Vietnamese
 * dictionary and pure translate/format/detect helpers. Kept separate from `i18n.ts` (which adds
 * the React hook bound to `useMobileStore`) so the store can use it without an import cycle.
 * Import from `./i18n` in components.
 */

/**
 * UI languages supported by the Android mobile shell.
 */
export type MobileLanguage = 'en' | 'vi';

/**
 * Placeholder values for `{name}`-style tokens inside translation strings.
 */
export type TranslationVars = Record<string, string | number>;

/**
 * Vietnamese dictionary keyed by the English source string (same pattern as the desktop
 * renderer's `translations.ts`). Strings may contain `{name}` placeholders and `**bold**`
 * markers (rendered via `renderRichText`). Brand names and technical tokens stay untranslated.
 */
export const vi = {
  // Common actions
  Add: 'Thêm',
  Cancel: 'Hủy',
  Save: 'Lưu',
  Remove: 'Xóa',
  Clear: 'Xóa',
  Create: 'Tạo',
  Insert: 'Chèn',
  Copy: 'Sao chép',
  Share: 'Chia sẻ',
  Refresh: 'Làm mới',
  Reset: 'Đặt lại',
  Unlock: 'Mở khóa',
  Link: 'Liên kết',
  Chats: 'Trò chuyện',
  Off: 'Tắt',
  Enabled: 'Đã bật',
  Unavailable: 'Không khả dụng',
  Active: 'Đang chạy',
  Protected: 'Đang bảo vệ',
  Notifications: 'Thông báo',
  Workspaces: 'Bàn làm việc',
  'Edit {name}': 'Sửa {name}',
  'Delete {name}': 'Xóa {name}',
  'Remove {name}': 'Xóa {name}',
  'Copy {name}': 'Sao chép {name}',
  'Share {name}': 'Chia sẻ {name}',
  'Mute {name}': 'Tắt tiếng {name}',
  'Unmute {name}': 'Bật tiếng {name}',

  // Display modes
  Focus: 'Tập trung',
  Desktop: 'Máy tính',
  Responsive: 'Di động',
  '{mode} Mode': 'Chế độ {mode}',

  // Bottom service dock
  'Workspace services': 'Dịch vụ trong bàn làm việc',
  'Edit or remove {name}': 'Sửa hoặc xóa {name}',
  'Add service': 'Thêm dịch vụ',

  // Header & overflow menu
  'Workspace Ready': 'Bàn làm việc sẵn sàng',
  'ProfileStore • Isolated': 'ProfileStore • Tách biệt',
  'Single WebView Profile': 'Hồ sơ WebView dùng chung',
  'Switch workspace': 'Chuyển bàn làm việc',
  'No Active Service': 'Chưa chọn dịch vụ',
  'Display mode: {mode}. Tap to switch mode': 'Chế độ hiển thị: {mode}. Chạm để đổi chế độ',
  'Link installed phone app account': 'Liên kết tài khoản ứng dụng đã cài trên điện thoại',
  'Toggle Focus chat list sidebar': 'Bật/tắt danh sách chat ở chế độ Tập trung',
  'Open Shared Media Shelf': 'Mở Kệ tệp',
  'Open PC LAN QR Sync': 'Mở Đồng bộ QR LAN với PC',
  'Open Quick Snippets': 'Mở tin nhắn mẫu',
  'More actions': 'Thêm thao tác',
  'Close actions menu': 'Đóng menu thao tác',
  'Service and app actions': 'Thao tác dịch vụ và ứng dụng',
  'Exit Split View': 'Thoát chia khung',
  'Split View': 'Chia khung',
  'Find in Page': 'Tìm trong trang',
  'Reload Service': 'Tải lại dịch vụ',
  'Wake Service': 'Đánh thức dịch vụ',
  'Hibernate Service': 'Cho dịch vụ ngủ',
  'Unmute Service': 'Bật tiếng dịch vụ',
  'Mute Service': 'Tắt tiếng dịch vụ',
  'Edit Service': 'Sửa dịch vụ',
  'Confirm Remove {name}?': 'Xác nhận xóa {name}?',
  'Remove Service': 'Xóa dịch vụ',
  'Help & Quick Guide': 'Trợ giúp & Hướng dẫn nhanh',
  'Settings & Security': 'Cài đặt & Bảo mật',
  'Lock Now': 'Khóa ngay',

  // Service catalog
  'Enter a valid https:// or http:// service URL.':
    'Nhập URL dịch vụ hợp lệ bắt đầu bằng https:// hoặc http://.',
  'Add Workspace Service': 'Thêm dịch vụ vào bàn làm việc',
  'Close service catalog': 'Đóng danh mục dịch vụ',
  'Add Service or Multi-Account': 'Thêm dịch vụ hoặc nhiều tài khoản',
  'Close catalog sheet': 'Đóng bảng danh mục',
  'Installed on This Phone — Tap to Add & Link':
    'Đã cài trên điện thoại này — Chạm để thêm & liên kết',
  'Workspace Templates': 'Mẫu dịch vụ',
  'Account / Display Name': 'Tên tài khoản / tên hiển thị',
  'Service HTTPS URL': 'URL HTTPS của dịch vụ',
  'Mobile Layout Mode': 'Chế độ bố cục di động',
  'Auto (Mobile Responsive)': 'Tự động (giao diện di động)',
  'Mobile Responsive': 'Giao diện di động',
  'Desktop Pan/Zoom': 'Máy tính (kéo/thu phóng)',
  'Focus Mode': 'Chế độ Tập trung',
  'Hibernate (mins, 0=off)': 'Ngủ sau (phút, 0 = tắt)',
  'Independent multi-profile workspace browser; third-party web apps belong to their respective owners.':
    'Trình duyệt bàn làm việc đa hồ sơ độc lập; các ứng dụng web bên thứ ba thuộc về chủ sở hữu tương ứng.',
  'Add Service': 'Thêm dịch vụ',

  // Workspaces sheet
  'Close workspaces sheet': 'Đóng bảng bàn làm việc',
  'Close workspaces': 'Đóng bàn làm việc',
  '{count} service': '{count} dịch vụ',
  '{count} services': '{count} dịch vụ',
  'New Workspace': 'Bàn làm việc mới',
  'Select icon {icon}': 'Chọn biểu tượng {icon}',
  'Workspace name': 'Tên bàn làm việc',
  'Workspace name (e.g., Clients)': 'Tên bàn làm việc (vd: Khách hàng)',

  // Snippets sheet
  'Quick Snippets': 'Tin nhắn mẫu',
  'Close snippets sheet': 'Đóng bảng tin nhắn mẫu',
  'Quick Reply Snippets': 'Tin nhắn mẫu trả lời nhanh',
  'Close snippets': 'Đóng tin nhắn mẫu',
  'New Snippet': 'Tin nhắn mẫu mới',
  'Snippet Title': 'Tiêu đề tin nhắn mẫu',
  'Snippet title': 'Tiêu đề tin nhắn mẫu',
  'Snippet Content': 'Nội dung tin nhắn mẫu',
  'Message text to insert...': 'Nội dung tin nhắn cần chèn...',
  'Save Snippet': 'Lưu tin nhắn mẫu',

  // Notifications sheet
  'Close notifications sheet': 'Đóng bảng thông báo',
  'Close notifications': 'Đóng thông báo',
  'DND On': 'Không làm phiền: Bật',
  DND: 'Không làm phiền',
  'Mark all read': 'Đánh dấu tất cả đã đọc',
  'Clear notifications': 'Xóa thông báo',
  'No recent notifications.': 'Chưa có thông báo gần đây.',

  // Settings sheet
  'Invalid PIN.': 'Mã PIN không hợp lệ.',
  'Incorrect current PIN.': 'Mã PIN hiện tại không đúng.',
  'Failed to export backup.': 'Xuất bản sao lưu thất bại.',
  'Failed to import backup.': 'Nhập bản sao lưu thất bại.',
  'Settings and Security': 'Cài đặt và Bảo mật',
  'Close settings sheet': 'Đóng bảng cài đặt',
  'Close settings': 'Đóng Cài đặt',
  'Build Flavor: {flavor} • Multi-Profile: {status}': 'Phiên bản: {flavor} • Đa hồ sơ: {status}',
  Language: 'Ngôn ngữ',
  Appearance: 'Giao diện',
  System: 'Theo hệ thống',
  Light: 'Sáng',
  Dark: 'Tối',
  'Do Not Disturb': 'Không làm phiền',
  'Silence incoming notification banners': 'Tắt banner thông báo đến',
  'Privacy Shield (FLAG_SECURE)': 'Lá chắn riêng tư (FLAG_SECURE)',
  'Hide chats in Android Recents & block screenshots':
    'Ẩn chat trong màn hình Gần đây của Android & chặn chụp màn hình',
  'Background Message Sync': 'Đồng bộ tin nhắn nền',
  'Foreground service keep-alive for instant web messages':
    'Dịch vụ chạy nền trước giữ kết nối để nhận tin nhắn web tức thì',
  'Disabled on Play Store flavor per background policy':
    'Bị tắt trên bản Play Store theo chính sách chạy nền',
  'App PIN & Biometric Lock': 'Khóa ứng dụng bằng PIN & sinh trắc học',
  'Set 4 to 8 digit PIN': 'Đặt mã PIN từ 4 đến 8 chữ số',
  'Set 4–8 digit PIN': 'Đặt mã PIN 4–8 số',
  'Enable PIN': 'Bật PIN',
  'Current PIN to disable': 'Mã PIN hiện tại để tắt',
  'Enter current PIN to disable': 'Nhập mã PIN hiện tại để tắt',
  'Disable PIN': 'Tắt PIN',
  'Lock App Immediately': 'Khóa ứng dụng ngay',
  'Backup Export / Import': 'Xuất / Nhập bản sao lưu',
  'Export JSON': 'Xuất JSON',
  'Import JSON': 'Nhập JSON',
  'Backup JSON payload': 'Nội dung JSON sao lưu',
  'Exported backup JSON appears here, or paste backup JSON to import...':
    'JSON sao lưu đã xuất sẽ hiện ở đây, hoặc dán JSON sao lưu để nhập...',
  'Reset {name} Session': 'Đặt lại phiên {name}',
  'Clears cookies and storage only for this isolated ProfileStore partition.':
    'Chỉ xóa cookie và dữ liệu lưu trữ của phân vùng ProfileStore riêng biệt này.',

  // Lock screen
  'Incorrect PIN. Please try again.': 'Mã PIN không đúng. Vui lòng thử lại.',
  'Biometric verification failed. Enter your PIN.':
    'Xác thực sinh trắc học thất bại. Hãy nhập mã PIN.',
  'Unlock OneChatApp': 'Mở khóa OneChatApp',
  'OneChatApp Locked': 'OneChatApp đã khóa',
  'Authenticate with biometrics or your PIN to resume chats.':
    'Xác thực bằng sinh trắc học hoặc mã PIN để tiếp tục trò chuyện.',
  'Enter PIN': 'Nhập mã PIN',
  'Unlock with Biometrics': 'Mở khóa bằng sinh trắc học',

  // Help sheet
  'Help and Quick Guide': 'Trợ giúp và Hướng dẫn nhanh',
  'Close help sheet': 'Đóng bảng trợ giúp',
  'OneChatApp Mobile Guide (v1.1.2)': 'Hướng dẫn OneChatApp Mobile (v1.1.2)',
  'Close help': 'Đóng Trợ giúp',
  'Link Phone Account (Same-Phone & PC Relay)':
    'Liên kết tài khoản điện thoại (cùng máy & chuyển tiếp từ PC)',
  'Tap **Link** in the top bar to sign into Telegram, Discord, Zalo, or WhatsApp directly via the native app installed on this phone—or approve Desktop OneChatApp logins from **PC LAN Sync** without pointing a second camera.':
    'Chạm **Liên kết** trên thanh trên cùng để đăng nhập Telegram, Discord, Zalo hoặc WhatsApp trực tiếp qua ứng dụng đã cài trên điện thoại này—hoặc duyệt đăng nhập OneChatApp trên máy tính từ **Đồng bộ LAN với PC** mà không cần dùng camera thứ hai.',
  'Focus Mode vs Desktop Mode (Zalo / WhatsApp / Messenger)':
    'Chế độ Tập trung và Chế độ Máy tính (Zalo / WhatsApp / Messenger)',
  'Tap the mode chip in the top bar to switch between **Desktop** (full pan/pinch-zoom canvas—ideal for scanning login QR codes) and **Focus** (single-column phone layout with the **Chats** list toggle).':
    'Chạm nút chế độ trên thanh trên cùng để chuyển giữa **Máy tính** (toàn khung, kéo/chụm để thu phóng—lý tưởng để quét mã QR đăng nhập) và **Tập trung** (bố cục một cột cho điện thoại với nút bật/tắt danh sách **Trò chuyện**).',
  'Edit or Remove Any Chat Service': 'Sửa hoặc xóa bất kỳ dịch vụ chat nào',
  'Tap the pencil icon on the active service tab in the bottom dock, open the top-right **⋮** menu → **Remove Service**, or manage services inside the **Workspaces** sheet.':
    'Chạm biểu tượng bút chì trên thẻ dịch vụ đang mở ở thanh dưới, mở menu **⋮** ở góc trên bên phải → **Xóa dịch vụ**, hoặc quản lý dịch vụ trong bảng **Bàn làm việc**.',
  '1-Tap Cross-Chat Photo & PDF Forwarding': 'Chuyển tiếp ảnh & PDF giữa các chat chỉ với 1 chạm',
  'Long-press any photo in a chat (or use Android **Share → OneChatApp**) to arm it on the **Shared Media Shelf**. Then tap the paperclip button in another chat to attach it in 1 tap!':
    'Nhấn giữ ảnh bất kỳ trong chat (hoặc dùng **Chia sẻ → OneChatApp** của Android) để chuẩn bị đính kèm trên **Kệ tệp**. Sau đó chạm nút kẹp giấy ở chat khác để đính kèm chỉ với 1 chạm!',
  'Foldable / Tablet Split View & PC LAN QR Sync':
    'Chia khung trên máy gập / máy tính bảng & Đồng bộ QR LAN với PC',
  'Use **⋮ → Split View** on wide screens to run two chats side-by-side, or tap the **QR** icon to pair with OneChatApp Desktop over encrypted Wi-Fi.':
    'Dùng **⋮ → Chia khung** trên màn hình rộng để mở hai chat cạnh nhau, hoặc chạm biểu tượng **QR** để ghép đôi với OneChatApp Desktop qua Wi-Fi được mã hóa.',
  'Hard Reload Active Chat': 'Tải lại hoàn toàn chat đang mở',

  // PC LAN Sync sheet
  'Camera scanning is unavailable in this environment. Paste the Desktop pairing JSON below.':
    'Không thể quét bằng camera trong môi trường này. Hãy dán JSON ghép đôi từ máy tính vào bên dưới.',
  'Camera permission was denied or no camera was found. Paste the pairing JSON below.':
    'Quyền camera bị từ chối hoặc không tìm thấy camera. Hãy dán JSON ghép đôi vào bên dưới.',
  'PC LAN Sync': 'Đồng bộ LAN với PC',
  'Close PC LAN Sync': 'Đóng Đồng bộ LAN với PC',
  'PC ↔ Android Local Wi-Fi Sync': 'Đồng bộ PC ↔ Android qua Wi-Fi nội bộ',
  'Zero-cloud pinned TLS transfer for workspaces, snippets, and shelf files.':
    'Truyền bàn làm việc, tin nhắn mẫu và tệp trên Kệ tệp qua TLS ghim chứng chỉ, không qua đám mây.',
  'Close LAN Sync sheet': 'Đóng bảng Đồng bộ LAN',
  'Pair with Desktop OneChatApp': 'Ghép đôi với OneChatApp trên máy tính',
  'Stop Scanner': 'Dừng quét',
  'Scan QR Camera': 'Quét QR bằng camera',
  'Point camera at Desktop LAN Sync QR code': 'Hướng camera vào mã QR Đồng bộ LAN trên máy tính',
  'Or paste Desktop Pairing JSON': 'Hoặc dán JSON ghép đôi từ máy tính',
  'Connecting...': 'Đang kết nối...',
  'Connect to PC': 'Kết nối với PC',
  'Pinned TLS • {host}': 'TLS đã ghim • {host}',
  'Refresh PC shelf': 'Làm mới Kệ tệp trên PC',
  'Disconnect from PC': 'Ngắt kết nối khỏi PC',
  Disconnect: 'Ngắt kết nối',
  'Sync Workspaces & Snippets from PC': 'Đồng bộ bàn làm việc & tin nhắn mẫu từ PC',
  'Approve Desktop Login from This Phone': 'Duyệt đăng nhập trên máy tính từ điện thoại này',
  'Load PC Services': 'Tải dịch vụ từ PC',
  'Tap **Load PC Services** to fetch Desktop chats and approve PC logins using the apps installed on this phone.':
    'Chạm **Tải dịch vụ từ PC** để lấy danh sách chat trên máy tính và duyệt đăng nhập PC bằng các ứng dụng đã cài trên điện thoại này.',
  'Link via Phone App': 'Liên kết qua ứng dụng điện thoại',
  'PC Shared Shelf ({count})': 'Kệ tệp trên PC ({count})',
  'No files currently staged on your PC Shared Shelf.': 'Hiện chưa có tệp nào trên Kệ tệp của PC.',
  'Pull to Phone': 'Tải về điện thoại',
  'Phone Shared Shelf ({count})': 'Kệ tệp trên điện thoại ({count})',
  'Stage photos or files in your Phone Shelf to send them to your PC.':
    'Thêm ảnh hoặc tệp vào Kệ tệp trên điện thoại để gửi sang PC.',
  'Send to PC': 'Gửi sang PC',

  // Shared Media Shelf sheet
  'Shared Media Shelf': 'Kệ tệp',
  'Close Shared Media Shelf': 'Đóng Kệ tệp',
  'Stage files once and attach into Zalo, Telegram, Messenger, or Slack.':
    'Thêm tệp một lần rồi đính kèm vào Zalo, Telegram, Messenger hoặc Slack.',
  'Pick Files': 'Chọn tệp',
  'Close shelf sheet': 'Đóng bảng Kệ tệp',
  'Armed: Tap 📎 inside any chat to attach immediately':
    'Đã sẵn sàng: Chạm 📎 trong bất kỳ chat nào để đính kèm ngay',
  'Your Shared Media Shelf is empty': 'Kệ tệp đang trống',
  'Tap Pick Files or pull items from your PC over LAN Sync.':
    'Chạm Chọn tệp hoặc lấy tệp từ PC qua Đồng bộ LAN.',
  'Armed (Disarm)': 'Đã sẵn sàng (Hủy)',
  'Arm 1-Tap Attach': 'Sẵn sàng đính kèm 1 chạm',

  // Viewport stage
  '{name} is Hibernating': '{name} đang ngủ',
  'WebView instance suspended to conserve mobile RAM and battery.':
    'WebView đã tạm dừng để tiết kiệm RAM và pin.',
  'Chat Sidebar Visible': 'Đang hiện danh sách chat',
  'Conversation Focused': 'Đang tập trung vào cuộc trò chuyện',
  'Armed ({name}): Tap 📎 inside any chat to attach immediately':
    'Đã sẵn sàng ({name}): Chạm 📎 trong bất kỳ chat nào để đính kèm ngay',
  Disarm: 'Hủy sẵn sàng',
  'Find in chat...': 'Tìm trong chat...',
  'Find in active chat': 'Tìm trong chat đang mở',
  'Previous match': 'Kết quả trước',
  'Next match': 'Kết quả tiếp theo',
  'Close find bar': 'Đóng thanh tìm kiếm',
  'No services in this workspace yet': 'Chưa có dịch vụ nào trong bàn làm việc này',
  'Add Zalo, Telegram, Messenger, WhatsApp, Discord, Slack, or a custom HTTPS URL.':
    'Thêm Zalo, Telegram, Messenger, WhatsApp, Discord, Slack hoặc một URL HTTPS tùy chỉnh.',
  'Add First Service': 'Thêm dịch vụ đầu tiên',
  'Resize split view panes': 'Thay đổi kích thước khung chia',

  // Phone link sheet
  'Native App': 'Ứng dụng gốc',
  '⚡ 1-Tap Confirm in Telegram App (QR Deep-Link)':
    '⚡ Xác nhận 1 chạm trong ứng dụng Telegram (liên kết QR)',
  '⚡ 1-Tap Link Account into OneChatApp': '⚡ Liên kết tài khoản vào OneChatApp chỉ với 1 chạm',
  'Verifying QR & Linking...': 'Đang xác minh QR & liên kết...',
  'Link Phone Account': 'Liên kết tài khoản điện thoại',
  'Close phone link sheet': 'Đóng bảng liên kết điện thoại',
  'Link Account into OneChatApp': 'Liên kết tài khoản vào OneChatApp',
  'Sign into OneChatApp using the messenger already logged in on this phone.':
    'Đăng nhập OneChatApp bằng ứng dụng nhắn tin đã đăng nhập sẵn trên điện thoại này.',
  'Add or select a messaging service first to link it with an installed phone app.':
    'Hãy thêm hoặc chọn một dịch vụ nhắn tin trước để liên kết với ứng dụng đã cài trên điện thoại.',
  'Installed on this phone ✓ ({app})': 'Đã cài trên điện thoại này ✓ ({app})',
  'App not detected on phone': 'Không tìm thấy ứng dụng trên điện thoại',
  '✓ Account Linked & Signed In Inside OneChatApp':
    '✓ Đã liên kết & đăng nhập tài khoản trong OneChatApp',
  '{name} is already active inside OneChatApp. You can return to your chats right away.':
    '{name} đã hoạt động trong OneChatApp. Bạn có thể quay lại cuộc trò chuyện ngay.',
  'Return to Chat': 'Quay lại chat',
  '{app} Live Login QR': 'QR đăng nhập trực tiếp của {app}',
  'Ready for 1-Tap Link ✓': 'Sẵn sàng liên kết 1 chạm ✓',
  'Waiting for login QR code inside WebView': 'Đang chờ mã QR đăng nhập trong WebView',
  'Refresh QR': 'Làm mới QR',
  'Live {app} login QR': 'QR đăng nhập trực tiếp của {app}',
  'Capturing QR...': 'Đang chụp QR...',
  'QR not ready yet': 'QR chưa sẵn sàng',
  'Tap Refresh QR once QR appears in chat': 'Chạm Làm mới QR khi mã QR xuất hiện trong chat',
  '📲 Sign In by Phone Number (Get 5-Digit Code in Telegram Notification)':
    '📲 Đăng nhập bằng số điện thoại (nhận mã 5 số qua thông báo Telegram)',
  'Zalo Web Live Login QR': 'QR đăng nhập trực tiếp Zalo Web',
  'Ready for 1-Tap Link ✓ (Gallery backup included)':
    'Sẵn sàng liên kết 1 chạm ✓ (kèm bản lưu dự phòng trong Thư viện ảnh)',
  'Opens Zalo directly & saves QR to Gallery as backup (2m).':
    'Mở Zalo trực tiếp & lưu QR vào Thư viện ảnh để dự phòng (2 phút).',
  'Live Zalo Web login QR': 'QR đăng nhập trực tiếp Zalo Web',
  'Capturing Zalo QR...': 'Đang chụp QR Zalo...',
  'Waiting for QR': 'Đang chờ QR',
  'QR ready — Gallery scan backup enabled': 'QR sẵn sàng — đã bật dự phòng quét từ Thư viện ảnh',
  'Linking via Zalo...': 'Đang liên kết qua Zalo...',
  '📲 Open Zalo Confirm / Save QR #1 to Gallery':
    '📲 Mở Zalo để xác nhận / Lưu QR #1 vào Thư viện ảnh',
  'OneChatApp sends the login QR directly to Zalo AND saves it as the #1 newest photo in Gallery (with a top notification reminder).':
    'OneChatApp gửi QR đăng nhập thẳng tới Zalo VÀ lưu thành ảnh mới nhất #1 trong Thư viện ảnh (kèm thông báo nhắc ở trên cùng).',
  'If Zalo opens its main screen instead of the confirm dialog: tap [QR icon] (top-right in Zalo) → **Chọn ảnh có sẵn** (pick 1st QR photo) → **Đăng nhập**, then tap the OneChatApp notification to return!':
    'Nếu Zalo mở màn hình chính thay vì hộp thoại xác nhận: chạm [biểu tượng QR] (góc trên bên phải trong Zalo) → **Chọn ảnh có sẵn** (chọn ảnh QR đầu tiên) → **Đăng nhập**, rồi chạm thông báo OneChatApp để quay lại!',
  'Continue with Phone & Password Inside OneChatApp':
    'Tiếp tục bằng số điện thoại & mật khẩu trong OneChatApp',
  'Save QR & Open Zalo in Split-Screen': 'Lưu QR & mở Zalo ở chế độ chia đôi màn hình',
  'WhatsApp Live Login QR': 'QR đăng nhập trực tiếp WhatsApp',
  'Captures wa.me linked-devices deep link from WhatsApp Web.':
    'Lấy liên kết thiết bị liên kết wa.me từ WhatsApp Web.',
  'Live WhatsApp Web login QR': 'QR đăng nhập trực tiếp WhatsApp Web',
  'Tap Refresh QR or use 8-Char Phone Code below':
    'Chạm Làm mới QR hoặc dùng mã điện thoại 8 ký tự bên dưới',
  '⚡ 1-Tap Link via WhatsApp App': '⚡ Liên kết 1 chạm qua ứng dụng WhatsApp',
  'Or Link with Phone Number (8-Char Code)': 'Hoặc liên kết bằng số điện thoại (mã 8 ký tự)',
  'Enter your WhatsApp number below to generate an 8-character code directly inside OneChatApp without needing a second camera.':
    'Nhập số WhatsApp của bạn bên dưới để tạo mã 8 ký tự ngay trong OneChatApp mà không cần camera thứ hai.',
  'WhatsApp phone number with country code': 'Số điện thoại WhatsApp kèm mã quốc gia',
  'Generating Code...': 'Đang tạo mã...',
  'Generate 8-Char Link Code': 'Tạo mã liên kết 8 ký tự',
  'Enter this code in WhatsApp → Linked Devices:':
    'Nhập mã này trong WhatsApp → Thiết bị liên kết:',
  'Open WhatsApp to Confirm Code': 'Mở WhatsApp để xác nhận mã',
  'Capture QR & Split-Screen': 'Chụp QR & chia đôi màn hình',
  '**Step 1:** Close this sheet and enter your email/phone on the sign-in screen inside OneChatApp.':
    '**Bước 1:** Đóng bảng này và nhập email/số điện thoại trên màn hình đăng nhập trong OneChatApp.',
  '**Step 2:** When prompted for 2FA / Authenticator approval, tap below (or tap your push notification) to approve, then return to OneChatApp.':
    '**Bước 2:** Khi được yêu cầu xác thực 2 lớp / phê duyệt bằng Authenticator, chạm nút bên dưới (hoặc chạm thông báo đẩy) để phê duyệt, rồi quay lại OneChatApp.',
  'Continue Sign-In Inside OneChatApp': 'Tiếp tục đăng nhập trong OneChatApp',
  'Open Microsoft Authenticator': 'Mở Microsoft Authenticator',
  'Open Authenticator / Native App to Approve 2FA':
    'Mở Authenticator / ứng dụng gốc để phê duyệt xác thực 2 lớp',
  '🔄 Webpage Not Loading? Switch to teams.microsoft.com':
    '🔄 Trang không tải được? Chuyển sang teams.microsoft.com',
  'Captured login QR preview': 'Xem trước QR đăng nhập đã chụp',
  'Other Actions': 'Thao tác khác',
  'Open in Split-Screen': 'Mở ở chế độ chia đôi màn hình',
  'Open Installed Native App': 'Mở ứng dụng gốc đã cài',

  // Store toasts (static strings are translated when rendered; dynamic ones via placeholders)
  'Add at least 2 services in this workspace for Split View.':
    'Cần ít nhất 2 dịch vụ trong bàn làm việc này để chia khung.',
  'App PIN lock disabled': 'Đã tắt khóa PIN ứng dụng',
  'App PIN lock enabled': 'Đã bật khóa PIN ứng dụng',
  'At least one workspace is required.': 'Cần có ít nhất một bàn làm việc.',
  'Background sync is only available on the Sideload APK flavor.':
    'Đồng bộ nền chỉ có trên bản Sideload APK.',
  'Background sync enabled': 'Đã bật đồng bộ nền',
  'Background sync disabled': 'Đã tắt đồng bộ nền',
  'Backup JSON generated': 'Đã tạo JSON sao lưu',
  'Backup imported': 'Đã nhập bản sao lưu',
  'Configure a PIN in Settings before locking.':
    'Hãy thiết lập mã PIN trong Cài đặt trước khi khóa.',
  'Connect to Desktop LAN Sync first.': 'Hãy kết nối Đồng bộ LAN với máy tính trước.',
  'Copied to Android clipboard': 'Đã sao chép vào khay nhớ tạm Android',
  'Could not insert text': 'Không thể chèn văn bản',
  'Could not switch login method — try reloading the chat.':
    'Không thể đổi phương thức đăng nhập — hãy thử tải lại chat.',
  'Disconnected from PC LAN Sync': 'Đã ngắt kết nối Đồng bộ LAN với PC',
  'Do Not Disturb enabled': 'Đã bật Không làm phiền',
  'Do Not Disturb off': 'Đã tắt Không làm phiền',
  'Inserted snippet into active chat': 'Đã chèn tin nhắn mẫu vào chat đang mở',
  'Opened Android Share Sheet': 'Đã mở bảng Chia sẻ của Android',
  'Privacy Shield (FLAG_SECURE) enabled': 'Đã bật Lá chắn riêng tư (FLAG_SECURE)',
  'Privacy Shield disabled': 'Đã tắt Lá chắn riêng tư',
  'Reloading service...': 'Đang tải lại dịch vụ...',
  'Select a chat service first.': 'Hãy chọn một dịch vụ chat trước.',
  'Sent item to PC Shared Shelf': 'Đã gửi tệp sang Kệ tệp trên PC',
  'Service hibernated to free RAM': 'Dịch vụ đã ngủ để giải phóng RAM',
  'Service session cleared': 'Đã xóa phiên của dịch vụ',
  'Service updated': 'Đã cập nhật dịch vụ',
  'Shelf attachment disarmed': 'Đã hủy sẵn sàng đính kèm từ Kệ tệp',
  'Snippet saved': 'Đã lưu tin nhắn mẫu',
  'Split View enabled': 'Đã bật chia khung',
  'Switched Microsoft Teams to teams.microsoft.com/v2/':
    'Đã chuyển Microsoft Teams sang teams.microsoft.com/v2/',
  'Switched Telegram to Phone Number login (5-digit code will arrive in your Telegram app notification)':
    'Đã chuyển Telegram sang đăng nhập bằng số điện thoại (mã 5 số sẽ được gửi qua thông báo của ứng dụng Telegram)',
  'Switched login method.': 'Đã đổi phương thức đăng nhập.',
  'Switched to QR code login.': 'Đã chuyển sang đăng nhập bằng mã QR.',
  'Synced workspaces & snippets from PC': 'Đã đồng bộ bàn làm việc & tin nhắn mẫu từ PC',
  'Unable to copy shelf item': 'Không thể sao chép tệp trên Kệ tệp',
  'Unable to share shelf item': 'Không thể chia sẻ tệp trên Kệ tệp',
  'Workspace removed': 'Đã xóa bàn làm việc',
  '✓ Account linked and active inside OneChatApp!':
    '✓ Tài khoản đã được liên kết và hoạt động trong OneChatApp!',
  'Created workspace "{name}"': 'Đã tạo bàn làm việc "{name}"',
  'Added {name}': 'Đã thêm {name}',
  'Removed {name}': 'Đã xóa {name}',
  'Mode: {mode}': 'Chế độ: {mode}',
  'Muted {name}': 'Đã tắt tiếng {name}',
  'Unmuted {name}': 'Đã bật tiếng {name}',
  'Connected to {name}': 'Đã kết nối với {name}',
  'Pulled {name} to Phone Shelf': 'Đã tải {name} về Kệ tệp trên điện thoại',
} as const;

/**
 * English source strings that have a Vietnamese translation.
 */
export type MobileTranslationKey = keyof typeof vi;

/**
 * Translator function bound to a language, as returned by `useMobileT()`.
 */
export type MobileTranslate = (key: MobileTranslationKey, vars?: TranslationVars) => string;

const VI_DICTIONARY: Readonly<Record<string, string>> = vi;

/**
 * Replaces `{name}`-style placeholders with values from `vars`. Unknown placeholders are kept.
 */
export function format(text: string, vars?: TranslationVars): string {
  if (!vars) {
    return text;
  }
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  );
}

/**
 * Translates an English source string. Returns the (formatted) English key when the language
 * is English or no Vietnamese translation exists.
 */
export function translate(
  language: MobileLanguage | undefined,
  key: MobileTranslationKey,
  vars?: TranslationVars,
): string {
  const text = language === 'vi' ? (VI_DICTIONARY[key] ?? key) : key;
  return format(text, vars);
}

/**
 * Loosely translates a runtime message (e.g. a store toast) when it exactly matches a
 * dictionary key; any other text is returned unchanged.
 */
export function translateMessage(language: MobileLanguage | undefined, message: string): string {
  if (language !== 'vi') {
    return message;
  }
  return VI_DICTIONARY[message] ?? message;
}

/**
 * Detects the preferred UI language from `navigator.language` / `navigator.languages`.
 * Returns `'vi'` when the system language (or the first preferred language) is Vietnamese,
 * else `'en'`.
 */
export function detectMobileLanguage(): MobileLanguage {
  if (typeof navigator === 'undefined') {
    return 'en';
  }
  const candidates: unknown[] = [
    navigator.language,
    Array.isArray(navigator.languages) ? navigator.languages[0] : undefined,
  ];
  const isVietnamese = candidates.some(
    (value) => typeof value === 'string' && value.toLowerCase().startsWith('vi'),
  );
  return isVietnamese ? 'vi' : 'en';
}

/**
 * Renders a translated string containing `**bold**` markers as a fragment with `<strong>` runs.
 */
export function renderRichText(text: string): React.ReactElement {
  const segments = text
    .split(/\*\*(.+?)\*\*/g)
    .map((part, index) => (index % 2 === 1 ? React.createElement('strong', null, part) : part))
    .filter((part) => part !== '');
  return React.createElement(React.Fragment, null, ...segments);
}
