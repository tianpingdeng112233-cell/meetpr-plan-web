import { expect, it } from 'vitest'
import samples from '../../../specs/138-tempo-field/contract-samples.json'
import catalog from '../../data/exercise-system-names.json'
import { setLocale } from '../../i18n/locale'
import { parseTempo, phasesFor, presetPhases, tempoKind, tempoText, tempoLabel } from './tempo'

it.each(samples)('097 学员整句 $tempo_text 和数字 $tempo_label', sample => {
  expect(tempoText(sample.tempo)).toBe(sample.tempo_text)
  expect(tempoLabel(sample.tempo)).toBe(sample.tempo_label)
})

const squat = ['控制下降','底部暂停','站起']
const bench = ['控制下降','触胸暂停','推起']
const groups: [string, string[]][] = [
  ['低杠位节奏深蹲 安全杠节奏深蹲 水牛杆节奏深蹲 节奏插销深蹲（架上） 节奏深蹲 节奏高脚杯深蹲 高杠位节奏深蹲', squat],
  ['低杠位暂停深蹲 安全杆暂停深蹲 扶手安全杆暂停深蹲 暂停前蹲 暂停深蹲 高杠位暂停深蹲 高脚杯暂停深蹲', ['底部暂停']],
  ['上升暂停深蹲',['站起途中暂停']], ['暂停深蹲(半程下)',['下降到一半暂停']], ['暂停深蹲(半程上)',['站到一半暂停']],
  ['节奏卧推 节奏宽握卧推 节奏窄握卧推', bench], ['暂停卧推 暂停宽握卧推',['触胸暂停']],
  ['spoto_暂停卧推',['不碰胸暂停']], ['离心卧推',['控制下降']],
  ['传统暂停硬拉 传统节奏硬拉 抓举握距节奏硬拉 相扑暂停硬拉 相扑节奏硬拉 离地暂停硬拉 膝上暂停传统硬拉 膝上暂停相扑硬拉 膝下暂停传统硬拉 膝下暂停相扑硬拉 膝部暂停相扑硬拉 膝部暂停硬拉 节奏直腿硬拉 节奏罗马尼亚硬拉', []],
  ['节奏划船', []],
]
const cases = groups.flatMap(([names, expected]) => names.split(' ').map(name => ({ name: name.replace('_',' '), expected })))
it('covers current catalog excluding pre-rename names', () => {
  const eligible = catalog.names.filter(name => !['节奏RDL','节奏硬拉'].includes(name) && tempoKind({ name }))
  expect(eligible.sort()).toEqual(cases.map(c => c.name).sort())
  expect(eligible).toHaveLength(39)
})
it.each(cases)('预填 $name', ({name,expected}) => {
  expect(presetPhases({ name }, 1)).toEqual(expected)
})
it('uses both names, family, position and count, and localizes only new presets', () => {
  expect(tempoKind({ name:'死点卧推（无离心架上）' })).toBeNull()
  expect(tempoKind({ name:'死点卧推（无离心架上）',name_en:'Dead Bench (No Eccentric)' })).toBeNull()
  expect(tempoKind({ name:'离心节奏', name_en:'Paused bench' })).toBe('pause')
  expect(presetPhases({ name:'Pause Squat' },3)).toEqual(squat)
  expect(presetPhases({ name:'Eccentric',main_lift_family:'bench' },3)).toEqual(bench)
  expect(presetPhases({ name:'上升暂停深蹲' },3)).toEqual(['站起途中暂停'])
  expect(presetPhases({ name:'节奏肩推' },3)).toEqual([])
  try {
    setLocale('zh-Hant')
    expect(presetPhases({ name:'節奏臥推' },3)).toEqual(['控制下降','觸胸暫停','推起'])
    setLocale('en')
    expect(presetPhases({ name:'Tempo Bench' },3)).toEqual(['Controlled descent','Pause on the chest','Press up'])
  } finally { setLocale('zh') }
})

it('accepts compact, separated and seconds formats without guessing invalid input', () => {
  for (const input of ['310','3-1-0','3.1.0','3－1－0','３—１—０']) expect(parseTempo(input,3)).toEqual([3,1,0])
  expect(parseTempo('2秒',1)).toEqual([2])
  expect(parseTempo('10',1)).toEqual([10])
  expect(parseTempo('10',3)).toEqual([1,0])
  expect(parseTempo('60-0-11',3)).toEqual([60,0,11])
  expect(parseTempo(' ',1)).toEqual([])
  for (const input of ['1a','123456','61-0','-3','3--1','3-1-0-0-0-0']) expect(parseTempo(input,3)).toBeNull()
})
it('prefers exact count then longer tempo history, with pause presets before other counts', () => {
  const ex = { id:'e',name:'节奏卧推' }
  const history = [{ exercise_id:'e',count:4,phases:['a',null,'c','d'] },{ exercise_id:'e',count:1,phases:['b'] }]
  expect(phasesFor(ex,1,history)).toEqual(['b'])
  expect(phasesFor(ex,3,history)).toEqual(['a',null,'c'])
  expect(phasesFor({...ex,name:'暂停卧推'},3,history)).toEqual(bench)
  expect(phasesFor({...ex,name:'暂停硬拉'},2,history)).toEqual(['a',null])
})
