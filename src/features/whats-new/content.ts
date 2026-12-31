import { S } from '../../i18n/strings'
import type { Step } from './WhatsNew'
import workspace from './shots/workspace.webp'
import menu from './shots/menu.webp'
import picker from './shots/picker.webp'
import selected from './shots/selected.webp'
import created from './shots/created.webp'
import save from './shots/save.webp'
import oneRmWorkspace from './shots/onerm-workspace.webp'
import oneRmCard from './shots/onerm-card.webp'
import oneRmEdit from './shots/onerm-edit.webp'
import oneRmAdopt from './shots/onerm-adopt.webp'
import importOverview from './shots/import-overview.webp'
import importFiles from './shots/import-files.webp'
import importDone from './shots/import-done.webp'
import skipBell from './shots/skip-bell.webp'
import skipCard from './shots/skip-card.webp'
import skipDay from './shots/skip-day.webp'
import skipDone from './shots/skip-done.webp'

// 1440 × 900 logical pixels. Camera x/y locate the top-left of the
// 630 × 520 viewport before zoom. Leave room around the left menu ring.
const nav = {x:6,y:110,width:127,height:30}
const newBlock = {
  image:menu, target:{x:386,y:184,width:286,height:36}, camera:{x:332,y:40,scale:1.6},
}
const pick = {
  image:picker, target:{x:423,y:157,width:168,height:124}, camera:{x:290,y:40,scale:1.45},
}
const use = [
  {image:workspace, target:{x:379,y:52,width:130,height:36}, menu:nav, camera:{x:-6,y:0,scale:1.17}},
  newBlock, pick,
  {image:selected, target:{x:935,y:722,width:82,height:36}, camera:{x:330,y:138,scale:0.8},
    result:{image:created,camera:{x:154,y:30,scale:0.79}}},
]
const create = [
  {image:workspace, target:nav, camera:{x:-6,y:0,scale:1.17}},
  {image:save, target:{x:1268,y:267,width:147,height:34}, menu:{x:1179,y:98,width:36,height:43},
    camera:{x:1108,y:72,scale:1.88}},
  newBlock, pick,
]

const imports = [
  {image:importOverview, target:{x:6,y:79,width:127,height:30}, camera:{x:-6,y:0,scale:1.17}},
  {image:importOverview, target:{x:1315,y:392,width:88,height:30}, camera:{x:1046,y:240,scale:1.6}},
  {image:importFiles, target:{x:725,y:266,width:280,height:72}, menu:{x:758,y:424,width:208,height:192},
    camera:{x:396,y:183,scale:0.97}},
  {image:importFiles, target:{x:886,y:643,width:119,height:40}, camera:{x:396,y:183,scale:0.97},
    result:{image:importDone,camera:{x:326,y:50,scale:0.68}}},
]

export function batchImport() {
  const copy = S.workspace.whatsNew
  return {title:copy.importTitle,steps:imports.map((frame,i):Step => ({...frame,text:copy.importSteps[i]}))}
}

export function blockTemplate(hasTemplates:boolean) {
  const copy = S.workspace.whatsNew
  const labels = hasTemplates ? copy.use : copy.save
  const steps:Step[] = (hasTemplates ? use : create).map((frame,i) => ({...frame,text:labels[i]}))
  return {title:copy.blockTitle,steps}
}

// Demo athlete 林可. The card and its 训练 1RM row share one camera so the
// frame holds still between "click the number" and "click 保存".
const profileCard = {x:250,y:60,scale:1.3}
const oneRm = [
  {image:oneRmWorkspace, target:{x:284,y:52,width:87,height:36}, menu:nav, camera:{x:-6,y:0,scale:1.17}},
  {image:oneRmCard, target:{x:366,y:233,width:76,height:44}, camera:profileCard},
  {image:oneRmEdit, target:{x:553,y:284,width:54,height:28}, camera:profileCard},
  {image:oneRmAdopt, target:{x:1338,y:116,width:75,height:28}, camera:{x:1020,y:0,scale:1.5}},
]

export function trainingOneRm() {
  const copy = S.workspace.whatsNew
  const steps:Step[] = oneRm.map((frame,i) => ({...frame,text:copy.oneRm[i]}))
  return {title:copy.oneRmTitle,steps}
}

const alerts = {x:890,y:-3,scale:1.15}
const skip = [
  {image:skipBell, target:{x:1355,y:7,width:32,height:30}, camera:alerts},
  {image:skipCard, target:{x:1336,y:152,width:82,height:38}, camera:alerts},
  {image:skipDay, target:{x:730,y:565,width:156,height:38}, camera:{x:612,y:346,scale:1.75},
    result:{image:skipDone,camera:{x:440,y:358,scale:1}}},
]

export function daySkip() {
  const copy = S.workspace.whatsNew
  const steps:Step[] = skip.map((frame,i) => ({...frame,text:copy.skipSteps[i]}))
  return {title:copy.skipTitle,steps}
}
