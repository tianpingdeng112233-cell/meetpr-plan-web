import { expect, it } from 'vitest'
import { releases } from './releases'

it('ships only real screenshots in the release list', async () => {
  const placeholders = new Set<string>()
  for (const release of releases) for (const has of [true,false]) {
    const item = await release.load({hasTemplates:async () => has})
    for (const step of item.steps) for (const image of [step.image,step.result?.image]) {
      if (image?.includes('placeholder')) placeholders.add(image)
    }
  }
  expect([...placeholders]).toEqual([])
})

it('shows the skip request from the bell through the approval result', async () => {
  const release = releases.find(entry => entry.key === 'coach_web_day_skip')
  const item = await release?.load({hasTemplates:async () => false})
  expect(item?.steps.map(step => step.image.split('/').pop())).toEqual(['skip-bell.webp','skip-card.webp','skip-day.webp'])
  expect(item?.steps[2].result?.image).toContain('skip-done.webp')
})

it.each([true,false])('keeps each complete ring in the 630 × 520 view with templates=%s', async has => {
  for (const release of releases) {
    const {steps} = await release.load({hasTemplates:async () => has})
    if (release.key === 'coach_web_day_skip') {
      expect(steps[0].target).toEqual({x:1355,y:7,width:32,height:30})
    } else {
      expect([steps[0].target,steps[0].menu].some(box => box && box.x + box.width < 140)).toBe(true)
    }
    for (const {image,target,menu,camera} of steps) {
      // Include the outside half of the 14px highlight stroke.
      for (const box of menu ? [target,menu] : [target]) {
        const {x,y,scale} = camera
        expect(scale,image).toBeGreaterThan(0)
        expect((box.x - 7 - x)*scale,image).toBeGreaterThanOrEqual(0)
        expect((box.y - 7 - y)*scale,image).toBeGreaterThanOrEqual(0)
        expect((box.x + box.width + 7 - x)*scale,image).toBeLessThanOrEqual(630)
        expect((box.y + box.height + 7 - y)*scale,image).toBeLessThanOrEqual(520)
      }
    }
  }
})
