// 计划编排空状态 · 方案 B 加料版：底下是真实的示例计划（只读、压淡，日期改成从本周起），中间一张邀请卡（邀请码、二维码、复制邀请消息）。
// 同 empty.mjs：只把学员列表、学员申请两个 GET 返回空，不写库。
import { open, nav, style, snap, BRAND, SITE } from './common.mjs';
const s = await open({ requests: [] });
const { d } = s;
await d.route(/\/coach\/students(\?|$)/, (r) => r.request().method() === 'GET' ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ students: [] }) }) : r.fallback());
await d.goto(SITE + '/'); await d.waitForTimeout(4500);
// 先到总览把真实的邀请码和二维码取出来
await nav(d, '总览'); await d.waitForTimeout(1200);
const inv = await d.evaluate(() => {
  const box = document.querySelector('.overview-invite'); if (!box) return {};
  const q = box.querySelector('canvas, img, svg'); let qr = '';
  if (q && q.tagName === 'CANVAS') qr = `<img src="${q.toDataURL()}">`; else if (q) qr = q.outerHTML;
  const code = (box.innerText.match(/\b[A-Z0-9]{10}\b/) || [''])[0];
  return { qr, code, tag: q && q.tagName };
});
console.log('invite', inv.code, inv.tag, (inv.qr || '').length);
const CSS = `
.vip-pill{display:inline-flex;align-items:center;gap:7px;height:26px;padding:0 12px;margin:0 10px 0 auto;border-radius:999px;border:1px solid #e6dacb;background:#fff;font:500 12px var(--font-sans);color:#4b5563;white-space:nowrap}.vip-pill b{font:600 12px var(--font-mono);color:#111827}.vip-pill::before{content:"";width:6px;height:6px;border-radius:50%;background:#f5a623}.vip-pill+.coach-account{margin-left:0!important}
.ev-wash{position:absolute;inset:0;z-index:30;background:linear-gradient(180deg,rgba(247,244,239,.62) 0,rgba(247,244,239,.78) 55%,rgba(247,244,239,.94) 100%)}
.ev-card{position:absolute;z-index:31;left:50%;top:200px;transform:translateX(-50%);display:flex;align-items:center;gap:28px;background:#fff;border:1px solid #e6dfd3;border-radius:20px;padding:26px 28px 26px 32px;box-shadow:0 30px 60px -30px rgba(60,40,10,.5)}
.ev-card h3{margin:0 0 16px;font:600 18px var(--font-sans);color:#111827}
.ev-card small{display:block;font:500 12px var(--font-sans);color:#8a7561;margin-bottom:6px}
.ev-code{font:700 26px var(--font-mono);letter-spacing:4px;color:#111827;margin-bottom:18px}
.ev-btns{display:flex;gap:8px}
.ev-btns button{height:38px;padding:0 18px;border-radius:999px;border:1px solid #d9d0c2;background:#fff;color:#111827;font:500 13.5px var(--font-sans);white-space:nowrap}
.ev-btns button:first-child{background:#111827;color:#fff;border-color:#111827}
.ev-qr{flex:none;width:132px;height:132px;padding:8px;border:1px solid #e6dfd3;border-radius:14px;background:#fff}
.ev-qr>*{display:block;width:100%!important;height:100%!important}
`;
await nav(d, '计划编排'); await d.waitForTimeout(1500); await style(d, BRAND + CSS);
await d.evaluate((inv) => {
  const p = document.createElement('button'); p.className = 'vip-pill'; p.innerHTML = '试用 · 剩 <b>30</b> 天'; const a = document.querySelector('.coach-account'); a.parentNode.insertBefore(p, a);
  // 说明弹层、待核对、保存状态、右栏的「载入中」都去掉；底下的示例只读
  const sp = [...document.querySelectorAll('span')].find((x) => /示例预览/.test(x.textContent) && x.children.length === 0);
  let q = sp; while (q && !['absolute', 'fixed'].includes(getComputedStyle(q).position)) q = q.parentElement; if (q) q.remove();
  const bar = document.querySelector('.plan-context-bar');
  [...bar.querySelectorAll('button')].forEach((b) => { if (/处待核对/.test(b.textContent)) b.remove(); });
  document.querySelectorAll('.plan-autosave-status').forEach((x) => { x.style.display = 'none'; });
  [...bar.querySelectorAll('*')].forEach((x) => { if (x.children.length === 0 && /^草稿/.test(x.textContent.trim())) (x.closest('span,div') || x).style.display = 'none'; });
  const pub = bar.querySelector('.block-primary'); if (pub) pub.style.display = 'none';
  const ld = [...document.querySelectorAll('.block-history .empty-state')].find((x) => /载入中/.test(x.textContent)); if (ld) ld.remove();
  // 示例的日期写死在 6/2 起，这里改成从本周一（11/30）起；「当前周」放回第一周
  const base = new Date(2025, 5, 2), now = new Date(2026, 10, 30);
  const tw = document.createTreeWalker(document.querySelector('.plan-editor'), NodeFilter.SHOW_TEXT); let n;
  while ((n = tw.nextNode())) if (/^(D\d\s*·\s*)?\d{1,2}\/\d{1,2}$/.test(n.nodeValue.trim())) n.nodeValue = n.nodeValue.replace(/\b(\d{1,2})\/(\d{1,2})\b/g, (m, mo, da) => { if (+mo < 6 || +mo > 8) return m; const t = new Date(now.getTime() + (new Date(2025, mo - 1, +da) - base)); return (t.getMonth() + 1) + '/' + t.getDate(); });
  const cur = [...document.querySelectorAll('.plan-editor *')].find((x) => x.children.length === 0 && x.textContent.trim() === '当前周');
  const w1 = [...document.querySelectorAll('.plan-editor *')].find((x) => x.children.length === 0 && x.textContent.trim() === '11/30' && !/D\d/.test(x.parentElement.textContent));
  if (cur && w1) w1.after(cur); else if (cur) cur.style.display = 'none';
  const main = document.querySelector('.coach-main'); main.style.position = 'relative';
  const wash = document.createElement('div'); wash.className = 'ev-wash'; main.appendChild(wash);
  const card = document.createElement('div'); card.className = 'ev-card';
  card.innerHTML = `<div><h3>还没有学员</h3><small>邀请码</small><div class="ev-code">${inv.code || 'HN5HX9K27Q'}</div><div class="ev-btns"><button>复制邀请消息</button><button>复制链接</button></div></div><div class="ev-qr">${inv.qr || ''}</div>`;
  main.appendChild(card);
}, inv);
await snap(d, 'es-editor-b2');
console.log('blocked writes', s.blockedCount());
await s.b.close();
