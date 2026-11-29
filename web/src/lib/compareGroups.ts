import { useLocalStorage } from '@mantine/hooks'
import { BLUE, ORANGE } from './theme'

// The two groups of games the Compare page puts side by side. A group is an Elo range
// ([first, last] 200-wide bracket start, inclusive) plus an ECO family, or 'all'. Kept in
// localStorage, so the page reopens on the last comparison.

export type Pair = [number, number]
export type CompareGroup = { elo: Pair; opening: string }
export type GroupKey = 'a' | 'b'

export const MIN = 600
export const MAX = 2800
export const ALL = 'all'
export const SIDES = [
  { key: 'a', name: 'Group A', color: ORANGE },
  { key: 'b', name: 'Group B', color: BLUE },
] as const

export function rangeLabel([lo, hi]: Pair) {
  if (hi >= MAX) return lo <= MIN ? 'any Elo' : `Elo ${lo}+`
  if (lo <= MIN) return `Elo under ${hi + 200}`
  return `Elo ${lo}–${hi + 199}`
}

/** "Sicilian Defense: Najdorf, ..." -> "Sicilian Defense" */
export const shortOpening = (name: string) => name.split(/[:(]/)[0].trim()

export const groupLabel = (g: CompareGroup) =>
  g.opening === ALL ? rangeLabel(g.elo) : `${rangeLabel(g.elo)}, ${shortOpening(g.opening)}`

/** Does a data row (Elo bracket, ECO family) belong to the group? */
export const inGroup = (g: CompareGroup, bracket: number, opening?: string) =>
  bracket >= g.elo[0] && bracket <= g.elo[1] && (g.opening === ALL || opening === g.opening)

const DEFAULT: Record<GroupKey, CompareGroup> = {
  a: { elo: [1400, 1400], opening: ALL },
  b: { elo: [1800, 2800], opening: ALL },
}

export function useCompareGroups() {
  const [groups, setGroups] = useLocalStorage<Record<GroupKey, CompareGroup>>({
    key: 'chessviz-compare-groups',
    defaultValue: DEFAULT,
  })
  return { groups, setGroups }
}
