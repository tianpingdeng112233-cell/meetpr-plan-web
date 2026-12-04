// 新教练空状态：不建新账号、不写库，只把「学员列表」「学员申请」两个 GET 接口返回空，让真实页面渲染没有学员时的样子。
// 每个栏目截「现在」（第二版样式）和「新」（在同一个页面上改 DOM）。
import { open, nav, style, snap, BRAND, SITE } from './common.mjs';
const s = await open({ requests: [] });
const { d } = s;
await d.route(/\/coach\/students(\?|$)/, (r) => r.request().method() === 'GET' ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ students: [] }) }) : r.fallback());
await d.goto(SITE + '/'); await d.waitForTimeout(4500);
const CSS = `
.vip-pill{display:inline-flex;align-items:center;gap:7px;height:26px;padding:0 12px;margin:0 10px 0 auto;border-radius:999px;border:1px solid #e6dacb;background:#fff;font:500 12px var(--font-sans);color:#4b5563;white-space:nowrap}.vip-pill b{font:600 12px var(--font-mono);color:#111827}.vip-pill::before{content:"";width:6px;height:6px;border-radius:50%;background:#f5a623}.vip-pill+.coach-account{margin-left:0!important}
.es-wrap{position:relative;flex:1;min-height:0;overflow:hidden}
.es-head,.es-row{display:grid;grid-template-columns:240px 1fr 200px 300px 120px;align-items:center;padding:0 16px;gap:16px}
.es-head{height:28px;border-bottom:1px solid #e9e3d9;background:#f4f0e9;font:500 11px var(--font-sans);color:#8a7561}
.es-head span:last-child{text-align:right}
.es-row{height:52px;border-bottom:1px solid #f0ebe3}
.es-row i{display:block;height:10px;border-radius:999px;background:#efe9e0}
.es-row i.s{width:40%}.es-row i.m{width:60%}.es-row i.l{width:80%}.es-row i.r{width:50%;justify-self:end}
.es-fade{position:absolute;inset:28px 0 0;background:linear-gradient(180deg,rgba(247,244,239,0) 0,rgba(247,244,239,.7) 30%,#f7f4ef 60%)}
.es-msg{position:absolute;left:50%;top:150px;transform:translateX(-50%);text-align:center;font:600 15px var(--font-sans);color:#374151;background:#fff;border:1px solid #e6dfd3;border-radius:16px;padding:22px 40px;box-shadow:0 16px 36px -24px rgba(120,84,40,.45);white-space:nowrap}
.es-msg .es-btn{margin-top:14px}
.es-btn{display:inline-flex;align-items:center;height:36px;padding:0 18px;border-radius:999px;background:#111827;color:#fff;font:500 13.5px var(--font-sans);border:0}
.es-tr{position:relative;flex:1;padding:20px 24px;display:grid;grid-template-columns:repeat(3,1fr);gap:16px;align-content:start;overflow:hidden}
.es-card{height:250px;border:1px solid #e6dfd3;border-radius:16px;background:#fff;padding:16px}
.es-card i{display:block;height:10px;border-radius:999px;background:#efe9e0;width:38%}
.es-card i+i{width:22%;margin-top:10px;height:22px}
.es-card svg{display:block;margin-top:26px;width:100%;height:130px}
.es-tag{display:inline-flex;align-items:center;height:20px;padding:0 8px;margin-left:8px;border-radius:999px;background:#f3efe9;color:#8a7561;font:600 11.5px var(--font-sans);vertical-align:2px}
`;
const addPill = () => d.evaluate(() => { if (document.querySelector('.vip-pill')) return; const p = document.createElement('button'); p.className = 'vip-pill'; p.innerHTML = '试用 · 剩 <b>30</b> 天'; const a = document.querySelector('.coach-account'); a.parentNode.insertBefore(p, a); });
const ghostRows = (n) => Array.from({ length: n }, (_, i) => `<div class="es-row"><i class="${['m', 'l', 's', 'm', 'l'][i % 5]}"></i><i class="${['s', 'm', 'l'][i % 3]}"></i><i class="m"></i><i class="l"></i><i class="r"></i></div>`).join('');
const LINE = '<svg viewBox="0 0 300 130" preserveAspectRatio="none"><path d="M0 104 C40 98 60 86 90 82 S150 70 180 58 S240 46 300 30" fill="none" stroke="#ece5da" stroke-width="3" stroke-linecap="round"/><path d="M0 128H300" stroke="#f0ebe3"/></svg>';

// 总览
await nav(d, '总览'); await style(d, BRAND + CSS); await addPill(); await snap(d, 'es-board-now');
await d.evaluate(([rows]) => {
  const e = document.querySelector('.requests-empty'); if (e) e.innerHTML = '<div style="font:500 14px var(--font-sans);color:#6b7280">暂无新申请</div>';
  const p = document.querySelector('.overview-page .empty-page');
  p.outerHTML = `<div class="es-wrap"><div class="es-head"><span>学员</span><span>提醒</span><span>近 4 周训练</span><span>PR / e1RM</span><span>距赛</span></div>${rows}<div class="es-fade"></div><div class="es-msg">还没有学员</div></div>`;
  const page = document.querySelector('.overview-page'); page.style.display = 'flex'; page.style.flexDirection = 'column'; page.style.height = '100%';
}, [ghostRows(8)]);
await snap(d, 'es-board-new');

// 计划编排：保留示例计划（能先上手试编辑器），去掉整段说明弹层和不适用的按钮
await nav(d, '计划编排'); await style(d, BRAND + CSS); await addPill(); await snap(d, 'es-editor-now');
await d.evaluate(() => {
  const sp = [...document.querySelectorAll('span')].find((x) => /示例预览/.test(x.textContent) && x.children.length === 0);
  let p = sp; while (p && !['absolute', 'fixed'].includes(getComputedStyle(p).position)) p = p.parentElement; if (p) p.remove();
  const bar = document.querySelector('.plan-context-bar');
  [...bar.querySelectorAll('button')].forEach((b) => { if (/处待核对/.test(b.textContent)) b.remove(); });
  [...bar.querySelectorAll('*')].forEach((x) => { if (x.children.length === 0 && /^草稿/.test(x.textContent.trim())) (x.closest('span,div') || x).style.display = 'none'; });
  document.querySelectorAll('.plan-autosave-status').forEach((x) => { x.style.display = 'none'; });
  const pub = bar.querySelector('.block-primary'); if (pub) pub.textContent = '邀请学员';
  const tw = document.createTreeWalker(bar, NodeFilter.SHOW_TEXT); let n; while ((n = tw.nextNode())) if (n.nodeValue.trim() === '示例学员') { const t = document.createElement('span'); t.className = 'es-tag'; t.textContent = '示例'; n.parentNode.after(t); break; }
  const ld = [...document.querySelectorAll('.block-history .empty-state')].find((x) => /载入中/.test(x.textContent)); if (ld) ld.remove();
});
await snap(d, 'es-editor-new');

// 追踪
await nav(d, '追踪'); await style(d, BRAND + CSS); await addPill(); await snap(d, 'es-tracking-now');
await d.evaluate(([line]) => {
  const p = document.querySelector('.coach-main > .empty-page');
  const card = `<div class="es-card"><i></i><i></i>${line}</div>`;
  p.outerHTML = `<div class="es-tr">${card.repeat(6)}<div class="es-fade" style="inset:0"></div><div class="es-msg" style="top:260px">还没有学员<br><button class="es-btn">邀请学员</button></div></div>`;
  const m = document.querySelector('.coach-main'); m.style.display = 'flex';
}, [LINE]);
await snap(d, 'es-tracking-new');
console.log('blocked writes', s.blockedCount());
await s.b.close();
