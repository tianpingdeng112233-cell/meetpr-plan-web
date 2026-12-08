// 追踪空状态 · 和计划编排同一做法：底下是真实的追踪页（只读、压淡，学员名写成「示例学员」），中间一张邀请卡。
// 追踪页在代码里没有示例数据，这里用演示库里一位真实学员的追踪页当「示例」的样子；实装时要配一份前端自带的示例数据。只读，不写库。
import { open, nav, style, snap, BRAND, SITE } from './common.mjs';
const s = await open({ requests: [] });
const { d } = s;
await nav(d, '总览'); await d.waitForTimeout(1200);
const inv = await d.evaluate(() => {
  const box = document.querySelector('.overview-invite'); if (!box) return {};
  const q = box.querySelector('canvas, img, svg'); let qr = '';
  if (q && q.tagName === 'CANVAS') qr = `<img src="${q.toDataURL()}">`; else if (q) qr = q.outerHTML;
  return { qr, code: (box.innerText.match(/\b[A-Z0-9]{10}\b/) || [''])[0] };
});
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
await nav(d, '追踪'); await d.waitForTimeout(2500);
// 选一位有数据的学员当「示例」
await d.locator('.coach-main select').first().selectOption({ label: '陈屿' }); await d.waitForTimeout(4000); await style(d, BRAND + CSS);
await d.evaluate(() => document.querySelectorAll('.coach-nav-badge').forEach((b) => { if (+b.textContent < 100) b.style.visibility = 'hidden'; }));
console.log(JSON.stringify(await d.evaluate(() => [...document.querySelectorAll('.coach-main select, .coach-main [role=tab], .coach-main button')].slice(0, 14).map((x) => x.tagName + ':' + (x.value || x.textContent.trim()).slice(0, 14)))));
await d.evaluate((inv) => {
  const p = document.createElement('button'); p.className = 'vip-pill'; p.innerHTML = '试用 · 剩 <b>30</b> 天'; const a = document.querySelector('.coach-account'); a.parentNode.insertBefore(p, a);
  const NAMES = /许诺|陈屿|林可|沈一舟|唐蔚|顾晨/g;
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  while ((n = tw.nextNode())) { if (NAMES.test(n.nodeValue)) { NAMES.lastIndex = 0; n.nodeValue = n.nodeValue.replace(NAMES, '示例学员'); } if (/^未读\s*\d+$/.test(n.nodeValue.trim())) n.nodeValue = '未读 0'; }
  document.querySelectorAll('option').forEach((o) => { if (NAMES.test(o.textContent)) { NAMES.lastIndex = 0; o.textContent = '示例学员'; } });
  const main = document.querySelector('.coach-main'); main.style.position = 'relative';
  const wash = document.createElement('div'); wash.className = 'ev-wash'; main.appendChild(wash);
  const card = document.createElement('div'); card.className = 'ev-card';
  card.innerHTML = `<div><h3>还没有学员</h3><small>邀请码</small><div class="ev-code">${inv.code || 'HN5HX9K27Q'}</div><div class="ev-btns"><button>复制邀请消息</button><button>复制链接</button></div></div><div class="ev-qr">${inv.qr || ''}</div>`;
  main.appendChild(card);
}, inv);
await snap(d, 'es-tracking-b2');
console.log('blocked writes', s.blockedCount());
await s.b.close();
