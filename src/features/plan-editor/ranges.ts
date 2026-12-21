import type { Bounds, TargetRange } from './types'

// JSONB can reorder keys. Draft hashes must use a stable field order.
export function canonicalRange(range: TargetRange): TargetRange {
  return { value: range.value, high: range.high,
    perSet: range.perSet?.map(({ value, high }) => ({ value, high })) }
}

export function rangeAt(range: TargetRange, index: number): Bounds {
  return range.perSet?.[index] ?? range
}

export function rangeFromSets(pairs: Bounds[]): TargetRange {
  const first = pairs[0]
  return pairs.every(p => p.value === first.value && p.high === first.high)
    ? first : { ...first, perSet: pairs }
}

export function formatRange(range: TargetRange, separator = '–') {
  return (range.perSet ?? [range]).map(pair => pair.value + separator + pair.high).join('/')
}

export function resizeRange<T extends TargetRange>(range: T, count: number): T {
  const pairs = range.perSet
  if (!pairs) return range
  const last = pairs.at(-1) ?? { value: range.value, high: range.high }
  return { ...range, perSet: Array.from({ length: count }, (_, i) => pairs[i] ?? { ...last }) }
}

export function toggleRange<T extends TargetRange>(
  range: T, count: number, valid: (bounds: Bounds) => boolean,
): T {
  if (!range.perSet) return resizeRange({ ...range, perSet: [] }, count)
  const first = range.perSet.find(valid) ?? range.perSet[0]
  return { ...range, ...first, perSet: undefined }
}

export function editRange<T extends TargetRange>(range: T, index: number, pair: Bounds): T {
  if (!range.perSet) return { ...range, ...pair }
  const perSet = range.perSet.map((old, i) => i === index ? pair : old)
  return { ...range, ...perSet[0], perSet }
}

export function isTargetRange(value: unknown): value is TargetRange {
  const bounds = (pair: unknown): pair is Bounds => !!pair && typeof pair === 'object'
    && 'value' in pair && typeof pair.value === 'string' && 'high' in pair && typeof pair.high === 'string'
  return bounds(value) && (!('perSet' in value) || value.perSet === undefined
    || (Array.isArray(value.perSet) && value.perSet.every(bounds)))
}

export function parseRange(text: string, count: number): TargetRange {
  const pairs = text.split('/').map(part => {
    const [value = '', high = ''] = part.split(/[-–—~]/).map(s => s.trim())
    return { value, high }
  })
  if (pairs.length === 1) return pairs[0]
  return { ...pairs[0], perSet: Array.from({ length: count }, (_, i) => pairs[i] ?? { value: '', high: '' }) }
}
