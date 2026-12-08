(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const scroller = $('.scroller'), grid = $('.block-grid'), oldCell = $('.block-cell.is-editing'), week = oldCell.closest('.block-week');
  const collapsed = $('#mock-collapsed').content.firstElementChild.cloneNode(true);
  week.insertBefore(collapsed, oldCell); oldCell.remove();
  [...week.children].forEach(n => { if (n.style.visibility === 'hidden') n.style.visibility = ''; });

  const INT = [['', '不设强度'], ['pct:one_rm', '%1RM'], ['pct:e1rm', '%e1RM'], ['pct:top_set', '%顶组'], ['rpe', 'RPE'], ['rir', 'RIR'], ['rpe_range', 'RPE 区间']];
  const WT = [['none', '不设重量'], ['fixed', '重量'], ['range', '重量区间'], ['bw', '自重']];
  const PH = { pct: '72.5', rpe: '8', rir: '2' };
  const row = (name, sets, reps, int, w, x = {}) => ({ name, sets, reps, int: { t: '', per: false, v: [], ...int }, w: { m: 'none', v: [], ...w }, note: '', marks: ['ok'], main: true, ...x });
  const rpe = (...v) => ({ t: 'rpe', per: v.length > 1, v: v.map(String) });
  const fx = v => ({ m: 'fixed', v: [String(v)] });
  const ps = (...v) => ({ m: 'fixed', per: true, v: v.map(String) });
  const A = (e, l, tone = 'ok') => ({ e, l, tone });

  const base = () => [
    row('相扑硬拉', 4, '3', rpe(7.5), fx(172.5)),
    row('暂停深蹲', 3, '5', rpe(7), fx(120), { note: '停顿 2 秒，下放控制 3 秒，膝盖别内扣' }),
    row('哑铃罗马尼亚硬拉', 3, '10', rpe(8), fx(40), { main: false }),
    row('悬垂举腿', 3, '12', {}, { m: 'bw' }, { main: false }),
  ];
  const more = () => [
    row('腿举', 3, '12', rpe(8), fx(190), { main: false }), row('腿弯举', 3, '12', rpe(8), fx(47.5), { main: false }),
    row('保加利亚分腿蹲', 3, '10', rpe(8), fx(20), { main: false }), row('杠铃划船', 4, '8', rpe(8), fx(70), { main: false }),
    row('高位下拉', 4, '10', rpe(8), fx(60), { main: false }), row('哑铃侧平举', 3, '15', rpe(8), fx(7.5), { main: false }),
    row('三头肌下压', 3, '12', rpe(8), fx(37.5), { main: false }), row('绳索面拉', 3, '15', rpe(7), fx(22.5), { main: false }),
  ];
  const SCN = {
    常规: () => ({ rows: base() }),
    逐组多值: () => ({ rows: [
      row('相扑硬拉', 4, '3', rpe(7, 7.5, 8, 8), ps(167.5, 172.5, 175, 175)),
      row('暂停深蹲', 6, '5', rpe(7), ps(110, 115, 120, 120, 122.5, 125)),
      row('竞技卧推', 5, '4', { t: 'pct', a: 'e1rm', per: true, v: ['70', '72.5', '75', '77.5', '80'] }, {}),
      row('竞技深蹲', 12, '2', rpe(6, 6, 6.5, 6.5, 7, 7, 7, 7.5, 7.5, 8, 8, 8.5), ps(120, 120, 125, 125, 130, 130, 130, 135, 135, 140, 140, 142.5), { note: '每分钟一组，共 12 组' }),
      row('杠铃划船', 4, '8-10', { t: 'rpe_range', v: ['7', '8'] }, { m: 'range', v: ['60', '70'] }, { main: false }),
      row('引体向上', 3, '力竭', {}, { m: 'bw' }, { main: false }),
      row('哑铃侧平举', 3, '12+', { t: 'rir', v: ['2'] }, fx(7.5), { main: false }),
    ] }),
    学员已练: () => ({ fed: 2, dayLock: true, rows: [
      row('相扑硬拉', 4, '3', rpe(7, 7.5, 8, 8), ps(167.5, 172.5, 175, 175), { locked: true, marks: ['ok', 'lock', 'video'], actual: [A('@7', '167.5×3'), A('@8', '172.5×3'), A('@8.5', '175×3'), A('@9.5', '175×2', 'off')] }),
      row('暂停深蹲', 3, '5', rpe(7), fx(120), { locked: true, marks: ['ok', 'lock'], actual: [A('@7', '120×5'), A('@7.5', '120×5'), A('', '120×5', 'missed'), A('@8', '110×5', 'added')] }),
      row('哑铃罗马尼亚硬拉', 3, '10', rpe(8), fx(40), { main: false, locked: true, marks: ['ok', 'lock', 'bang'], actual: [A('', '40×10', 'sys'), A('', '40×10', 'sys'), A('', '40×10', 'sys')] }),
      row('悬垂举腿', 3, '12', {}, { m: 'bw' }, { main: false }),
      row('绳索面拉', 0, '', {}, {}, { main: false, added: true, marks: [], actual: [A('@8', '22.5×15', 'added'), A('@8', '22.5×15', 'added'), A('@8.5', '22.5×15', 'added')] }),
    ] }),
    待填与出错: () => ({ pop: true, rows: [
      row('相扑硬拉', 4, '3', rpe(7.5), fx(172.5), { sel: true }),
      row('暂停深蹲', 3, '60', { t: 'rpe', per: true, v: ['7', '11', '7.5'] }, { m: 'range', v: ['130', '120'] }, { bad: { reps: true, int: [1], w: [0, 1] } }),
      row('箱式深蹲（自己写的名字）', 3, '5', rpe(7), fx(100), { marks: [] }),
      row('自创腿举', 3, '12', rpe(8), fx(180), { main: false, marks: ['custom', 'opaque'] }),
      row('杠铃划船', 4, '8', rpe(8), fx(70), { main: false, doubts: ['推断数值', '进了备注'], note: '原表：4x8 70kg 慢放' }),
      row('热身：髋部激活 5 分钟', 0, '', {}, {}, { main: false, marks: [] }),
      row('腿', 0, '', {}, {}, { main: false, marks: [], popHere: true }),
    ] }),
    空白日: () => ({ rows: [] }),
    只读: () => ({ ro: true, rows: base() }),
    '12 个动作': () => ({ rows: [...base(), ...more()] }),
  };

  let scn = '常规', day = SCN[scn](), anchor = collapsed, open = true;
  const card = document.createElement('div'); card.className = 'nc'; grid.appendChild(card);
  const dis = r => (day.ro || r.locked ? ' disabled' : '');

  const cellInput = (r, kind, i, ph) => `<input class="nc-cell${r.bad?.[kind]?.includes(i) ? ' bad' : ''}" data-k="${kind}" data-i="${i}" inputmode="decimal" placeholder="${ph}" value="${esc(r[kind === 'int' ? 'int' : 'w'].v[i] ?? '')}"${dis(r)}>`;
  const table = (r, ri) => {
    if (r.added) return actualOnly(r);
    const N = r.sets, it = r.int.t, iPer = r.int.per && N > 0 && PH[it], wPer = r.w.per && r.w.m === 'fixed' && N > 0, a = r.actual || [];
    const cols = Math.max(iPer ? N : 0, wPer ? N : 0, a.length, 1), bands = Math.ceil(cols / 6);
    const iv = it === 'pct' ? `pct:${r.int.a || 'one_rm'}` : it;
    const intLab = `<span class="nc-lab"><select data-act="int" class="${it && N ? '' : 'none'}"${dis(r)}>${INT.map(([v, l]) => `<option value="${v}"${v === iv ? ' selected' : ''}>${l}</option>`).join('')}</select>${PH[it] ? `<button type="button" class="nc-pill" data-act="per" aria-pressed="${!!r.int.per}"${dis(r)}${N ? '' : ' disabled'}>逐组</button>` : ''}</span>`;
    const wLab = `<span class="nc-lab"><select data-act="wm" class="${N && r.w.m !== 'none' ? '' : 'none'}"${dis(r)}>${WT.map(([v, l]) => `<option value="${v}"${v === r.w.m ? ' selected' : ''}>${l}</option>`).join('')}</select>${r.w.m === 'fixed' ? `<button type="button" class="nc-pill" data-act="wper" aria-pressed="${!!r.w.per}"${dis(r)}${N ? '' : ' disabled'}>逐组</button>` : ''}</span>`;
    let h = '';
    for (let b = 0; b < bands; b++) {
      const s = b * 6, e = Math.min(cols, s + 6), idx = [...Array(e - s)].map((_, k) => s + k), first = b === 0, span = Math.min(a.length ? Math.max(N, 1) : cols, 6);
      if (cols > 1) h += `<div class="nc-line nums${first ? '' : ' band'}"><span></span>${idx.map(i => `<span>${i < N ? i + 1 : '+' + (i - N + 1)}</span>`).join('')}</div>`;
      // intensity line
      if (iPer) h += `<div class="nc-line">${first ? intLab : '<span></span>'}${idx.map(i => (i < N ? cellInput(r, 'int', i, PH[it]) : '<span></span>')).join('')}</div>`;
      else if (first) {
        let body = '';
        if (!N) body = '';
        else if (PH[it]) body = `<span class="nc-merge one" style="grid-column: span ${span}">${cellInput(r, 'int', 0, PH[it])}</span>`;
        else if (it === 'rpe_range') body = `<span class="nc-merge range" style="grid-column: span ${Math.max(span, 3)}">${cellInput(r, 'int', 0, '7')}<i class="sep">–</i>${cellInput(r, 'int', 1, '8')}</span>`;
        h += `<div class="nc-line">${intLab}${body}</div>`;
      }
      // weight line
      if (wPer) h += `<div class="nc-line">${first ? wLab : '<span></span>'}${idx.map(i => (i < N ? cellInput(r, 'w', i, 'kg') : '<span></span>')).join('')}</div>`;
      else if (first) {
        let body = '';
        if (!N) body = '';
        else if (r.w.m === 'fixed') body = `<span class="nc-merge one" style="grid-column: span ${span}">${cellInput(r, 'w', 0, 'kg')}</span>`;
        else if (r.w.m === 'range') body = `<span class="nc-merge range" style="grid-column: span ${Math.max(span, 3)}">${cellInput(r, 'w', 0, '165')}<i class="sep">–</i>${cellInput(r, 'w', 1, '175')}<i class="unit">kg</i></span>`;
        h += `<div class="nc-line">${wLab}${body}</div>`;
      }
      if (a.length) h += actualLines(a, idx, first);
    }
    return h;
  };
  const chip = (x, key) => (x && x[key] ? `<span class="nc-chip ${x.tone === 'added' ? '' : x.tone}">${esc(x[key])}</span>` : '<span></span>');
  const actualLines = (a, idx, first) => `<div class="nc-line actual"><span class="nc-lab">${first ? '<span class="act">实际</span>' : ''}</span>${idx.map(i => chip(a[i], 'e')).join('')}</div><div class="nc-line actual"><span></span>${idx.map(i => chip(a[i], 'l')).join('')}</div>`;
  const actualOnly = r => { const a = r.actual, idx = a.map((_, i) => i); return `<div class="nc-line nums"><span></span>${idx.map(i => `<span>${i + 1}</span>`).join('')}</div>${actualLines(a, idx, true)}`; };

  const MARK = { ok: '<span class="nc-mark ok" title="已关联动作库">✓</span>', custom: '<span class="nc-mark" title="自定义动作">定</span>', opaque: '<span class="nc-mark" title="含 App 设定的逐组次数/休息/备注">≠</span>', lock: '<span class="nc-mark" title="学员已打卡，此行不可修改">锁</span>', bang: '<span class="nc-mark warn" title="学员刚打了卡，该行已锁定并还原">!</span>', video: '<span class="nc-mark video">▶ 2</span>' };
  const rowHtml = (r, ri, n) => {
    const fail = r.reps === '力竭', nums = r.added ? true : Math.max(r.int.per && PH[r.int.t] ? r.sets : 0, r.w.per && r.w.m === 'fixed' ? r.sets : 0, (r.actual || []).length) > 1;
    const sr = r.added ? '<span class="dash">–</span><i class="x">×</i><span class="dash">–</span>'
      : `<input data-act="sets" inputmode="numeric" value="${r.sets || ''}" placeholder="—"${dis(r)}>组<i class="x">×</i><input class="reps${r.bad?.reps ? ' bad' : ''}" data-act="reps" value="${fail ? '' : esc(r.reps)}" placeholder="${fail ? '力竭' : '—'}"${dis(r)}${fail ? ' disabled' : ''}>次<button type="button" class="nc-pill" data-act="fail" aria-pressed="${fail}"${dis(r)}>力竭</button>`;
    return `<div class="nc-row${r.sel ? ' sel' : ''}${r.locked ? ' locked' : ''}${r.doubts ? ' doubt' : ''}${nums ? ' has-nums' : ''}" data-ri="${ri}">
      <div class="nc-idx${day.ro || day.dayLock || r.added ? '' : ' drag'}"><span>${n}</span></div>
      <div class="nc-left"><div class="nc-name">${r.added ? `<input value="${esc(r.name)}" disabled><span class="nc-mark tag">学员自加</span>` : `<input data-act="name" placeholder="输入动作…" value="${esc(r.name)}"${r.popHere ? ' data-pop' : ''}${dis(r)}>`}${(r.marks || []).map(m => MARK[m]).join('')}</div><div class="nc-sr">${sr}</div></div>
      <div class="nc-table">${table(r, ri)}</div>
      ${r.added ? '<span></span>' : `<textarea class="nc-note" data-act="note" rows="2" placeholder="${day.ro || r.locked ? '' : '备注'}"${dis(r)}>${esc(r.note)}</textarea>`}
      ${day.ro || r.locked || r.added ? '' : '<button type="button" class="nc-del" data-act="del" title="删除这一行">✕</button>'}
      ${r.doubts ? `<div class="nc-doubt">${r.doubts.map(d => `<span>${d}</span>`).join('')}<button type="button" data-act="confirm">确认</button></div>` : ''}
    </div>`;
  };
  const tierSum = rows => {
    const sets = rows.reduce((s, r) => s + (r.sets || 0), 0);
    const ton = rows.reduce((s, r) => { const reps = parseInt(r.reps, 10) || 0; if (!r.sets || r.w.m !== 'fixed') return s; return s + [...Array(r.sets)].reduce((t, _, i) => t + (parseFloat(r.w.per ? r.w.v[i] : r.w.v[0]) || 0) * reps, 0); }, 0);
    return sets ? `${sets} 组${ton ? ` · 总重 ${Math.round(ton * 10) / 10 === Math.round(ton) ? Math.round(ton).toLocaleString('zh-CN') : ton.toLocaleString('zh-CN')} kg` : ''}` : '';
  };
  const DOW = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  const render = () => {
    const keep = $('.nc-body', card)?.scrollTop || 0;
    const label = (anchor.getAttribute('aria-label') || 'W2 D1').replace(' ', ' · '), date = ($('.block-date span', anchor)?.textContent || '').split('·').pop().trim();
    const main = day.rows.filter(r => r.main), aux = day.rows.filter(r => !r.main);
    let n = 0; const list = rows => rows.map(r => rowHtml(r, day.rows.indexOf(r), ++n)).join('');
    const tier = (cls, name, rows, add) => (day.ro && !rows.length ? '' : `<div class="nc-tier ${cls}"><i></i><b>${name}</b><span>${tierSum(rows)}</span></div>${list(rows)}${day.ro ? '' : `<button type="button" class="nc-add" data-act="add" data-main="${cls === 'main'}">＋ ${add}</button>`}`);
    card.className = `nc${day.ro ? ' ro' : ''}${day.dayLock ? ' daylock' : ''}`;
    card.innerHTML = `<div class="nc-head"><strong>${esc(label)}</strong><button type="button" class="nc-date"${day.ro || day.dayLock ? ' disabled' : ''}>${DOW[+anchor.dataset.dow || 0]} ${esc(date)}</button>${day.fed ? `<span class="nc-badge">已反馈 ${day.fed}</span>` : ''}<div class="nc-head-actions">${day.ro ? '' : '<button type="button" class="nc-shift">→ 后移…</button>'}<button type="button" class="nc-close" data-act="close">Esc 收起</button></div></div>
      <div class="nc-body">${tier('main', '主项及变式', main, '主项/主项变式')}${tier('aux', '辅助项', aux, '辅助项')}</div>`;
    $('.nc-body', card).scrollTop = keep;
    card.querySelectorAll('.nc-note').forEach(fit);
    place();
    const pin = day.pop && $('[data-pop]', card);
    if (pin) { const p = document.createElement('div'); p.className = 'nc-pop'; p.innerHTML = '<div class="on">腿举 <small>别名「倒蹬」</small></div><div>腿弯举</div><div>腿屈伸</div><div>直腿硬拉</div><div class="create">＋ 创建自定义「腿」</div>'; card.appendChild(p); const a = pin.getBoundingClientRect(), c = card.getBoundingClientRect(); p.style.left = `${a.left - c.left}px`; p.style.top = `${a.bottom - c.top + 4}px`; }
  };
  const fit = ta => { ta.style.height = 'auto'; ta.style.height = `${Math.max(51, ta.scrollHeight + 2)}px`; };
  const place = () => {
    document.querySelectorAll('.nc-anchor').forEach(n => n.classList.remove('nc-anchor'));
    card.hidden = !open; if (!open) return;
    anchor.classList.add('nc-anchor');
    const s = scroller.getBoundingClientRect(), g = grid.getBoundingClientRect(), c = anchor.getBoundingClientRect(), sw = scroller.clientWidth;
    const W = Math.min(888, sw - 28), minL = s.left + 14, maxR = s.left + sw - 14;
    let L = c.left; if (L + W > maxR) L = c.right - W; L = Math.max(minL, Math.min(L, maxR - W));
    card.style.width = `${W}px`; card.style.left = `${L - g.left}px`; card.style.top = `${c.top - g.top}px`; card.style.maxHeight = `${Math.min(660, scroller.clientHeight - 28)}px`;
  };
  const show = () => { render(); card.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };

  card.addEventListener('click', e => {
    const t = e.target.closest('[data-act]'); if (!t) return; const act = t.dataset.act, el = t.closest('.nc-row'), r = el && day.rows[+el.dataset.ri];
    if (act === 'close') { open = false; place(); return; }
    if (act === 'add') { day.pop = false; day.rows.push(row('', 0, '', {}, { m: 'fixed', v: [''] }, { main: t.dataset.main === 'true', marks: [] })); render(); const rows = card.querySelectorAll(`.nc-row`); [...rows].find(x => +x.dataset.ri === day.rows.length - 1)?.querySelector('input')?.focus(); return; }
    if (!r) return;
    if (act === 'del') { day.rows.splice(+el.dataset.ri, 1); render(); }
    else if (act === 'per') { r.int.per = !r.int.per; const v0 = r.int.v.find(Boolean) || ''; r.int.v = r.int.per ? [...Array(r.sets)].map((_, i) => r.int.v[i] ?? v0) : [v0]; if (r.int.per && r.int.v.every(v => !v)) r.int.v = r.int.v.map(() => ''); else if (r.int.per) r.int.v = r.int.v.map(v => v || v0); render(); }
    else if (act === 'wper') { const v0 = r.w.v.find(Boolean) || ''; r.w.per = !r.w.per; r.w.v = r.w.per ? [...Array(r.sets)].map((_, i) => r.w.v[i] || v0) : [v0]; render(); }
    else if (act === 'fail') { r.reps = r.reps === '力竭' ? '' : '力竭'; render(); }
    else if (act === 'confirm') { delete r.doubts; render(); }
  });
  card.addEventListener('change', e => {
    const t = e.target, el = t.closest('.nc-row'), r = el && day.rows[+el.dataset.ri]; if (!r) return; const act = t.dataset.act;
    if (act === 'sets') { const n = Math.max(0, Math.min(12, parseInt(t.value.replace(/\D/g, ''), 10) || 0)); const grow = arr => [...Array(n)].map((_, i) => arr[i] ?? arr[arr.length - 1] ?? ''); if (r.int.per) r.int.v = grow(r.int.v); if (r.w.per) r.w.v = grow(r.w.v); r.sets = n; render(); }
    else if (act === 'int') { const [type, a] = t.value.split(':'); r.int = { t: type, a, per: false, v: [] }; render(); }
    else if (act === 'wm') { const v0 = r.w.v.find(Boolean) || ''; r.w = { m: t.value, per: false, v: t.value === 'fixed' ? [v0] : [] }; if (t.value === 'bw') { if (r.int.t === 'rpe_range') r.int = { t: '', per: false, v: [] }; } render(); }
  });
  card.addEventListener('input', e => {
    const t = e.target, el = t.closest('.nc-row'), r = el && day.rows[+el.dataset.ri]; if (!r) return;
    if (t.classList.contains('nc-note')) { r.note = t.value; fit(t); }
    else if (t.dataset.k) { r[t.dataset.k === 'int' ? 'int' : 'w'].v[+t.dataset.i] = t.value; const sum = el.parentElement; }
    else if (t.dataset.act === 'reps') r.reps = t.value;
    else if (t.dataset.act === 'name') { r.name = t.value; }
  });
  grid.addEventListener('click', e => {
    if (e.target.closest('.nc')) return; const c = e.target.closest('.block-cell'); if (!c || c.classList.contains('is-rest') || /休息日/.test(c.textContent)) return;
    anchor = c; open = true; show();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && open) { open = false; place(); } });

  const bar = document.createElement('div'); bar.className = 'mock-bar';
  bar.innerHTML = Object.keys(SCN).map(k => `<button data-v="${k}">${k}</button>`).join('');
  document.body.appendChild(bar);
  const setScn = k => { scn = k; day = SCN[k](); open = true; bar.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === k))); show(); };
  bar.addEventListener('click', e => { const b = e.target.closest('button'); if (b) setScn(b.dataset.v); });
  window.addEventListener('resize', place);
  window.__setScn = setScn;
  const s = scroller.getBoundingClientRect(), w = week.getBoundingClientRect();
  scroller.scrollTop += w.top - (s.top + scroller.clientHeight * 0.25);
  setScn('常规');
})();
