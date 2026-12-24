const en = {
  terms: `📜 <b>Before you start</b>

By using this bot you confirm that:
• you use numbers only for lawful purposes and respect the rules of the service you verify with;
• you will not use them for fraud, spam, impersonation, mass or fake accounts;
• you will not verify banking, payment, identity, telecom or government services;
• you are not a sanctioned person or in a sanctioned region;
• numbers are temporary: never protect an important account with one.

Orders are logged per user, and abuse leads to a ban.`,
  accept: '✅ I agree',
  home: (name, balance) => `⚡️ <b>OTP Now</b>\n\nHi ${name}! Get a temporary number and receive your code right here.\n\n💰 Balance: <b>${balance}</b>\n↩️ No code? You are refunded automatically.`,
  buy: '📱 Buy a number', topup: '💳 Add funds', orders: '📦 My orders', language: '🌐 Tiếng Việt', support: '💬 Support',
  back: '⬅️ Back', menu: '🏠 Menu', refresh: '🔄 Refresh',
  pickService: '📱 <b>Choose a service</b>\n\nPick one below or <b>type its name</b> to search the whole list.',
  results: (q) => `🔎 Results for “${q}”`, noResults: (q) => `😕 Nothing found for “${q}”. Try another name.`,
  pickCountry: (s) => `🌍 <b>${s}</b>\n\nChoose a country (cheapest first) or <b>type its name</b>.`,
  noCountries: '😕 This service is not available right now.',
  confirm: ({ service, country, success, stock, balance }) => `🧾 <b>${service}</b>\n${country}\n\n${success === null ? '' : `📈 Success rate: <b>${success}%</b>\n`}${stock === null ? '' : `📦 In stock: <b>${stock}</b>\n`}💰 Balance: <b>${balance}</b>\n\n↩️ Automatic refund if no code arrives.`,
  cheap: (p) => `💸 Cheapest · ${p}`, best: (p) => `⭐ Best success · up to ${p}`, only: (p) => `✅ Buy · ${p}`,
  server: (n, p, best) => `${n === 1 ? '1️⃣' : '2️⃣'} Server ${n}${best ? ' · best success · up to' : ' ·'} ${p}`,
  buying: '⏳ Getting your number…', buyingLong: '⏳ The provider is slow. Your number, or a refund, will follow shortly.',
  expiredQuote: 'This price has expired. Please choose again.', limit: (n) => `You can have at most ${n} active orders.`,
  poor: (need) => `Not enough balance: this costs ${need}.`,
  failed: { stock: '😕 No number was available at this price. You were <b>not charged</b>.', unavailable: '🛠 Temporarily unavailable. You were <b>not charged</b>.' },
  order: {
    active: ({ service, country, phone, minutes }) => `📲 <b>${service}</b> · ${country}\n\n<code>${phone}</code>\n\n⏳ Waiting for the code… about ${minutes} min left.\nIt will appear here automatically.`,
    completed: ({ service, country, phone, code, sms }) => `✅ <b>${service}</b> · ${country}\n\n📞 <code>${phone}</code>\n🔑 <code>${code}</code>${sms ? `\n\n💬 <i>${sms}</i>` : ''}`,
    refunded: ({ service, country, price }) => `↩️ <b>${service}</b> · ${country}\n\nNo code was received. <b>${price}</b> is back in your balance.`,
    buying: ({ service, country }) => `⏳ <b>${service}</b> · ${country}\n\nGetting your number…`,
  },
  codeArrived: (service, code) => `🔔 Your <b>${service}</b> code: <code>${code}</code>`,
  copyPhone: '📋 Copy number', copyCode: (c) => `📋 ${c}`, cancel: '✖️ Cancel & refund', again: '🔁 Buy again',
  tooEarly: 'It cannot be cancelled yet. Try again in a minute or two.', closed: 'This order is already closed.',
  noOrders: '📦 You have no orders yet.', ordersTitle: '📦 <b>Your latest orders</b>',
  pickNetwork: (b) => `💳 <b>Add funds with USDT</b>\n\n💰 Balance: <b>${b}</b>\n\nChoose a network:`,
  noNetworks: '💳 Payments are not configured yet. Please contact support.',
  pickAmount: (net, min, max) => `💵 <b>${net}</b>\n\nChoose an amount or type one (${min} – ${max}).`,
  badAmount: (min, max) => `Enter an amount between ${min} and ${max}, for example 25.`,
  deposit: ({ network, amount, address, minutes }) => `💳 <b>Pay with USDT</b>\n\nNetwork: <b>${network}</b>\nAmount that must arrive:\n<code>${amount}</code> USDT\nAddress (or scan the QR code):\n<code>${address}</code>\n\n⏳ Time left: ${minutes} min\n\n⚠️ The <b>exact amount, with all decimals</b>, must arrive: it is how we recognise you.\n⚠️ <b>Network and withdrawal fees are paid by you.</b> If your exchange deducts its fee from the amount, add the fee on top.\n📷 The QR code holds the address only: enter the exact amount above yourself.\n⚠️ Send only USDT on ${network}.`,
  copyAmount: '📋 Copy amount', copyAddress: '📋 Copy address', paid: '✅ I have paid, check now', cancelDeposit: '✖️ Cancel',
  notYet: 'No payment confirmed yet. It usually takes 1–3 minutes.', tooManyDeposits: 'Too many payment requests. Try again later.',
  depositPaid: (a, b) => `🎉 <b>${a} received!</b>\n\n💰 New balance: <b>${b}</b>`,
  depositExpired: (a) => `⌛️ The request for ${a} USDT has expired. Do not pay it now; create a new one.\n\nAlready sent it? It will still be credited automatically within 24 hours.`,
  depositCancelled: '✖️ Payment request cancelled. Please do not pay it.',
  paused: (b) => `⏸ <b>Temporarily closed</b>\n\nNew purchases and top-ups are paused. Orders and payments you already started will still be completed.\n\n💰 Your balance is safe: <b>${b}</b>`,
  banned: '⛔️ Your access has been suspended.', error: '🛠 Something went wrong. Please try again.', slow: 'Slow down a little 🙂',
  creditNotice: (a, b) => `💰 Balance adjusted by <b>${a}</b>. New balance: <b>${b}</b>`,
};

const vi = {
  terms: `📜 <b>Trước khi bắt đầu</b>

Khi dùng bot, bạn xác nhận:
• chỉ dùng số cho mục đích hợp pháp và tuân thủ quy định của dịch vụ cần xác minh;
• không dùng để lừa đảo, spam, mạo danh, tạo tài khoản ảo hay hàng loạt;
• không xác minh ngân hàng, thanh toán, định danh, viễn thông hay cơ quan nhà nước;
• bạn không thuộc diện hoặc khu vực bị cấm vận;
• số chỉ là tạm thời: đừng dùng để bảo vệ tài khoản quan trọng.

Mọi đơn đều được ghi lại theo người dùng, vi phạm sẽ bị khoá.`,
  accept: '✅ Tôi đồng ý',
  home: (name, balance) => `⚡️ <b>OTP Now</b>\n\nChào ${name}! Lấy số tạm thời và nhận mã ngay tại đây.\n\n💰 Số dư: <b>${balance}</b>\n↩️ Không có mã? Tự động hoàn tiền.`,
  buy: '📱 Mua số', topup: '💳 Nạp tiền', orders: '📦 Đơn của tôi', language: '🌐 English', support: '💬 Hỗ trợ',
  back: '⬅️ Quay lại', menu: '🏠 Menu', refresh: '🔄 Làm mới',
  pickService: '📱 <b>Chọn dịch vụ</b>\n\nChọn bên dưới hoặc <b>gõ tên</b> để tìm trong toàn bộ danh sách.',
  results: (q) => `🔎 Kết quả cho “${q}”`, noResults: (q) => `😕 Không tìm thấy “${q}”. Hãy thử tên khác.`,
  pickCountry: (s) => `🌍 <b>${s}</b>\n\nChọn quốc gia (rẻ nhất trước) hoặc <b>gõ tên</b> (tiếng Anh).`,
  noCountries: '😕 Dịch vụ này hiện không có sẵn.',
  confirm: ({ service, country, success, stock, balance }) => `🧾 <b>${service}</b>\n${country}\n\n${success === null ? '' : `📈 Tỉ lệ thành công: <b>${success}%</b>\n`}${stock === null ? '' : `📦 Còn hàng: <b>${stock}</b>\n`}💰 Số dư: <b>${balance}</b>\n\n↩️ Tự động hoàn tiền nếu không có mã.`,
  cheap: (p) => `💸 Rẻ nhất · ${p}`, best: (p) => `⭐ Tỉ lệ cao nhất · tối đa ${p}`, only: (p) => `✅ Mua · ${p}`,
  server: (n, p, best) => `${n === 1 ? '1️⃣' : '2️⃣'} Máy chủ ${n}${best ? ' · tỉ lệ cao nhất · tối đa' : ' ·'} ${p}`,
  buying: '⏳ Đang lấy số…', buyingLong: '⏳ Nhà cung cấp phản hồi chậm. Bạn sẽ sớm nhận được số hoặc được hoàn tiền.',
  expiredQuote: 'Giá này đã hết hạn. Vui lòng chọn lại.', limit: (n) => `Bạn chỉ có thể có tối đa ${n} đơn đang chờ.`,
  poor: (need) => `Số dư không đủ: đơn này giá ${need}.`,
  failed: { stock: '😕 Không còn số ở mức giá này. Bạn <b>không bị trừ tiền</b>.', unavailable: '🛠 Tạm thời gián đoạn. Bạn <b>không bị trừ tiền</b>.' },
  order: {
    active: ({ service, country, phone, minutes }) => `📲 <b>${service}</b> · ${country}\n\n<code>${phone}</code>\n\n⏳ Đang chờ mã… còn khoảng ${minutes} phút.\nMã sẽ tự hiện tại đây.`,
    completed: ({ service, country, phone, code, sms }) => `✅ <b>${service}</b> · ${country}\n\n📞 <code>${phone}</code>\n🔑 <code>${code}</code>${sms ? `\n\n💬 <i>${sms}</i>` : ''}`,
    refunded: ({ service, country, price }) => `↩️ <b>${service}</b> · ${country}\n\nKhông nhận được mã. Đã hoàn <b>${price}</b> vào số dư.`,
    buying: ({ service, country }) => `⏳ <b>${service}</b> · ${country}\n\nĐang lấy số…`,
  },
  codeArrived: (service, code) => `🔔 Mã <b>${service}</b> của bạn: <code>${code}</code>`,
  copyPhone: '📋 Sao chép số', copyCode: (c) => `📋 ${c}`, cancel: '✖️ Huỷ & hoàn tiền', again: '🔁 Mua lại',
  tooEarly: 'Chưa thể huỷ lúc này. Thử lại sau một hai phút.', closed: 'Đơn này đã đóng.',
  noOrders: '📦 Bạn chưa có đơn nào.', ordersTitle: '📦 <b>Đơn gần đây</b>',
  pickNetwork: (b) => `💳 <b>Nạp tiền bằng USDT</b>\n\n💰 Số dư: <b>${b}</b>\n\nChọn mạng:`,
  noNetworks: '💳 Chưa cấu hình thanh toán. Vui lòng liên hệ hỗ trợ.',
  pickAmount: (net, min, max) => `💵 <b>${net}</b>\n\nChọn số tiền hoặc gõ số khác (${min} – ${max}).`,
  badAmount: (min, max) => `Nhập số tiền từ ${min} đến ${max}, ví dụ 25.`,
  deposit: ({ network, amount, address, minutes }) => `💳 <b>Thanh toán USDT</b>\n\nMạng: <b>${network}</b>\nSố tiền phải nhận được:\n<code>${amount}</code> USDT\nĐịa chỉ ví (hoặc quét mã QR):\n<code>${address}</code>\n\n⏳ Còn lại: ${minutes} phút\n\n⚠️ Phải nhận được <b>đúng số tiền, đủ mọi số lẻ</b>: đó là cách bot nhận ra bạn.\n⚠️ <b>Phí chuyển do người nạp chịu.</b> Nếu sàn trừ phí vào số tiền gửi, hãy cộng thêm phí.\n📷 Mã QR chỉ chứa địa chỉ ví, nhớ nhập đúng số tiền ở trên.\n⚠️ Chỉ gửi USDT trên ${network}.`,
  copyAmount: '📋 Sao chép số tiền', copyAddress: '📋 Sao chép địa chỉ', paid: '✅ Tôi đã trả, kiểm tra ngay', cancelDeposit: '✖️ Huỷ',
  notYet: 'Chưa thấy thanh toán được xác nhận. Thường mất 1–3 phút.', tooManyDeposits: 'Quá nhiều yêu cầu nạp. Thử lại sau.',
  depositPaid: (a, b) => `🎉 <b>Đã nhận ${a}!</b>\n\n💰 Số dư mới: <b>${b}</b>`,
  depositExpired: (a) => `⌛️ Yêu cầu ${a} USDT đã hết hạn. Đừng chuyển nữa, hãy tạo yêu cầu mới.\n\nĐã chuyển rồi? Tiền vẫn được tự động cộng trong vòng 24 giờ.`,
  depositCancelled: '✖️ Đã huỷ yêu cầu nạp. Vui lòng không chuyển tiền.',
  paused: (b) => `⏸ <b>Tạm ngưng phục vụ</b>\n\nTạm dừng mua số và nạp tiền mới. Đơn và khoản nạp đã tạo trước đó vẫn được xử lý.\n\n💰 Số dư của bạn vẫn giữ nguyên: <b>${b}</b>`,
  banned: '⛔️ Tài khoản của bạn đã bị khoá.', error: '🛠 Có lỗi xảy ra. Vui lòng thử lại.', slow: 'Chậm lại một chút nhé 🙂',
  creditNotice: (a, b) => `💰 Số dư được điều chỉnh <b>${a}</b>. Số dư mới: <b>${b}</b>`,
};

export const messages = { en, vi };
export const t = (user) => messages[user?.lang] ?? en;
