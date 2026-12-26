import { blockRow, blockWeeks } from './blockGridTestUtils'
import { describe, expect, it } from 'vitest'
import type { ExerciseResponse } from '../../api/types'
import type { ExerciseRow } from './types'
import { createClipboardStore } from './clipboardStore'
import { ExerciseIndex } from './exerciseIndex'
import {
  formatTranslatedDaysPasteStatus,
  encodeGridClipboard, removeCutRows,
  parseClipboardRows,
  serializeRowsForClipboard,
} from './clipboard'

function exercise(id: string, name: string): ExerciseResponse {
  return {
    id,
    name,
    name_en: null,
    exercise_type: 'accessory',
    main_lift_family: null,
    is_competition_lift: false,
    muscle_groups: ['core'],
    equipment: ['bodyweight'],
    movement_pattern: ['other'],
    competition_stance: null,
    created_by_coach_id: null,
    created_at: '2026-01-01T00:00:00Z',
  }
}

describe('plan editor clipboard rows', () => {
  it('round-trips a single exercise row through the clipboard format', () => {
    const row: ExerciseRow = {
      id: 'row-1',
      serverRowId: null,
      serverSortOrder: null,
      hasLogs: false,
      conflictMessage: null,
      exerciseId: 'bench',
      name: '卧推',
      ku: true,
      custom: false,
      isMain: true,

      aux: false,
      reps: '5',
      mode: 'kg',
      boxes: [
        { val: '100', empty: false },
        { val: '102.5', empty: false },
      ],
      note: '暂停 2 秒',
    }

    const parsed = parseClipboardRows(serializeRowsForClipboard([row]), new ExerciseIndex([exercise('bench', '卧推')]))

    expect(parsed).toHaveLength(1)
    expect(parsed?.[0]).toMatchObject({
      exerciseId: 'bench',
      name: '卧推',
      ku: true,
      reps: '5',
      mode: 'kg',
      boxes: [
        { val: '100', empty: false },
        { val: '102.5', empty: false },
      ],
      note: '暂停 2 秒',
    })
  })

  it('round-trips a row-level range even when the optional weight and note cells are empty', () => {
    const source: ExerciseRow = {
      id: 'row-range', serverRowId: null, serverSortOrder: null, hasLogs: false, conflictMessage: null,
      exerciseId: 'bench', name: '卧推', ku: true, custom: false, isMain: true,
      aux: false, reps: '5', mode: 'kg',
      intensity: { mode: 'rpe_range', value: '7', high: '8.5' },
      weightMode: 'uniform',
      boxes: [{ val: '', empty: true }, { val: '', empty: true }],
      note: '',
    }

    const parsed = parseClipboardRows(serializeRowsForClipboard([source]), new ExerciseIndex([exercise('bench', '卧推')]))
    expect(parsed?.[0]).toMatchObject({
      mode: 'kg',
      intensity: { mode: 'rpe_range', value: '7', high: '8.5' },
      weightMode: 'uniform',
      boxes: [{ val: '', empty: true }, { val: '', empty: true }],
    })
  })

  it('round-trips a weight range through the weight columns, not intensity', () => {
    const source: ExerciseRow = {
      id: 'weight-range', serverRowId: null, serverSortOrder: null, hasLogs: false, conflictMessage: null,
      exerciseId: 'bench', name: '卧推', ku: true, custom: false, isMain: true,
      aux: false, reps: '5', mode: 'kg',
      intensity: { mode: 'weight_range', value: '165', high: '175' },
      weightMode: 'uniform',
      boxes: [{ val: '', empty: true }, { val: '', empty: true }],
      note: '',
    }

    const serialized = serializeRowsForClipboard([source])
    const parsed = parseClipboardRows(serialized, new ExerciseIndex([exercise('bench', '卧推')]))

    expect(serialized).toContain('\t无\t\t重量区间\t165-175\t')
    expect(parsed?.[0]).toMatchObject({
      intensity: null, weightRange: { value: '165', high: '175' },
      weightMode: 'uniform',
      boxes: [{ val: '', empty: true }, { val: '', empty: true }],
    })
  })

  it('round-trips legacy per-set RPE values without turning them into weights', () => {
    const source: ExerciseRow = {
      id: 'legacy-rpe', serverRowId: 'server-legacy', serverSortOrder: 0, hasLogs: false, conflictMessage: null,
      exerciseId: 'bench', name: '卧推', ku: true, custom: false, isMain: true,
      aux: false, reps: '5', mode: 'rpe',
      boxes: [{ val: '7.5', empty: false }, { val: '8', empty: false }],
      note: '',
    }

    const serialized = serializeRowsForClipboard([source])
    const parsed = parseClipboardRows(serialized, new ExerciseIndex([exercise('bench', '卧推')]))

    expect(serialized).toContain('rpe\t7.5/8')
    expect(serialized).not.toContain('旧逐组RPE')
    expect(parsed?.[0]).toMatchObject({
      mode: 'kg',
      intensity: { mode: 'rpe', value: '7.5', high: '' },
      intensityMode: 'per_set',
      intensityBoxes: [{ val: '7.5', empty: false }, { val: '8', empty: false }],
      boxes: [{ val: '', empty: true }, { val: '', empty: true }],
    })
    expect(parsed?.[0].weightMode).toBe('uniform')
  })

  it('round-trips sparse per-set single-value intensity without moving it into weight', () => {
    const source: ExerciseRow = {
      id: 'pct-sparse', serverRowId: null, serverSortOrder: null, hasLogs: false, conflictMessage: null,
      exerciseId: 'bench', name: '卧推', ku: true, custom: false, isMain: true,
      aux: false, reps: '5', mode: 'kg',
      intensity: { mode: 'pct', value: '70', high: '' },
      pctAnchor: 'top_set',
      intensityMode: 'per_set',
      intensityBoxes: [
        { val: '70', empty: false }, { val: '', empty: true },
        { val: '75', empty: false }, { val: '', empty: true },
      ],
      weightMode: 'uniform',
      boxes: Array.from({ length: 4 }, () => ({ val: '', empty: true })),
      note: '',
    }

    const parsed = parseClipboardRows(serializeRowsForClipboard([source]), new ExerciseIndex([exercise('bench', '卧推')]))
    expect(parsed?.[0]).toMatchObject({
      intensity: { mode: 'pct', value: '70', high: '' },
      pctAnchor: 'top_set',
      intensityMode: 'per_set',
      intensityBoxes: [
        { val: '70', empty: false }, { val: '', empty: true },
        { val: '75', empty: false }, { val: '', empty: true },
      ],
      boxes: Array.from({ length: 4 }, () => ({ val: '', empty: true })),
    })
    expect(serializeRowsForClipboard([source])).toContain('\t当日顶组')
  })

  it('parses the previous eight-column clipboard format with the default pct anchor', () => {
    const legacyText = [
      '动作\t组\t次\t强度类型\t强度值\t重量模式\t重量\t备注',
      '卧推\t2\t5\tpct\t72.5/75\t逐组标重\t100/102.5\t旧剪贴板',
    ].join('\n')

    const parsed = parseClipboardRows(legacyText, new ExerciseIndex([exercise('bench', '卧推')]))

    expect(parsed?.[0]).toMatchObject({
      intensity: { mode: 'pct', value: '72.5', high: '' },
      pctAnchor: 'one_rm',
      intensityMode: 'per_set',
      intensityBoxes: [{ val: '72.5', empty: false }, { val: '75', empty: false }],
      boxes: [{ val: '100', empty: false }, { val: '102.5', empty: false }],
      note: '旧剪贴板',
    })
  })

  it('ignores multi-day comments and every repeated header row', () => {
    const text = [
      '# W03 周一 8/3',
      '动作\t组\t次\t强度类型\t强度\t备注',
      '卧推\t2\t5\tKG\t100/102.5\t暂停',
      '# W03 周三 8/5',
      '动作\t组\t次\t强度类型\t强度\t备注',
      '深蹲\t1\t3\tRPE\t8\t',
    ].join('\r\n')

    const parsed = parseClipboardRows(text)

    expect(parsed?.map((row) => row.name)).toEqual(['卧推', '深蹲'])
  })

  it('reports an all-out-of-range translated paste as entirely skipped', () => {
    expect(formatTranslatedDaysPasteStatus(0, 2)).toBe('2 天全部超出计划范围已跳过')
  })
})

it('pastes Traditional protocol fields and binds names without changing notes or custom names', () => {
  const custom = { ...exercise('custom', '自訂卧推'), created_by_coach_id: 'coach' }
  const index = new ExerciseIndex([exercise('bench', '竞技卧推'), custom])
  const pasted = parseClipboardRows('動作\t組\t次\t強度類型\t強度值\t重量模式\t重量\t備註\t百分比錨點\n臥推\t3\t5\trpe\t8\t逐組標重\t100/102/104\t教练原文备注\t\n自訂卧推\t1\t5\trpe\t7\t固定重量\t20\t保留原文\t', index)
  expect(pasted).toHaveLength(2)
  expect(pasted?.[0]).toMatchObject({ name: '竞技卧推', exerciseId: 'bench', note: '教练原文备注', weightMode: 'per_set', boxes: [{ val: '100' }, { val: '102' }, { val: '104' }] })
  expect(pasted?.[1]).toMatchObject({ name: '自訂卧推', custom: true, note: '保留原文' })
})

it('recognizes reordered Taiwan reps and note columns in pasted Excel rows', () => {
  const rows = parseClipboardRows('動作\t下數\t組數\t教練指示\t反饋備註\n滑輪下拉\t6\t3\t合成指示：慢放\t合成反饋：稳住')
  expect(rows).toHaveLength(1)
  expect(rows?.[0]).toMatchObject({ name: '滑輪下拉', reps: '6', note: '合成指示：慢放 · 合成反饋：稳住' })
  expect(rows?.[0].boxes).toHaveLength(3)
  expect(rows?.[0].boxes.every(box => box.empty)).toBe(true)
})

it('pastes compact Taiwan reps without losing percentage guidance or size specifications', () => {
  const index = new ExerciseIndex([exercise('row', '高位下拉')])
  const rows = parseClipboardRows('動作\t組數\t下數\t教練指示\n滑輪下拉（2cm)\t3\t2下@8。80%\t合成备注：慢放', index)
  expect(rows?.[0]).toMatchObject({
    exerciseId: 'row', name: '高位下拉', reps: '2',
    intensity: { mode: 'rpe', value: '8', high: '' },
    note: '合成备注：慢放 · 80% · （2cm)',
  })
  expect(rows?.[0].intensityBoxes).toEqual(Array.from({ length: 3 }, () => ({ val: '8', empty: false })))
})

it('preserves custom dimensions for both exact and fallback paste bindings', () => {
  const custom = { ...exercise('custom', '合成自建練習'), created_by_coach_id: 'synthetic-coach' }
  const index = new ExerciseIndex([custom, { ...custom, id: 'exact', name: '合成自建練習（4cm)' }])
  const rows = parseClipboardRows('動作\t組數\t下數\t教練指示\n合成自建練習（2cm)\t3\t6\t原文\n合成自建練習（4cm)\t3\t6\t原文', index)
  expect(rows?.[0]).toMatchObject({ exerciseId: 'custom', name: '合成自建練習', note: '原文 · （2cm)' })
  expect(rows?.[1]).toMatchObject({ exerciseId: 'exact', name: '合成自建練習（4cm)', note: '原文' })
})

it('encodes partial and whole days with calendar gaps and omits logged rows only on cut', () => {
  const weeks = blockWeeks([[0, 2], [0]], 2)
  const logged = weeks[0].days[0].rows[1]
  logged.hasLogs = true
  const selection = [{ wnum: 2, dow: 0 }, { wnum: 1, dow: 0, rowIds: [logged.id, 'w1-0-0'] }]
  const copy = encodeGridClipboard(weeks, selection, false)!
  const cut = encodeGridClipboard(weeks, selection, true)!
  expect(copy.content.text).toContain(logged.name)
  expect(cut.content.text).not.toContain(logged.name)
  expect(cut.content.text).toContain('# W01 周一 10/19\n动作')
  expect(cut.content).toMatchObject({ kind: 'days', days: [
    { offset: 0, partial: true, rows: [{ name: 'w1-0-0', hasLogs: false }] },
    { offset: 7, rows: [{ name: 'w2-0-0' }, { name: 'w2-0-1' }] },
  ] })
  expect(cut.sources).toEqual([{ wnum: 1, dow: 0, rowIds: ['w1-0-0'] }, { wnum: 2, dow: 0 }])
  expect(encodeGridClipboard(weeks, [{ wnum: 1, dow: 0, rowIds: [logged.id] }], true)).toBeNull()
})

it('copies separate range pairs and formal bodyweight effort across the text clipboard', () => {
  const intensity = { mode: 'rpe_range' as const, value: '6.5', high: '7.5',
    perSet: [{ value: '6.5', high: '7.5' }, { value: '8', high: '9' }] }
  const weightRange = { value: '180', high: '185',
    perSet: [{ value: '180', high: '185' }, { value: '190', high: '195' }] }
  const boxes = [{ val: '', empty: true }, { val: '', empty: true }]
  const rows = [
    blockRow('sumo', { name: '相扑硬拉', intensity, weightRange, boxes }),
    blockRow('bw', { name: '引体向上', mode: 'bodyweight', bodyweightIntensity: true, intensity, boxes }),
  ]
  const parsed = parseClipboardRows(serializeRowsForClipboard(rows))
  expect(parsed?.[0]).toMatchObject({ intensity, weightRange })
  expect(parsed?.[1]).toMatchObject({ mode: 'bodyweight', bodyweightIntensity: true, intensity })
})

it('preserves a multiline coach note in a single clipboard row', () => {
  const note = ' 慢下放\n停顿 "1" 秒\t再起 '
  const parsed = parseClipboardRows(serializeRowsForClipboard([blockRow('pull', { name: '相扑硬拉', note })]))
  expect(parsed).toHaveLength(1)
  expect(parsed?.[0].note).toBe(note)
})

it('round-trips unlike effort types on an imported exercise through plain text', () => {
  const mixedEfforts = [
    { mode: 'rpe' as const, value: '8', high: '' },
    { mode: 'rir' as const, value: '2', high: '' },
    { mode: 'pct' as const, value: '65', high: '', pctAnchor: 'top_set' as const },
    { mode: 'rpe_range' as const, value: '7', high: '9' },
  ]
  const row = blockRow('sumo', { name: '相扑硬拉', intensity: null, mixedEfforts,
    boxes: mixedEfforts.map(() => ({ val: '', empty: true })), weightRange: { value: '190', high: '195' } })
  const parsed = parseClipboardRows(serializeRowsForClipboard([row]))
  expect(parsed?.[0]).toMatchObject({ mixedEfforts, weightRange: row.weightRange })
})

it('058 keeps distinct identical back-offs and per-set drops in grid and text copies', () => {
  const weeks = blockWeeks([[0]])
  const part = { mode: 'kg' as const, reps: '4', weightMode: 'per_set' as const, topSetDrop: true,
    boxes: ['5', '7.5', '10'].map(val => ({ val, empty: false })),
    intensity: { mode: 'rpe' as const, value: '7', high: '' } }
  const row = blockRow('sumo', { note: '慢下\n停顿', backoffs: [part, part] })
  weeks[0].days[0].rows = [row]
  const { content } = encodeGridClipboard(weeks, [{ wnum: 1, dow: 0 }], false)!
  const rows = parseClipboardRows(content.text)!
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ note: row.note, backoffs: [part, part] })
  if (content.kind !== 'day') throw new Error('expected day')
  content.rows[0].backoffs![0].boxes[0].val = '20'
  expect(part.boxes[0].val).toBe('5')
})

it('060 text clipboard relinks only included sets and preserves the chosen lift', () => {
  const pct = {intensity:{mode:'pct' as const,value:'75',high:''}, intensityBoxes:[{val:'75',empty:false}]}
  const a = blockRow('a',{...pct,rowKey:'first',pctLift:'bench'})
  const b = blockRow('b',{...pct,rowKey:'second',pctAnchor:'top_set',reference:{rowKey:'first',setNumber:1}})
  const [source,target] = parseClipboardRows(serializeRowsForClipboard([a,b]))!
  expect(source.pctLift).toBe('bench')
  expect(source.rowKey).toBeTruthy()
  expect(target.reference).toEqual({rowKey:source.rowKey,setNumber:1})
  expect(parseClipboardRows(serializeRowsForClipboard([b]))![0].reference).toBeNull()
})

it('138 text clipboard carries phases verbatim, invalid text and backoff references', () => {
  const tempo = [{seconds:3,phase:'觸胸"暫停"'},{seconds:0,phase:null}]
  const first = blockRow('a',{name:'节奏卧推',tempo,rowKey:'key'})
  const second = blockRow('b',{name:'暂停卧推',tempoRaw:'xxx',intensity:{mode:'pct',value:'90',high:''},reference:{rowKey:'key',setNumber:1},pctAnchor:'top_set'})
  const rows = parseClipboardRows(serializeRowsForClipboard([first,second]))!
  expect(rows[0].tempo).toEqual(tempo)
  expect(rows[1].tempoRaw).toBe('xxx')
  expect(rows[1].reference?.rowKey).toBe(rows[0].rowKey)
})

it('138 text clipboard preserves invalid numbers and pending phases together', () => {
  const fields = { tempoRaw: '3x0', tempoDraft: ['离地', null, '下降'] }
  const text = serializeRowsForClipboard([blockRow('a', { name: '节奏硬拉', ...fields })])
  expect(parseClipboardRows(text)![0]).toMatchObject(fields)
})

it('138 keeps malformed pending phases out of the wire format', () => {
  const row = blockRow('a',{name:'节奏卧推',tempoDraft:['x'.repeat(25)]})
  const [parsed] = parseClipboardRows(serializeRowsForClipboard([row]))!
  expect(parsed.tempoDraft).toBeUndefined()
  expect(parsed.tempoRaw).toContain('x'.repeat(25))
})

it('139 跨学员整天和多天剪贴保留独立调整，不复制定格，积木不覆盖整天', () => {
  const weeks = blockWeeks([[0,1]])
  const day = weeks[0].days[0]
  day.warmupOverrides = {added:['m'],removed:['s'],order:['m','g']}
  day.warmupFrozen = {names:['旧名'],done:true}
  const item = {wnum:1,dow:0}
  const single = encodeGridClipboard(weeks,[item],false)!.content
  const multi = encodeGridClipboard(weeks,[item,{wnum:1,dow:1}],false)!.content
  expect(single).toMatchObject({kind:'day',warmupOverrides:day.warmupOverrides})
  expect(single).not.toHaveProperty('warmupFrozen')
  expect(multi).toMatchObject({kind:'days',days:[{warmupOverrides:day.warmupOverrides},{}]})
  let data = ''
  const storage = () => ({getItem:()=>data,setItem:(_:string,s:string)=>{data=s}})
  createClipboardStore(storage).write(single)
  day.warmupOverrides.added.push('b')
  expect(createClipboardStore(storage).read()).toEqual(single)
  const partial = encodeGridClipboard(weeks,[{...item,rowIds:[day.rows[0].id]}],false)!.content
  expect(partial.kind === 'row' && partial.warmupOverrides === undefined).toBe(true)
  expect(removeCutRows({...day,warmupFrozen:undefined},item).warmupOverrides).toBeNull()
})
