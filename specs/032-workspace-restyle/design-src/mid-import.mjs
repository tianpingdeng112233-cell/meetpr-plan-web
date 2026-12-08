// 表格导入各步（第二版样式）：粘贴表格 → 选周 → 识别完成（同类写法、需要注意）→ 创建草稿后进编辑器。
// 「识别」本来要调 AI 接口并占用次数，这里把识别结构、识别内容、建计划这些写请求都换成假返回，不到后端。
import fs from 'node:fs';
import { rects, vipPill, TRIAL, VIP2, open, editor, rename, style, BRAND } from './common.mjs';
import { hideStash, json, on, body } from './fake.mjs';
const EXTRA = fs.readFileSync('/Users/david/Projects/scratch/2026-12-03-coach-remaining/mid-extra.css', 'utf8');
const s = await open(); const { d } = s;
await hideStash(d);
const log = [], note = (r) => log.push(r.request().method() + ' ' + new URL(r.request().url()).pathname);
await d.route('**/coach/plan-imports/status**', (r) => json(r, { enabled: true, daily_limit: 5, remaining_today: 4 }));
const STARTS = ['2026-12-28', '2027-01-04', '2027-01-11', '2027-01-18'];
await on(d, /\/api\/coach\/plan-imports$/, 'POST', (r) => { note(r); return json(r, { import_id: 'demo', sheet: 'Paste', truncated_rows: 0, header_region: null, weeks: STARTS.map((sd, i) => ({ index: i, label: 'W' + (i + 1), start_date: sd, training_days: 4, region: { r1: 2 + i * 8, c1: 1, r2: 8 + i * 8, c2: 8 } })) }); });
const ex = (name, sets, reps, rpe, kg, o = {}) => ({ source_cells: [], name, sets, reps: String(reps), intensity_kind: rpe == null ? null : 'rpe', intensity_values: rpe == null ? [] : Array(sets).fill(String(rpe)), weight_values: kg == null ? [] : Array(sets).fill(String(kg)), note: '', family_guess: null, flags: [], ...o });
const week = (i) => { const up = i * 2.5; return { index: i, start_date: STARTS[i], days: [
  { weekday: 0, day_index: 1, rest: false, exercises: [ex('竞技深蹲', 4, 4, 7.5, 95 + up, { family_guess: 'squat' }), ex('暂停深蹲', 3, 5, 7, 82.5 + up, { family_guess: 'squat' }), ex('腿举', 3, 12, 8, 130), ex('腿弯举', 3, 12, 8, 32.5), ex('悬垂举腿', 3, 10, 8, null)] },
  { weekday: 2, day_index: 2, rest: false, exercises: [ex('竞技卧推', 4, 4, 7.5, 52.5 + up, { family_guess: 'bench' }), ex('暂停卧推', 3, 5, null, 50, { family_guess: 'bench', unparsed: [{ field: 'intensity', text: '末组 RPE 7-8' }] }), ex('杠铃划船', 4, 8, 8, 42.5), ex('上斜哑铃卧推', 3, 10, 8, 20, { flags: ['inferred'] })] },
  { weekday: 4, day_index: 3, rest: false, exercises: [ex('传统硬拉', 3, 3, 7.5, 115 + up * 2, { family_guess: 'deadlift' }), ex('前蹲', 3, 5, 7.5, 70, { family_guess: 'squat' }), ex('哑铃罗马尼亚硬拉', 3, 10, 8, 30), ex('高位下拉', 4, 10, 8, 45, { flags: ['note_fallback'], note: '力竭前留 2 次' })] },
  { weekday: 5, day_index: 4, rest: false, exercises: [ex('竞技卧推', 3, 6, 7, 47.5 + up, { family_guess: 'bench' }), ex('壶铃负重行走', 3, 20, 7, 24), ex('三头肌下压', 3, 12, 8, 22.5), ex('绳索面拉', 3, 15, 7, 12.5)] },
] }; };
await on(d, /\/api\/coach\/plan-imports\/demo\/weeks$/, 'POST', (r) => { note(r); return json(r, { weeks: (body(r).weeks || []).map((w) => week(w.index)) }); });
// 建草稿这一串
const FAKE = '0f0f0f0f-0000-4000-8000-00000000d0d0'; let plan = null;
await on(d, /\/api\/plans$/, 'POST', (r) => { note(r); const b = body(r), t = new Date().toISOString(); plan = { id: FAKE, coach_id: null, ...b, status: 'draft', created_at: t, updated_at: t, published_at: null, rest_days_enabled: true, partial_plan_publication_enabled: true, days: [] }; const { days, ...p } = plan; return json(r, p); });
await on(d, /\/api\/exercises$/, 'POST', (r) => { note(r); const b = body(r); return json(r, { id: '0e0e0e0e-0000-4000-8000-00000000e0e0', name: b.name, name_en: null, category: b.category || 'accessory', created_by_coach_id: 'me', ...b }); });
await d.route(new RegExp('/api/plans/' + FAKE + '(\\?.*)?$'), (r) => r.request().method() === 'GET' ? json(r, { ...plan, updated_at: new Date(Date.now() + 3600e3).toISOString() }) : r.fallback());
await on(d, new RegExp('/api/plans/' + FAKE + '/days/batch'), 'POST', (r) => { note(r); const b = body(r); if (b.plan_patch) Object.assign(plan, b.plan_patch); return json(r, plan); });
await on(d, /\/api\/plans\/[0-9a-f-]{36}\/pending-revision$/, 'PUT', (r) => { note(r); return json(r, { plan_id: FAKE, version: 3, content_hash: body(r).content_hash, saved_at: new Date().toISOString() }); });
await on(d, /\/api\/plans\/[0-9a-f-]{36}\/pending-revision$/, 'DELETE', (r) => { note(r); return r.fulfill({ status: 204 }); });
d.on('dialog', async (g) => { console.log('  dialog', g.type(), '|', g.message().replace(/\n/g, ' ⏎ ').slice(0, 200)); await g.accept(); });
const shot = async (name) => { await rename(d); await d.mouse.move(700, 897); await d.waitForTimeout(350); await d.screenshot({ path: `/Users/david/Projects/scratch/2026-12-03-coach-remaining/shots/${name}.png` }); await rects(d, name); console.log('shot', name); };
const step = async (label, fn) => { try { await fn(); } catch (e) { console.log('FAIL', label, e.message.split('\n').slice(0, 2).join(' | ')); } };
// 「没读懂的写法」这一块重排：标题、原表写法、按什么算（实装时是改 GroupedTextFixes.tsx 的结构和文案）
const tidy = () => d.evaluate(() => {
  const sec = document.querySelector('.import-text-groups'); if (!sec) return;
  const h = sec.querySelector(':scope > b'); if (h) h.textContent = '没读懂的写法';
  sec.querySelectorAll(':scope > div').forEach((g) => { const lab = g.querySelector('.import-group-label > span'); if (lab && !lab.querySelector('.ig-raw')) { const m = lab.textContent.match(/『(.+)』·\s*(\d+)\s*个动作/); const f = { intensity: '强度', reps: '次数', weight: '重量' }[g.getAttribute('data-unparsed-field')] || ''; if (m) lab.innerHTML = `<span class="ig-raw">${m[1]}</span><span class="ig-n">${m[2]} 个动作的${f}</span>`; }
    const cc = g.querySelector('.import-group-controls');
    if (cc && !cc.querySelector('.ig-opt')) { const A = document.createElement('div'), B = document.createElement('div'); A.className = 'ig-opt ig-a'; B.className = 'ig-opt ig-b'; const w = document.createElement('span'); w.textContent = '写成'; A.append(w, ...[...cc.querySelectorAll(':scope > select, :scope > label')]); const btn = cc.querySelector(':scope > button'); if (btn) { btn.textContent = '留空'; B.append(btn); } cc.append(A, B); }
    if (cc) { cc.querySelectorAll('.ig-a option[value=""]').forEach((o) => { o.textContent = 'RPE'; });
      const inp = cc.querySelector('.ig-a input'), btn = cc.querySelector('.ig-b button'); const off = btn && btn.getAttribute('aria-pressed') === 'true'; cc.querySelector('.ig-b').classList.toggle('on', !!off); cc.querySelector('.ig-a').classList.toggle('on', !off && !!(inp && inp.value)); }
    const c = g.querySelector('.import-group-controls'); if (c && !c.querySelector('.ig-as')) { const s = document.createElement('span'); s.className = 'ig-as'; s.textContent = '按'; c.prepend(s); const inp = c.querySelector('input'); if (inp) inp.placeholder = '数值'; } });
  const fn = [...document.querySelectorAll('.import-footnote, .import-dialog p, .import-dialog small')].find((x) => /还有 \d+ 类写法没处理/.test(x.textContent) && x.children.length === 0); if (fn) fn.textContent = fn.textContent.replace(/还有 (\d+) 类写法没处理/, '还有 $1 种写法没处理');
  document.activeElement && document.activeElement.blur();
});
const dlg = () => d.evaluate(() => { const g = document.querySelector('.import-dialog'); return g ? g.innerText.replace(/\n+/g, ' ¦ ').slice(0, 900) : 'no dialog'; });

await editor(d, '林可'); await style(d, BRAND + EXTRA); await vipPill(d, TRIAL(16));
await step('open', async () => {
  await d.getByRole('button', { name: /^周期/ }).click(); await d.waitForTimeout(500); await d.getByRole('menuitem', { name: /新建计划/ }).click(); await d.waitForTimeout(1300);
  await d.getByText('从表格导入').first().click(); await d.waitForTimeout(900);
  const rows = [['', '周一', '', '', '周三', '', '', '周五'], ['W1', '竞技深蹲', '4×4', 'RPE 7.5', '竞技卧推', '4×4', 'RPE 7.5', '传统硬拉'], ['', '暂停深蹲', '3×5', 'RPE 7', '暂停卧推', '3×5', '末组 RPE 7-8', '前蹲'], ['', '腿举', '3×12', 'RPE 8', '杠铃划船', '4×8', 'RPE 8', '哑铃罗马尼亚硬拉'], ['W2', '竞技深蹲', '4×4', 'RPE 7.5', '竞技卧推', '4×4', 'RPE 7.5', '传统硬拉']];
  await d.getByRole('textbox', { name: '粘贴表格' }).fill(rows.map((r) => r.join('\t')).join('\n')); await d.waitForTimeout(500);
  await shot('mi-1-paste');
  await d.getByRole('button', { name: '开始识别' }).click(); await d.waitForTimeout(2500);
  console.log(await dlg()); await shot('mi-2-weeks');
});
await step('recognize', async () => {
  await d.getByRole('button', { name: /^识别这/ }).click(); await d.waitForTimeout(3500);
  await tidy(); console.log(await dlg()); await shot('mi-3-summary');
  await d.evaluate(() => { const g = document.querySelector('.import-dialog'); g.scrollTop = g.scrollHeight; [...g.querySelectorAll('*')].forEach((e) => { if (e.scrollHeight > e.clientHeight + 30 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)) e.scrollTop = e.scrollHeight; }); });
  await tidy(); await d.waitForTimeout(400); await shot('mi-4-summary-bottom');
});
await step('resolve', async () => {
  const inp = d.locator('.import-text-groups input').first(); await inp.scrollIntoViewIfNeeded(); await inp.fill('7.5'); await d.keyboard.press('Tab'); await d.waitForTimeout(600);
  await d.evaluate(() => { const g = document.querySelector('.import-dialog'); g.scrollTop = 0; });
  await tidy(); await d.waitForTimeout(200); await shot('mi-5-resolved'); console.log(await dlg());
  // 另一种选法：留空
  await d.locator('.import-text-groups .ig-b button').first().click(); await d.waitForTimeout(500); await tidy(); await d.waitForTimeout(200); await shot('mi-5b-blank');
  await d.locator('.import-text-groups input').first().fill('7.5'); await d.keyboard.press('Tab'); await d.waitForTimeout(400); await tidy();
});
await step('create', async () => {
  await d.getByRole('button', { name: '创建草稿计划' }).click(); await d.waitForTimeout(6000);
  console.log('after create:', await d.evaluate(() => (document.querySelector('.plan-context-bar') || {}).innerText || 'no bar').then((t) => t.replace(/\n+/g, ' ¦ ')), '| dialog:', (await dlg()).slice(0, 200));
  await d.evaluate(() => { const sc = document.querySelector('.scroller'); const w = [...document.querySelectorAll('.block-week')].find((x) => /^W1\s*12\/28/.test(x.textContent.trim())); if (w && sc) { sc.scrollTop += w.getBoundingClientRect().top - sc.getBoundingClientRect().top - 70; sc.scrollLeft = 0; } return !!w; }).then((ok) => console.log('  scrolled to new W1:', ok));
  await d.waitForTimeout(500); await shot('mi-6-created');
});
console.log('fake writes:\n  ' + log.join('\n  '));
console.log('aborted writes', s.blockedCount());
await s.b.close();
