const COMMANDS = {
  en: { start: 'Main menu', buy: 'Buy a number', topup: 'Add funds (USDT)', orders: 'My orders', terms: 'Terms of use', id: 'Show my Telegram ID' },
  vi: { start: 'Menu chính', buy: 'Mua số', topup: 'Nạp tiền (USDT)', orders: 'Đơn của tôi', terms: 'Điều khoản', id: 'Xem Telegram ID' },
};

/** Command menu and texts on the bot's profile. Cosmetic, so a failure never stops the bot. */
export async function profile(tg) {
  const texts = {
    en: ['Temporary numbers for SMS verification. Pay with USDT, automatic refund if no code arrives.', 'Temporary SMS numbers · USDT · automatic refunds'],
    vi: ['Số tạm thời để nhận mã SMS. Nạp bằng USDT, tự động hoàn tiền nếu không có mã.', 'Số nhận SMS tạm thời · USDT · tự động hoàn tiền'],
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
