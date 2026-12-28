import { S } from '../../i18n/strings'
import type { Step } from './WhatsNew'
import workspace from './shots/workspace.webp'
import menu from './shots/menu.webp'
import picker from './shots/picker.webp'
import selected from './shots/selected.webp'
import created from './shots/created.webp'
import save from './shots/save.webp'
import meetCard from './shots/meet-card.webp'
import meetAdopted from './shots/meet-adopted.webp'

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

const singleLiftFrames = [
  {image:workspace, target:{x:284,y:52,width:87,height:36}, menu:nav, camera:{x:-6,y:0,scale:1.17}},
  {image:meetCard, target:{x:294,y:440,width:320,height:118}, camera:{x:240,y:310,scale:1.45}},
  {image:meetCard, target:{x:542,y:335,width:52,height:30}, camera:{x:240,y:90,scale:1.45},
    result:{image:meetAdopted,camera:{x:240,y:90,scale:1.45}}},
]

export function singleLift() {
  const copy = S.workspace.whatsNew
  return {title:copy.singleLiftTitle,steps:singleLiftFrames.map((frame,i):Step => ({...frame,text:copy.singleLift[i]}))}
}

export function blockTemplate(hasTemplates:boolean) {
  const copy = S.workspace.whatsNew
  const labels = hasTemplates ? copy.use : copy.save
  const steps:Step[] = (hasTemplates ? use : create).map((frame,i) => ({...frame,text:labels[i]}))
  return {title:copy.blockTitle,steps}
}
