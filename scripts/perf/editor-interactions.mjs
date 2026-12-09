// 计划编辑器生产构建的交互到呈现基准，仅接受 127.0.0.1；使用本机种子库。
// MEETPR_DEV_BACKEND_TARGET=http://127.0.0.1:3300 npm run build
// MEETPR_DEV_BACKEND_TARGET=http://127.0.0.1:3300 npx vite preview --host 127.0.0.1 --port 5191 --strictPort
// 在已加载 COACH_EMAIL / COACH_PASSWORD 的终端运行：
// node scripts/perf/editor-interactions.mjs --base-url http://127.0.0.1:5191 --label local [--profile]
// 前四组与 94ee22c 基线相同；menu 单列普通按钮。结果写在本脚本同级的 out/。
import { chromium } from 'playwright-core'
import { parseArgs } from 'node:util'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const {values: opt} = parseArgs({options:{
  'base-url': {type:'string', default:'http://127.0.0.1:5191'}, label:{type:'string'},
  chrome:{type:'string',default:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'},
  profile:{type:'boolean',default:false},
}})
const url = new URL(opt['base-url'])
if (url.protocol!=='http:' || url.hostname!=='127.0.0.1' || url.href!==url.origin+'/' ||
    !/^[a-z0-9_-]{1,64}$/i.test(opt.label || '')) throw Error('Expected a loopback origin and a simple --label')
const out = join(dirname(fileURLToPath(import.meta.url)), 'out')
const method = 'Trusted pointerdown/keydown timestamp to next presentation. For click wait through click dispatch. Prefer matching native Event Timing (8ms rounding, 16ms collection floor), otherwise rAF + MessageChannel after rendering opportunity. Browser paint is estimated for fallback samples. Ready waits excluded.'
const sleep = ms => new Promise(done=>setTimeout(done,ms))
const q = (values,p) => [...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]
const output = {label:opt.label,method,thresholdMs:100,groups:[],rows:[]}
let token

async function api(path, body) {
  const verb = body===undefined ? 'GET' : 'POST'
  for (let attempt=0; ;attempt++) {
    const res = await fetch(url.origin+'/api'+path,{method:verb,redirect:'error',
      headers:{'Content-Type':'application/json','X-MeetPR-Caps':'set-weight-nullable',
        ...(token ? {Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)})
    if (res.status===429 && attempt<3) {
      const retry = Number(res.headers.get('Retry-After') || 60)
      await sleep(Math.min(120, Math.max(1, retry || 60))*1000)
      continue
    }
    if (!res.ok) {
      const code = (await res.json().catch(()=>null))?.error
      throw Error(`${verb} ${path.split('?')[0]} HTTP ${res.status} ${/^[A-Z0-9_]+$/.test(code)?code:''}`)
    }
    return res.json()
  }
}
async function ensurePlan(student, size, exercises) {
  const name = 'DIAG-lag9-v1-W'+size
  const matches = (await api('/students/'+student.id+'/plans')).plans.filter(p=>p.name===name)
  if (matches.length>1) throw Error('Duplicate named fixture')
  const start = '2030-01-07'
  const end = new Date(Date.parse(start)+86400000*(size*7-1)).toISOString().slice(0,10)
  const plan = matches[0] || await api('/plans',{name,trainee_id:student.id,kind:'regular',
    start_date:start,end_date:end,plan_weeks:size,anchor_weekday:1,source:'coach'})
  if (plan.status!=='draft' || plan.plan_weeks!==size || plan.start_date!==start || plan.trainee_id!==student.id)
    throw Error('Fixture identity or status mismatch')
  const read = () => api('/plans/'+plan.id+'?include_rest_days=true')
  const valid = d => d.exercises.length===8 && d.exercises.every(e=>e.sets.length===5)
  const existing = (await read()).days
  const slots = new Map(existing.map(d=>[d.week_number+':'+d.day_of_week,d]))
  if (slots.size!==existing.length) throw Error('Duplicate fixture day')
  const missing = []
  for (let week=1;week<=size;week++) for(let day=1;day<=7;day++) {
    const saved = slots.get(week+':'+day)
    if (saved) {
      if (!valid(saved)) throw Error('Existing fixture day has unexpected shape')
      continue
    }
    missing.push({week_number:week,day_of_week:day,sort_order:0,exercises:exercises.map((e,r)=>({
      exercise_id:e.id,is_main_lift:r<2,sort_order:r,sets:Array.from({length:5},(_,i)=>({
        set_number:i+1,target_reps:3,intensity_mode:'weight',target_value:'110',set_type:'working',
      })),
    }))})
  }
  for(let i=0;i<missing.length;i+=7) await api('/plans/'+plan.id+'/days/batch?include_rest_days=true&allow_empty_training_days=true',
    {delete_day_ids:[],upsert_days:missing.slice(i,i+7)})
  const saved = await read()
  if (saved.days.length!==7*size || !saved.days.every(valid)) throw Error('Fixture verification failed')
  return plan
}

// In-page collectors never retain text, DOM content, API payloads or request headers.
function installClock() {
  const events=[], tasks=[]
  new PerformanceObserver(list=>{for(const e of list.getEntries()) events.push({name:e.name,t:e.startTime,d:e.duration})})
    .observe({type:'event',durationThreshold:16})
  new PerformanceObserver(list=>{for(const e of list.getEntries()) tasks.push({t:e.startTime,d:e.duration})})
    .observe({type:'longtask'})
  let armed, start
  const paint = (endEvent) => {
    const a=armed
    armed=null
    requestAnimationFrame(()=>{
      const channel=new MessageChannel()
      channel.port1.onmessage=()=>{
        a.done({start, end:endEvent.timeStamp, event:endEvent.type, proxy:performance.now()-start})
        channel.port1.close();channel.port2.close()
      }
      channel.port2.postMessage(0)
    })
  }
  window.addEventListener('pointerdown',e=>{if(armed?.kind==='click' && e.isTrusted) start=e.timeStamp},true)
  window.addEventListener('click',e=>{if(armed?.kind==='click' && e.isTrusted) {
    if (start===null) start=e.timeStamp
    paint(e)
  }},true)
  window.addEventListener('keydown',e=>{if(armed?.kind==='key' && e.isTrusted && e.key===armed.key) {
    start=e.timeStamp;paint(e)
  }},true)
  window.lagClock={arm(kind,key){
    start=null
    this.pending=new Promise(done=>{armed={kind,key,done}})
  },events,tasks}
}

async function scenario(browser, session, students, plans, size, rate, only, capture) {
  const context = await browser.newContext({locale:'zh-CN',viewport:{width:1440,height:1000},serviceWorkers:'block'})
  try {
    await context.route('**/*',route=>{
      const target=new URL(route.request().url())
      return target.origin===url.origin ? route.continue() : route.abort()
    })
    await context.addInitScript(({login,students,plans})=>{
      localStorage.setItem('mpw.user',JSON.stringify(login.user))
      localStorage.setItem('mpw.accessToken',login.accessToken)
      localStorage.setItem('mpw.refreshToken',login.refreshToken)
      students.forEach((s,i)=>localStorage.setItem('mpw.lastPlan.'+s.id,plans[i].id))
    },{login:session,students:students.map(({id})=>({id})),plans:plans.map(({id})=>({id}))})
    await context.addInitScript(installClock)
    const page=await context.newPage(), cdp=await context.newCDPSession(page)
    page.setDefaultTimeout(30000)
    let checks=0
    page.on('request',req=>{if(new URL(req.url()).searchParams.has('_meetpr_build_check')) checks++})
    await page.goto(url.origin+'/coach?view=messages&studentId='+students[0].id+'&lang=zh')
    const cycle=page.locator('[data-plan-menu-trigger]').filter({hasText:plans[0].name}).last()
    const grid=page.locator('.block-grid').last()
    const day=n=>grid.locator(`[data-block-week="${n}"][data-dx="0"]`)
    await cycle.waitFor()
    await day(1).waitFor()
    // Ensure the measured subtree is this size even if a previous cycle is also shown.
    const weekLabels = await grid.locator('[data-week-slot]').count()
    if (weekLabels!==size) throw Error('Wrong week count: '+weekLabels+' for W'+size)
    await cdp.send('Emulation.setCPUThrottlingRate',{rate})
    const items=[]
    const started=await page.evaluate(()=>performance.now())
    async function take(group,action,kind,key,drive) {
      await page.evaluate(([kind,key])=>window.lagClock.arm(kind,key),[kind,key])
      await drive()
      const sample=await page.evaluate(()=>Promise.race([window.lagClock.pending,
        new Promise((_,reject)=>setTimeout(()=>reject(Error('No matching trusted event')),4000))]))
      items.push({group,action,...sample})
    }
    const click=(group,action,target)=>take(group,action,'click',null,()=>target.click())
    const press=(group,action,key,shortcut=key)=>take(group,action,'key',key,()=>page.keyboard.press(shortcut))
    const open=async(n=1)=>{await day(n).locator('.block-date').click();await grid.locator('.is-editing').waitFor()}
    const input=()=>grid.locator('.is-editing [data-c="note"] :is(input,textarea):enabled').first()
    async function readyStudent(i) {
      await page.locator('.student-rail-row[aria-current="true"] .student-rail-name b')
        .filter({hasText:students[i].alias ?? students[i].display_name}).waitFor({state:'attached'})
      await cycle.waitFor();await day(1).waitFor()
    }
    const groups=only?[only]:['view','type','cell','button','menu']
    for (const group of groups) {
      if (capture) {
        await cdp.send('Performance.enable')
        await cdp.send('Profiler.enable')
        await cdp.send('Profiler.start')
      }
      if (group==='view') {
        for(let i=0;i<4;i++) {
          const byDay=i%2===0
          await click(group,'layout',grid.locator('[aria-label="'+(byDay?'按天排':'按周排')+'"]'))
          await grid.locator('[data-block-week="1"]').first().waitFor()
          if (await grid.getAttribute('data-layout')!==(byDay?'by-day':'by-week')) throw Error('Layout did not change')
          await click(group,'open day',day(1+i%2).locator('.block-date'))
          await grid.locator('.is-editing').waitFor()
          await press(group,'close day','Escape')
          await grid.locator('.is-editing').waitFor({state:'detached'})
          const dir=byDay?'ArrowRight':'ArrowLeft'
          await press(group,'week shortcut',dir,'Alt+'+dir)
        }
        for(let i=0;i<4;i++) {
          const target=(i+1)%2
          await page.locator('.student-rail header').hover()
          const label=students[target].alias ?? students[target].display_name
          const row=page.locator('.student-rail-row').filter({has:page.getByText(label,{exact:true})})
          await click(group,'student',row)
          await readyStudent(target)
        }
        await click(group,'board',page.locator('[data-tour-nav="board"]'))
        await page.locator('.overview-page').waitFor()
        await click(group,'editor',page.locator('[data-tour-nav="editor"]'))
        await readyStudent(0)
      } else if (group==='type') {
        await open()
        await input().click()
        const before=await input().inputValue()
        await page.keyboard.press('End')
        for(let i=0;i<20;i++) await press(group,'note','a')
        if (await input().inputValue()!==before+'a'.repeat(20)) throw Error('Typing postcondition failed')
        await input().fill(before)
        await page.keyboard.press('Escape')
      } else if (group==='cell') {
        await open()
        const sets=grid.locator('.is-editing [data-plan-cell="sets"] input:enabled').first()
        const reps=grid.locator('.is-editing [data-plan-cell="reps"] input:enabled').first()
        const selected=field=>grid.locator(`.plan-cell-selected[data-plan-cell="${field}"]`).waitFor()
        for(let i=0;i<6;i++) {
          await click(group,'click sets',sets);await selected('sets')
          await press(group,'Tab','Tab');await selected('reps')
          await press(group,'left','ArrowLeft');await selected('sets')
          await click(group,'click reps',reps);await selected('reps')
        }
        await page.keyboard.press('Escape')
      } else if (group==='menu') {
        const column=grid.locator('.block-column').first()
        for (let i=0;i<20;i++) {
          await click(group,'open weekday menu',column.locator('button'))
          await column.locator('select').waitFor()
          await page.keyboard.press('Tab')
          await column.locator('select').waitFor({state:'detached'})
        }
      } else {
        const button=page.locator('.show-actuals').first()
        for(let i=0;i<20;i++) {
          const before=await button.getAttribute('aria-checked')
          await click(group,'actuals',button)
          if (await button.getAttribute('aria-checked')===before) throw Error('Button postcondition failed')
        }
      }
      if (capture) {
        const {profile}=await cdp.send('Profiler.stop')
        const {metrics}=await cdp.send('Performance.getMetrics')
        const nav=metrics.find(m=>m.name==='NavigationStart')?.value
        if (!nav) throw Error('Missing CDP navigation clock for profiling')
        await saveProfile(profile,size,rate,group,items,nav)
      }
    }
    await page.waitForTimeout(175)
    const {events,tasks}=await page.evaluate(()=>({events:window.lagClock.events,tasks:window.lagClock.tasks}))
    for (const s of items) {
      const match=events.find(e=>e.name===s.event && Math.abs(e.t-s.end)<0.01)
      s.native=!!match
      s.ms=match?Math.max(0,match.t+match.d-s.start):s.proxy
      s.longtasks=tasks.filter(t=>t.t<s.start+s.ms && t.t+t.d>s.start).length
    }
    return {size,rate,buildChecks:checks,elapsedSinceNavigationMs:await page.evaluate(()=>performance.now()),measurementStartMs:started,items}
  } finally { await context.close() }
}
async function save(name, data) {
  const dest=join(out,name)
  await writeFile(dest+'.tmp',JSON.stringify(data,null,2))
  await rename(dest+'.tmp',dest)
}
async function saveProfile(profile,size,rate,group,items,nav) {
  // Retain the full profile for DevTools; rank only on-CPU samples in measured event windows.
  let clock=profile.startTime
  const windows=items.map(s=>[(nav+s.start/1000)*1e6,(nav+(s.start+s.proxy)/1000)*1e6])
  const times=new Map(), nodes=new Map(profile.nodes.map(n=>[n.id,n.callFrame]))
  for(const n of profile.nodes) {
    const f=n.callFrame
    if (/^https?:/.test(f.url)) f.url=new URL(f.url).pathname
  }
  profile.samples.forEach((id,i)=>{
    clock+=profile.timeDeltas[i]
    const f=nodes.get(id)
    if (f.functionName==='(idle)' || !windows.some(([a,b])=>clock>=a && clock<=b)) return
    const key=(f.functionName || '(anonymous)')+' '+f.url+':'+(f.lineNumber+1)+':'+(f.columnNumber+1)
    times.set(key,(times.get(key)||0)+profile.timeDeltas[i])
  })
  output.profile={size,rate,group,top20:[...times].sort((a,b)=>b[1]-a[1]).slice(0,20)
    .map(([frame,us])=>({frame,selfMs:Math.round(us/100)/10}))}
  await save(opt.label+'.cpuprofile',profile)
  console.table(output.profile.top20)
}
async function main() {
  if (!process.env.COACH_EMAIL || !process.env.COACH_PASSWORD) throw Error('Missing local seed coach environment')
  const login=await api('/auth/email/login',{email:process.env.COACH_EMAIL,password:process.env.COACH_PASSWORD})
  if (login.user?.role!=='coach' || !login.accessToken || !login.refreshToken) throw Error('Expected local coach session')
  token=login.accessToken
  const session={user:{id:login.user.id,role:'coach',phone:login.user.phone,createdAt:login.user.createdAt},
    accessToken:token,refreshToken:login.refreshToken}
  const students=(await api('/coach/students')).students.filter(s=>s.bond_status!=='ended').sort((a,b)=>a.id.localeCompare(b.id)).slice(0,2)
  const catalog=(await api('/exercises')).exercises.filter(e=>!e.created_by_coach_id).sort((a,b)=>a.id.localeCompare(b.id)).slice(0,8)
  if (students.length!==2 || catalog.length!==8) throw Error('Need two active seed students and eight exercises')
  const fixtures=new Map()
  for(const size of [4,16]) {
    const plans=[]
    for(const s of students) plans.push(await ensurePlan(s,size,catalog))
    fixtures.set(size,plans)
  }
  await mkdir(out,{recursive:true})
  const browser=await chromium.launch({executablePath:opt.chrome,headless:true,args:['--disable-background-networking']})
  try {
    output.browser=browser.version()
    console.log(method)
    for(const [size,plans] of fixtures) for(const rate of [1,4]) {
      const result=await scenario(browser,session,students,plans,size,rate)
      output.groups.push(result)
      for(const group of ['view','type','cell','button','menu']) {
        const samples=result.items.filter(s=>s.group===group), values=samples.map(s=>s.ms)
        if(values.length<20) throw Error('Too few samples: '+group)
        const p95=q(values,.95)
        output.rows.push({size,rate,group,n:values.length,native:samples.filter(s=>s.native).length,
          p50:+q(values,.5).toFixed(1),p95:+p95.toFixed(1),worst:+Math.max(...values).toFixed(1),red:p95>100})
      }
      await save(opt.label+'.json',output)
    }
    console.table(output.rows)
    if(opt.profile) {
      console.log('压缩函数定位请使用源码映射。构建命令：MEETPR_DEV_BACKEND_TARGET=http://127.0.0.1:3300 node_modules/.bin/vite build --sourcemap')
      const slow=[...output.rows].sort((a,b)=>b.p95-a.p95)[0]
      await scenario(browser,session,students,fixtures.get(slow.size),slow.size,slow.rate,slow.group,true)
      await save(opt.label+'.json',output)
    }
    if(output.rows.some(r=>r.red)) process.exitCode=1
  } finally { await browser.close() }
}
main().catch(err=>{
  // Avoid printing request bodies, headers, page HTML or login input on failure.
  let msg=String(err.message).split('\n').slice(0,2).join(' ')
  for(const val of [process.env.COACH_EMAIL,process.env.COACH_PASSWORD,token]) if(val) msg=msg.replaceAll(val,'<redacted>')
  console.error('[DEBUG-lag9]',msg)
  process.exitCode=2
})
