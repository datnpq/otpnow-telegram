const COMMANDS = {
  en: { start: 'Main menu', buy: 'Buy a number', topup: 'Add funds (USDT)', orders: 'My orders', help: 'How it works', terms: 'Terms of use', id: 'Show my Telegram ID' },
  vi: { start: 'Menu chính', buy: 'Mua số', topup: 'Nạp tiền (USDT)', orders: 'Đơn của tôi', help: 'Hướng dẫn', terms: 'Điều khoản', id: 'Xem Telegram ID' },
};

/** Change this to have running deployments update their profile. */
export const PROFILE = '2';

/** Command menu and texts on the bot's profile. Cosmetic, so a failure never stops the bot. */
export async function profile(tg) {
  const texts = {
    en: ['⚡️ Temporary numbers for your SMS codes.\n\n📱 1,400+ services\n🌍 Prices compared, cheapest first\n💳 USDT on BEP20 and TRC20\n↩️ No code? Automatic refund\n\nFor lawful use only. Press Start 👇', 'Temporary SMS numbers · USDT · automatic refunds'],
    vi: ['⚡️ Số tạm thời để nhận mã SMS.\n\n📱 Hơn 1.400 dịch vụ\n🌍 So giá sẵn, rẻ nhất trước\n💳 USDT trên BEP20 và TRC20\n↩️ Không có mã? Tự động hoàn tiền\n\nChỉ dùng cho mục đích hợp pháp. Bấm Bắt đầu 👇', 'Số nhận SMS tạm thời · USDT · tự động hoàn tiền'],
  };
  try {
    for (const lang of ['en', 'vi']) {
      const code = lang === 'en' ? {} : { language_code: lang };
      const commands = Object.entries(COMMANDS[lang]).map(([command, description]) => ({ command, description }));
      await tg.call('setMyCommands', { commands, ...code });
      await tg.call('setMyDescription', { description: texts[lang][0], ...code });
      await tg.call('setMyShortDescription', { short_description: texts[lang][1], ...code });
    }
  } catch (error) { console.error('Profile:', error.message); }
}
