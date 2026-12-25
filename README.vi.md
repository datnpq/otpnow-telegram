<div align="center">

<img src="docs/assets/banner.gif" alt="OTP Now: bot Telegram bán số nhận SMS tạm thời, nạp bằng USDT" width="100%">

<br><br>

[![CI](https://github.com/datnpq/otpnow-telegram/actions/workflows/ci.yml/badge.svg)](https://github.com/datnpq/otpnow-telegram/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-7c5cff.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A5%2022.13-3ddc97.svg)](package.json)
[![Dependencies](https://img.shields.io/badge/runtime%20dependencies-0-2aabee.svg)](package.json)

**Bot Telegram nhỏ gọn, dễ đọc: bán số nhận SMS tạm thời và nhận thanh toán USDT.**<br>
Minh hoạ cách xử lý tiền thật và API không ổn định mà không làm thất thoát.

[English](README.md) · **Tiếng Việt**

</div>

> [!IMPORTANT]
> **Chỉ dành cho học tập và nghiên cứu.** Không dùng để lừa đảo, spam, tạo tài khoản ảo hoặc hàng loạt, hay xác minh dịch vụ tài chính, định danh, viễn thông, cơ quan nhà nước. Người vận hành tự chịu trách nhiệm trước pháp luật và điều khoản của nhà cung cấp. Xem [tuyên bố miễn trừ](DISCLAIMER.md#tiếng-việt). Không liên kết với SMSPool hay Telegram.

## 🎬 Demo

<table>
<tr>
<td align="center" width="50%"><b>🔎 Gõ để tìm dịch vụ và quốc gia</b><br><br><img src="docs/assets/demo-vi.gif" alt="Tìm dịch vụ và quốc gia bằng giao diện tiếng Việt" width="330"></td>
<td align="center" width="50%"><b>📱 Mua số, nhận mã</b><br><br><img src="docs/assets/demo-buy.gif" alt="Mua số và nhận mã" width="330"></td>
</tr>
<tr>
<td align="center"><b>💳 Nạp USDT</b><br><br><img src="docs/assets/demo-topup.gif" alt="Tạo yêu cầu nạp và được cộng tiền" width="330"></td>
<td align="center"><b>↩️ Huỷ là hoàn tiền</b><br><br><img src="docs/assets/demo-refund.gif" alt="Huỷ đơn và nhận lại tiền" width="330"></td>
</tr>
</table>

<sub>Ghi từ chính code của bot chạy với server giả lập, vẽ lại theo phong cách Telegram. Mọi số điện thoại, mã và ví đều là dữ liệu mẫu.</sub>

## ✨ Tính năng

- 🌍 Toàn bộ danh mục SMSPool: hơn 1.400 dịch vụ, tìm kiếm được, quốc gia xếp theo giá
- 🔀 Nguồn số thứ hai (tuỳ chọn): thêm `HEROSMS_API_KEY` để khách so giá hai máy chủ
- 📷 Mã QR địa chỉ ví khi nạp tiền, bot tự tạo; phí chuyển do người nạp chịu
- 🎨 Giao diện chỉn chu: ảnh bìa, nút màu, lịch sử ví, trang hướng dẫn
- ⏸ Chế độ tạm dừng (`PAUSED` hoặc `/pause`) và danh sách nước không bán (`BLOCKED_COUNTRIES`, mặc định `TH`)
- 📈 Giá, tồn kho và tỉ lệ thành công theo thời gian thực; chọn *rẻ nhất* hoặc *tỉ lệ cao nhất*
- ⚡️ Mã tự hiện trong chat, chạm một lần để sao chép
- ↩️ Tự động hoàn tiền khi không có mã, huỷ đơn hoặc hết hàng
- 💳 USDT BEP20 và TRC20 về thẳng ví của bạn, **không cần private key trên server**
- 🛡 Bắt buộc đồng ý điều khoản, chặn dịch vụ nhạy cảm, giới hạn đơn, chống spam, khoá người dùng
- 📦 Không phụ thuộc thư viện ngoài, không cần `npm install`

## 🚀 Bắt đầu nhanh

Cần [Node.js](https://nodejs.org) 22.13+ (hoặc Docker), token từ [@BotFather](https://t.me/BotFather) và [API key SMSPool](https://www.smspool.net/my/settings) còn số dư.

```bash
git clone https://github.com/datnpq/otpnow-telegram.git
cd otpnow-telegram
cp .env.example .env
```

Điền `.env`, kiểm tra kết nối (không mua gì cả) rồi chạy:

```bash
npm run check
```

```bash
npm start
```

Hoặc dùng Docker:

```bash
docker compose up -d --build
```

Cuối cùng, gửi `/id` cho bot, điền số nhận được vào `ADMIN_IDS` rồi khởi động lại.

### ☁️ Chạy 24/7 trên Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/datnpq/otpnow-telegram)

Hoặc từ bản clone:

```bash
npm install
```

```bash
npx wrangler deploy
```

Thêm `TELEGRAM_BOT_TOKEN`, `SMSPOOL_API_KEY` và địa chỉ ví trong **Worker → Settings → Variables and Secrets**, rồi **mở URL của Worker một lần** để kết nối với Telegram. Dữ liệu nằm trong SQLite của Durable Object, khôi phục được về bất kỳ thời điểm nào trong 30 ngày gần nhất. Nên đặt `TRON_API_KEY`, vì các Worker dùng chung IP nên dễ bị TronGrid giới hạn.

Mỗi token chỉ chạy **một** nơi: Cloudflare hoặc server riêng.

> [!WARNING]
> Chỉ dùng ví **do bạn giữ khoá**. Đừng dán địa chỉ nạp mà website khác hoặc sàn tạo ra cho một lần thanh toán: tiền gửi vào đó về sau có thể mất.

## 🧠 Cách hoạt động

**Mua số.** Trừ tiền trước, rồi gọi SMSPool với một `Idempotency-Key`. Nếu mạng lỗi giữa chừng, kết quả được coi là *chưa rõ* và bot gửi lại với đúng khoá đó, nên không bao giờ mua hai lần. Chỉ hoàn tiền khi chắc chắn thất bại, hoặc sau 10 phút không có phản hồi rõ ràng (kèm cảnh báo cho admin). HeroSMS không có khoá này nên bot không bao giờ hỏi lại lần hai: khách được hoàn tiền ngay, còn số lỡ mua sẽ được HeroSMS tự hoàn sau 20 phút.

**Nạp tiền.** Mỗi yêu cầu có một số tiền duy nhất, ví dụ `10.002641` thay vì `10`. Khi đúng số đó về ví, bot biết là của ai. Bot kiểm tra địa chỉ contract USDT nên token giả không qua được. Chuyển trễ vẫn được tự động cộng trong 24 giờ; chuyển sai số tiền thì admin nhận cảnh báo.

Sơ đồ chi tiết nằm trong [README tiếng Anh](README.md#-how-it-works), cấu hình đầy đủ trong [`.env.example`](.env.example).

## 🛠 Lệnh admin

| Lệnh | Tác dụng |
|---|---|
| `/pause` · `/resume` | Tạm dừng hoặc mở lại việc mua số và nạp tiền; đơn đang mở vẫn chạy, admin vẫn thử được |
| `/stats` | Người dùng, số dư đang nợ khách, doanh thu, số dư nhà cung cấp |
| `/balances [TRANG]` | Danh sách khách còn số dư, nhiều nhất trước |
| `/user ID` | Số dư và biến động gần đây |
| `/credit ID SỐ_TIỀN` | Cộng tiền (số âm để trừ) |
| `/alerts` | Bật/tắt từng loại thông báo của riêng bạn; báo số dư nhà cung cấp thấp mặc định tắt |
| `/unmatched` | Khoản nạp chưa rõ của ai, kèm nút cho từng người có khả năng đã trả |
| `/assign TXID USER_ID` | Gán khoản nạp chưa khớp cho người dùng, chỉ một lần |
| `/ban ID` · `/unban ID` | Khoá hoặc mở khoá |

## 🤝 Đóng góp

Xem [CONTRIBUTING.md](CONTRIBUTING.md). Lỗ hổng bảo mật vui lòng báo riêng theo [SECURITY.md](SECURITY.md). Nếu dự án có ích, một ⭐ sẽ giúp nhiều người tìm thấy hơn.

## 📄 Giấy phép

[MIT](LICENSE), kèm [tuyên bố miễn trừ](DISCLAIMER.md).
