// 接受学员申请：真实总览上的申请卡。申请是假数据（GET 接口返回），所有写请求照旧拦掉，不写库。
// 截：现在的卡片（服务期输入框在卡片里）、新卡片（收起/展开）、多条申请、接受之后。弹窗在 build_requests.py 里叠。
import { open, nav, style, board, rename, snap, BRAND, SITE } from './common.mjs';
const ob = (o) => ({ completed: true, upload_count: 0, deadlift_style: 'sumo', gender: 'female', birth_date: '1998-04-02', height_cm: '163', weight_kg: '62.4', training_years: 2, squat_1rm_kg: '120', bench_1rm_kg: '62.5', deadlift_1rm_kg: '150', squat_stance: null, bench_grip: null, training_days: ['mon', 'wed', 'fri', 'sat'], injury_notes: null, injury_areas: [], is_competing: true, competition_date: '2027-04-18', target_weight_class: '63kg', note_to_coach: '想备明年春天的省赛', ...o });
const G = { id: 'r1', student_id: 's1', display_name: '学员 G', submitted_at: '2026-12-03T01:12:00Z', expired_at: '2026-12-10T01:12:00Z', masked_phone: '138****2046', invite_code: 'HN5HX9K27Q', previously_ended_at: null, onboarding: ob({}) };
const H = { id: 'r2', student_id: 's2', display_name: '学员 H', submitted_at: '2026-12-02T12:40:00Z', expired_at: '2026-12-09T12:40:00Z', masked_phone: '159****7731', invite_code: 'HN5HX9K27Q', previously_ended_at: null, onboarding: ob({ gender: 'male', weight_kg: '81.0', training_years: 4, squat_1rm_kg: '185', bench_1rm_kg: '120', deadlift_1rm_kg: '220', deadlift_style: 'conventional', is_competing: false, competition_date: null, target_weight_class: null, note_to_coach: null }) };
const I = { id: 'r3', student_id: 's3', display_name: '学员 I', submitted_at: '2026-12-01T09:05:00Z', expired_at: '2026-12-08T09:05:00Z', masked_phone: '186****0912', invite_code: 'HN5HX9K27Q', previously_ended_at: '2026-09-30T00:00:00Z', onboarding: ob({ gender: 'male', weight_kg: '92.5', training_years: 6, squat_1rm_kg: '210', bench_1rm_kg: '140', deadlift_1rm_kg: '250', is_competing: false, competition_date: null, target_weight_class: null, note_to_coach: null }) };
let current = [G];
const s = await open({ requests: [] });
const { d, stats } = s;
await d.route(/\/coach\/bind-requests(\?|$)/, (r) => r.request().method() === 'GET' ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ bind_requests: current }) }) : r.fallback());
const CSS = `
.vip-pill{display:inline-flex;align-items:center;gap:7px;height:26px;padding:0 12px;margin:0 10px 0 auto;border-radius:999px;border:1px solid #e6dacb;background:#fff;font:500 12px var(--font-sans);color:#4b5563;white-space:nowrap}.vip-pill b{font:600 12px var(--font-mono);color:#111827}.vip-pill::before{content:"";width:6px;height:6px;border-radius:50%;background:#f5a623}.vip-pill+.coach-account{margin-left:0!important}
`;
// 新卡片：服务期不放在卡片里（挪到点「接受」后的弹窗），卡片只留人、资料摘要和两个按钮
const NEW = `
.rq-new .request-term-fields,.rq-new .request-service-hint{display:none!important}
.rq-new .request-card{display:grid!important;grid-template-columns:1fr auto;align-items:center}
.rq-new .request-card .request-detail{grid-column:1 / -1;order:3}
.rq-new .request-actions{border:0!important;padding:0 14px 0 0!important;margin:0!important;background:transparent!important}
.rq-new .request-decision-buttons{display:flex;gap:8px}
.rq-new .request-decision-buttons button{height:34px!important;padding:0 16px!important;border-radius:999px!important}
.rq-new .request-row{border-bottom:0!important}
.rq-toast{position:fixed;left:50%;bottom:44px;transform:translateX(-50%);z-index:60;display:flex;align-items:center;gap:14px;background:#111827;color:#fff;border-radius:999px;padding:8px 8px 8px 20px;font:500 13.5px var(--font-sans);box-shadow:0 20px 40px -20px rgba(17,24,39,.6)}
.rq-toast i{width:18px;height:18px;border-radius:50%;background:#1f9d55;display:grid;place-items:center;font-style:normal;font-size:11px}
.rq-toast button{height:30px;padding:0 14px;border-radius:999px;border:0;background:#fff;color:#111827;font:600 13px var(--font-sans)}
.roster-overview-row.rq-fresh{background:#fdf8ee!important;box-shadow:inset 3px 0 0 #f5a623}
`;
const load = async (list) => { current = list; await d.goto(SITE + '/'); await d.waitForTimeout(4500); await nav(d, '总览'); await d.waitForTimeout(2500); await rename(d); await style(d, BRAND + CSS); await board(d, stats);
  await d.evaluate(() => { const p = document.createElement('button'); p.className = 'vip-pill'; p.innerHTML = '试用 · 剩 <b>16</b> 天'; const a = document.querySelector('.coach-account'); a.parentNode.insertBefore(p, a); }); };
const info = () => d.evaluate(() => ['.requests-page', '.request-list', '.request-card', '.request-row', '.request-actions', '.request-decision-buttons', '.request-detail'].map((q) => { const e = document.querySelector(q); if (!e) return q + ' none'; const r = e.getBoundingClientRect(), c = getComputedStyle(e); return `${q} [${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)}x${Math.round(r.height)}] ${c.display} ${c.overflow}`; }).join('\n'));

await load([G]);
await snap(d, 'rq-now');
await d.locator('.request-row').first().click(); await d.waitForTimeout(500); await snap(d, 'rq-now-open');
console.log(await info());
await d.locator('.request-row').first().click(); await d.waitForTimeout(300);
await style(d, NEW); await d.evaluate(() => document.body.classList.add('rq-new'));
await snap(d, 'rq-new');
await d.evaluate(() => { const p = document.querySelector('.vip-pill'); if (p) p.innerHTML = 'VIP · 入门版'; }); await snap(d, 'rq-vip1'); await d.evaluate(() => { const p = document.querySelector('.vip-pill'); if (p) p.innerHTML = '试用 · 剩 <b>16</b> 天'; });
console.log(await info());
await d.locator('.request-row').first().click(); await d.waitForTimeout(500); await snap(d, 'rq-new-open');

await load([G, H, I]); await style(d, NEW); await d.evaluate(() => document.body.classList.add('rq-new'));
await snap(d, 'rq-multi');

// 接受之后：申请区清空；学员表多一行（用页面里现成的一行复制出来改字），底部一条提示带「写计划」
await load([]); await style(d, NEW);
await d.evaluate(() => {
  const rows = [...document.querySelectorAll('.roster-overview-row')], src = rows[rows.length - 1], row = src.cloneNode(true);
  row.classList.add('rq-fresh'); row.classList.remove('selected', 'is-selected', 'active');
  const nm = row.querySelector('b'); nm.textContent = '学员 G';
  const meta = nm.parentElement.querySelector('small, span:not(:has(b))'); if (meta) meta.textContent = '63kg 级 · 62.4';
  const num = row.querySelector('[class*=index], [class*=rank]') || row.firstElementChild.firstElementChild; if (num && /^\d+$/.test(num.textContent.trim())) num.textContent = '7';
  row.querySelector('.rd-todo').innerHTML = '<span class="rd-state warn">未排计划</span>';
  const done = row.querySelector('.rd-done'); if (done) { done.className = 'rd-none'; done.textContent = '—'; }
  const lifts = row.querySelector('.rd-lifts'); const pr = [...lifts.querySelectorAll('.pr b')], e1 = [...lifts.querySelectorAll('.e1')];
  ['120', '63', '150'].forEach((v, i) => { if (pr[i]) pr[i].textContent = v; });
  e1.forEach((x) => { x.classList.add('nil'); x.querySelector('b').textContent = '—'; const t = x.querySelector('i'); if (t) t.remove(); });
  const dist = row.lastElementChild; dist.textContent = '136 天';
  const first = rows[0]; first.parentNode.insertBefore(row, first);
  const grp = [...document.querySelectorAll('.overview-page *')].find((x) => x.children.length <= 2 && /^需要注意\s*\d+$/.test(x.textContent.trim())); if (grp) { const c = [...grp.querySelectorAll('*')].find((x) => /^\d+$/.test(x.textContent.trim())); if (c) c.textContent = +c.textContent + 1; }
  const hint = document.querySelector('.requests-empty small'); if (hint) hint.remove();
  const badge = document.querySelector('.coach-nav-item.active .coach-nav-badge'); if (badge) badge.textContent = '6';
  const t = document.createElement('div'); t.className = 'rq-toast'; t.innerHTML = '<i>✓</i>已接受学员 G<button>写计划</button>'; document.body.appendChild(t);
});
await snap(d, 'rq-after');
console.log('blocked writes', s.blockedCount());
await s.b.close();
