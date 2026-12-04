// 总览表格重排：在页面里执行的函数（由 board.mjs、ext.mjs 共用）。stats 是按学员 id 收集到的 { one_rm, w4 }。
export const BOARD_FN = (stats) => {
  const NAMES = { '许诺': 'A', '陈屿': 'B', '林可': 'C', '沈一舟': 'D', '唐蔚': 'E', '顾晨': 'F' }, log = [];
  const head = document.querySelector('.roster-overview-head');
  head.innerHTML = '<span>学员</span><span>提醒</span><span>近 4 周训练</span><span>PR / e1RM</span><span class="roster-cell-right">距赛</span>';
  document.querySelectorAll('.roster-overview-row').forEach((row) => {
    const id = row.getAttribute('data-student-id'), st = stats[id] || {}, kids = [...row.children];
    const [stu, tags, comp, ton, e1, dist] = kids;
    const nm = stu.querySelector('b'); if (nm && NAMES[nm.textContent.trim()]) nm.textContent = '学员 ' + NAMES[nm.textContent.trim()];
    // 1 提醒：留言、视频是要教练处理的，写成一行字；其余按紧急程度只留一个状态，剩下的收成「+N」
    const btns = [...tags.querySelectorAll('button[data-alert-kind]')].map((x) => ({ kind: x.getAttribute('data-alert-kind'), text: x.textContent.trim(), n: +(x.querySelector('b') || {}).textContent || 0 }));
    const acts = btns.filter((x) => x.kind === 'chat' || x.kind === 'videos');
    const svc = btns.find((x) => x.kind === 'service_term'), states = [];
    if (svc && /过期|今天/.test(svc.text)) states.push({ t: svc.text, c: 'bad', p: 0 });
    else if (svc && svc.n <= 7) states.push({ t: svc.text, c: 'warn', p: 1 });
    btns.forEach((x) => { if (['chat', 'videos', 'service_term', 'incomplete', 'behind'].includes(x.kind)) return; states.push({ t: x.text, c: /完成率低|RPE|未排|结束/.test(x.text) ? 'bad' : 'warn', p: /完成率低/.test(x.text) ? 2 : 3 }); });
    states.sort((a, b) => a.p - b.p);
    const behind = btns.find((x) => x.kind === 'behind');
    let h = '';
    if (acts.length) h += '<span class="rd-acts">' + acts.map((x) => `<button>${x.text.replace(/\s*(\d+)$/, ' <b>$1</b>')}</button>`).join('') + '</span>';
    if (states.length) h += `<span class="rd-state ${states[0].c}">${states[0].t}</span>` + (states.length > 1 ? `<span class="rd-more">+${states.length - 1}</span>` : '');
    if (!h) h = '<span class="rd-none">—</span>';
    const todo = document.createElement('div'); todo.className = 'rd-todo'; todo.innerHTML = h; tags.replaceWith(todo);
    // 2 完成率：不用百分比，写近 4 周练了几天 / 排了几天；落后的天数跟在后面
    const done = document.createElement('span'), w4 = st.w4;
    if (w4 && w4.total_planned_days) { done.className = 'rd-done' + (comp.classList.contains('bad') ? ' bad' : ''); done.innerHTML = `<i><em style="width:${Math.round(100 * w4.trained_days / w4.total_planned_days)}%"></em></i><span>${w4.trained_days} / ${w4.total_planned_days}<small>练</small></span>`; }
    else { done.className = 'rd-none'; done.textContent = '—'; }
    comp.replaceWith(done);
    // 3 周总量：删掉
    ton.remove();
    // 4 力量：两排，上面 PR（学员登记的 1RM），下面 e1RM（最近实测，带趋势）
    const fam = ['squat', 'bench', 'deadlift'], ab = ['S', 'B', 'D'], lifts = document.createElement('span'); lifts.className = 'rd-lifts';
    const pr = fam.map((f, i) => { const v = st.one_rm && st.one_rm[f]; return v != null && isFinite(+v) ? `<span class="pr"><small>${ab[i]}</small><b>${Math.round(+v)}</b></span>` : `<span class="pr nil"><small>${ab[i]}</small><b>—</b></span>`; });
    const es = fam.map((f, i) => { const em = e1.querySelector(`[data-testid="roster-e1rm-${f}"]`); if (!em || em.classList.contains('registered') || !/实测/.test(em.title || '') || /尚无实测/.test(em.title || '')) return `<span class="e1 nil"><small>${ab[i]}</small><b>—</b></span>`; const tr = em.querySelector('i'), cls = tr ? (/up/.test(tr.className) ? 'up' : /down/.test(tr.className) ? 'down' : 'flat') : ''; return `<span class="e1"><small>${ab[i]}</small><b>${em.querySelector('b').textContent}</b>${tr ? `<i class="${cls}">${tr.textContent}</i>` : ''}</span>`; });
    lifts.innerHTML = '<small>PR</small>' + pr.join('') + '<small>e1RM</small>' + es.join('');
    e1.replaceWith(lifts);
    log.push([nm && nm.textContent, btns.map((x) => x.kind + ':' + x.text).join(','), w4 && (w4.trained_days + '/' + w4.total_planned_days), JSON.stringify(st.one_rm), e1.textContent.slice(0, 30)].join(' | '));
  });
  return log;
};
export function collectStats(page) { const stats = {}; page.on('response', async (r) => { try { const j = await r.json(); if (j && j.one_rm && j.recent_4w) { const m = new URL(r.url()).pathname.match(/[0-9a-f]{8}-[0-9a-f-]{27}/); if (m) stats[m[0]] = { one_rm: j.one_rm, w4: j.recent_4w }; } } catch (e) {} }); return stats; }
