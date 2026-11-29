import { useMemo, useState } from 'react'
import { SegmentedControl, Stack, Text } from '@mantine/core'
import { VegaEmbed } from 'react-vega'
import type { VisualizationSpec } from 'vega-embed'
import { MIN_GAMES, scoreWithCI } from '../../lib/chess'
import { ALL, inGroup, rangeLabel, shortOpening as short, useCompareGroups, type CompareGroup } from '../../lib/compareGroups'
import { useData } from '../../lib/data'
import { BLUE, ORANGE, VEGA_OPTIONS } from '../../lib/theme'

// Opening choice: a dumbbell chart with one row per ECO family, group A's dot against group B's.
// Only the groups' Elo ranges count here: with an opening picked, "which opening" has one answer.

type Row = {
  group: string
  opening_family: string
  elo_bracket: number
  games: number
  white: number
  draw: number
  black: number
}


const METRIC = {
  share: { label: 'How often it is played', title: 'Share of the group’s games', format: '.0%' },
  score: { label: 'How well white scores', title: 'White’s score (win 1, draw ½)', format: '.0%' },
} as const
type Metric = keyof typeof METRIC

const dumbbellSpec = (metric: Metric, order: string[], aLabel: string, bLabel: string): VisualizationSpec => ({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: { name: 'table' },
  width: 'container',
  height: order.length * 24,
  encoding: {
    y: { field: 'opening', type: 'nominal', sort: order, title: null, axis: { labelLimit: 260, grid: true } },
  },
  layer: [
    ...(metric === 'score'
      ? [{ mark: { type: 'rule' as const, color: '#b9b8b5', strokeDash: [4, 3] }, encoding: { x: { datum: 0.5 } }, data: { values: [{}] } }]
      : []),
    {
      mark: { type: 'rule' as const, color: '#b9b8b5', strokeWidth: 3 },
      encoding: {
        x: { field: 'a', type: 'quantitative', title: METRIC[metric].title, axis: { format: METRIC[metric].format }, scale: { zero: metric === 'share' } },
        x2: { field: 'b' },
      },
    },
    {
      transform: [{ fold: ['a', 'b'], as: ['group', 'value'] }],
      mark: { type: 'circle' as const, size: 140, opacity: 1 },
      encoding: {
        x: { field: 'value', type: 'quantitative' },
        color: {
          field: 'group',
          type: 'nominal',
          scale: { domain: ['a', 'b'], range: [ORANGE, BLUE] },
          legend: { orient: 'top', title: null, labelExpr: `datum.value === 'a' ? 'A: ${aLabel}' : 'B: ${bLabel}'` },
        },
        tooltip: [
          { field: 'opening', title: 'Opening' },
          { field: 'a', title: `A: ${aLabel}`, format: '.1%' },
          { field: 'b', title: `B: ${bLabel}`, format: '.1%' },
          { field: 'aGames', title: 'Games in A', format: ',' },
          { field: 'bGames', title: 'Games in B', format: ',' },
        ],
      },
    },
  ],
})

export default function Openings() {
  const rows = useData<Row[]>('openings_by_eco.json')
  const { groups } = useCompareGroups()
  // The groups' Elo ranges, with any opening dropped.
  const eloOnly = (g: CompareGroup): CompareGroup => ({ ...g, opening: ALL })
  const [metric, setMetric] = useState<Metric>('share')

  // Families in the ECO grouping's order (rows arrive sorted by it).
  const families = useMemo(() => [...new Set((rows ?? []).map((r) => short(r.opening_family)))], [rows])

  const dumbbell = useMemo(() => {
    const sum = (g: CompareGroup) => {
      const m = new Map<string, { games: number; white: number; draw: number; black: number }>()
      let total = 0
      for (const r of rows ?? []) {
        if (!inGroup(g, r.elo_bracket)) continue
        const k = short(r.opening_family)
        const acc = m.get(k) ?? { games: 0, white: 0, draw: 0, black: 0 }
        acc.games += r.games
        acc.white += r.white
        acc.draw += r.draw
        acc.black += r.black
        m.set(k, acc)
        total += r.games
      }
      return { m, total }
    }
    const [A, B] = [sum(eloOnly(groups.a)), sum(eloOnly(groups.b))]
    const value = (s: typeof A, k: string) => {
      const c = s.m.get(k)
      if (!c || c.games < MIN_GAMES) return null
      return metric === 'share' ? c.games / s.total : scoreWithCI(c).score
    }
    const values = families
      .map((opening) => ({
        opening,
        a: value(A, opening),
        b: value(B, opening),
        aGames: A.m.get(opening)?.games ?? 0,
        bGames: B.m.get(opening)?.games ?? 0,
      }))
      .filter((v) => v.a !== null && v.b !== null)
    // Sorted by the gap, so the openings that separate the two groups most sit on top.
    const order = [...values].sort((x, y) => y.b! - y.a! - (x.b! - x.a!)).map((v) => v.opening)
    return {
      ...dumbbellSpec(metric, order, rangeLabel(groups.a.elo), rangeLabel(groups.b.elo)),
      data: { values },
    } as VisualizationSpec
  }, [rows, groups, metric, families])

  const anyOpening = groups.a.opening !== ALL || groups.b.opening !== ALL
  return (
    <Stack gap="md">
      <SegmentedControl
        w="fit-content"
        data={Object.entries(METRIC).map(([value, m]) => ({ value, label: m.label }))}
        value={metric}
        onChange={(v) => setMetric(v as Metric)}
      />
      {anyOpening && (
        <Text size="sm" c="dimmed">
          This chart compares all openings, so it uses only the groups’ Elo ranges and ignores the opening you picked.
        </Text>
      )}
      <VegaEmbed spec={dumbbell} options={VEGA_OPTIONS} style={{ width: '100%' }} />
    </Stack>
  )
}
