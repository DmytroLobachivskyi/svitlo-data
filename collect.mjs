// Світло — збирач графіків ДТЕК Київські електромережі.
// Відкриває сторінку справжнім браузером (Playwright), бере графік усіх груп
// і для кожної адреси зі списку — її групу та поточне відключення.
// Автор: D.L. Elail

import { chromium } from 'playwright';
import fs from 'node:fs';

const URL = 'https://www.dtek-kem.com.ua/ua/shutdowns';
// Адреси — лише із секрету GitHub (ADDRESSES), у репозиторії їх немає.
const ADDRESSES = JSON.parse(process.env.ADDRESSES || '[]');
const OUT = 'data/kyiv.json';

const log = (...a) => console.log(new Date().toISOString(), ...a);

async function run() {
  const browser = await chromium.launch({ headless: true, args: ['--disable-blink-features=AutomationControlled'] });
  const ctx = await browser.newContext({
    locale: 'uk-UA',
    timezoneId: 'Europe/Kyiv',
    viewport: { width: 1366, height: 900 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  });
  await ctx.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => undefined }));
  const page = await ctx.newPage();

  let ok = false;
  for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
    log('Спроба', attempt);
    await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    try {
      await page.waitForFunction(() => document.documentElement.innerHTML.includes('DisconSchedule.fact'), null, { timeout: 30000 });
      ok = true;
    } catch {
      const html = await page.content();
      log('Графіка на сторінці немає. Схоже на захист:', /incapsula|_Incapsula_Resource|captcha/i.test(html), 'Довжина HTML:', html.length);
      log('Початок тексту:', (await page.evaluate(() => document.body?.innerText || '')).slice(0, 300).replace(/\s+/g, ' '));
      await page.waitForTimeout(5000 * attempt);
    }
  }
  if (!ok) { await browser.close(); throw new Error('Не вдалося отримати сторінку ДТЕК (ймовірно, блокує захист сайту)'); }

  // Графік усіх груп + оголошення
  const base = await page.evaluate(() => {
    const inline = [...document.scripts].filter(s => !s.src).map(s => s.textContent).join('\n');
    const pick = (name) => {
      const part = inline.split('DisconSchedule.').find(x => x.startsWith(name + ' ') || x.startsWith(name + '='));
      if (!part) return null;
      let v = part.replace(new RegExp('^' + name + '\\s*=\\s*'), '').trim().replace(/;\s*$/, '');
      try { return JSON.parse(v); } catch { try { return JSON.parse(v.slice(0, v.indexOf(';\n'))); } catch { return null; } }
    };
    const notice = (document.querySelector('.m-attention__text, .attention, [class*="attention"]')?.innerText || '').trim();
    return { fact: pick('fact'), preset: pick('preset'), notice };
  });
  if (!base.fact || !base.fact.data) throw new Error('Не вдалося розібрати DisconSchedule.fact');

  // Групи й поточні відключення за адресами
  const addresses = [];
  for (const a of ADDRESSES) {
    const res = await page.evaluate(async ({ street, house }) => {
      const f = $('#discon_form');
      f.find('[name=street]').val(street);
      f.find('[name=house_num]').val(house);
      const ans = await $.post('/ua/ajax', { method: 'getHomeNum', data: f.serializeArray() });
      return { result: ans.result, home: ans.data ? ans.data[house] || null : null, updated: ans.updateTimestamp || null, fact: ans.fact || null };
    }, a);
    if (res.fact && res.fact.data) base.fact = res.fact; // свіжіший графік, якщо сайт віддав
    const h = res.home;
    addresses.push({
      id: a.id, city: a.city, street: a.street, house: a.house,
      found: !!h,
      groups: h ? (h.sub_type_reason || []) : [],
      outage: h && (h.type || h.start_date || h.end_date) ? { type: h.type, subType: h.sub_type, start: h.start_date, end: h.end_date } : null,
      dtekCheckedAt: res.updated,
    });
    await page.waitForTimeout(1500);
  }
  await browser.close();

  // Дні: unix-мітка початку доби (Київ) → дата YYYY-MM-DD
  const days = {};
  for (const [ts, groups] of Object.entries(base.fact.data)) {
    const d = new Date((+ts + 3 * 3600) * 1000).toISOString().slice(0, 10);
    const g = {};
    for (const [name, hours] of Object.entries(groups)) g[name] = Array.from({ length: 24 }, (_, i) => hours[String(i + 1)] || null);
    days[d] = g;
  }

  const out = {
    source: URL,
    checkedAt: new Date().toISOString(),
    dtekUpdated: base.fact.update || null,
    notice: base.notice || null,
    legend: { yes: 'є світло', no: 'немає', first: 'немає перші 30 хв', second: 'немає другі 30 хв', maybe: 'можливо', mfirst: 'можливо перші 30 хв', msecond: 'можливо другі 30 хв' },
    days,
  };
  // Групи за адресами — приватні: у публічний файл не потрапляють (пізніше йдуть у Cloudflare).
  log('Адрес оброблено:', addresses.length, '| знайдено:', addresses.filter(x => x.found).length);

  fs.mkdirSync('data', { recursive: true });
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : null;
  const strip = o => JSON.stringify({ ...o, checkedAt: null });
  const changed = !prev || strip(prev) !== strip(out);
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  log('Днів:', Object.keys(days).join(', '), '| груп:', Object.keys(Object.values(days)[0] || {}).length, '| ДТЕК оновив:', out.dtekUpdated, '| зміни:', changed);
}

run().catch(e => { console.error('ПОМИЛКА:', e.message); process.exit(1); });
