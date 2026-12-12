import { api, tasks } from 'sdk';
import { T, ADMIN_IDS, LANG_FIRST, getLang, saveUser, guard, show, challengeKb, linkKb, mainKb, backKb, kodikKb, langKb } from '../lib/ui.js';

export default async function (message) {
  if (!message.from || !message.chat || message.chat.type !== 'private' || !message.text) return;
  await guard(message.chat.id, () => run(message));
}

async function run(message) {
  const uid = message.from.id;
  const chatId = message.chat.id;
  const name = message.from.first_name || 'Ученик';
  const text = message.text;
  const cmd = text.startsWith('/') ? text.split(/[\s@]/)[0].toLowerCase() : '';
  const args = text.replace(/^\/\S+\s*/, '');

  if (cmd === '/myid') {
    await api.sendMessage({ chat_id: chatId, text: `ID: <code>${uid}</code>`, parse_mode: 'HTML' });
    return;
  }

  if (cmd === '/broadcast' && ADMIN_IDS.includes(uid)) {
    if (!args) {
      await api.sendMessage({ chat_id: chatId, text: 'Использование: <code>/broadcast текст</code>', parse_mode: 'HTML' });
      return;
    }
    await tasks.enqueue('broadcast', { text: args, cursor: 0 });
    await api.sendMessage({ chat_id: chatId, text: 'Рассылка запущена' });
    return;
  }

  if (cmd === '/start' && /^c-[A-Za-z0-9_-]{1,40}$/.test(args)) {   // друг прислал вызов в Блице
    const cl = (await getLang(uid)) || (message.from.language_code === 'kk' ? 'kk' : 'ru');
    await saveUser(uid, name, null);
    await show(chatId, cl, T[cl].challenge, challengeKb(cl, args), [message.message_id]);
    return;
  }
  const dm = cmd === '/start' && /^d-([A-Z2-9]{6})$/.exec(args);     // друг зовёт на живую дуэль
  const fm = cmd === '/start' && /^f-(\d{3,15})$/.exec(args);        // ссылка «подружиться»
  if (dm || fm) {
    const cl = (await getLang(uid)) || (message.from.language_code === 'kk' ? 'kk' : 'ru');
    await saveUser(uid, name, null);
    if (dm) await show(chatId, cl, T[cl].duel_t, linkKb(cl, 'duel_go', `r=${dm[1]}`), [message.message_id]);
    else await show(chatId, cl, T[cl].friend_t, linkKb(cl, 'friend_go', `f=${fm[1]}`), [message.message_id]);
    return;
  }
  if (cmd === '/start') await saveUser(uid, name, null);
  const lang = await getLang(uid);
  const mine = [message.message_id];

  if (!lang) {
    await show(chatId, 'ru', LANG_FIRST, langKb('ru', false), mine);
    return;
  }
  if (cmd === '/help') return show(chatId, lang, T[lang].help_t, backKb(lang), mine);
  if (cmd === '/kodik') return show(chatId, lang, T[lang].kodik_t, kodikKb(lang), mine);
  await show(chatId, lang, T[lang].welcome, mainKb(lang), mine);
}
