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

it.each([true,false])('keeps each complete ring in the 630 × 520 view with templates=%s', async has => {
  for (const release of releases) {
    const {steps} = await release.load({hasTemplates:async () => has})
    // Step one always points at the left navigation.
    expect([steps[0].target,steps[0].menu].some(box => box && box.x + box.width < 140)).toBe(true)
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
