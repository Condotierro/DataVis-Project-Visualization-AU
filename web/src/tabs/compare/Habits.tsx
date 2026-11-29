import { useMemo } from 'react'
import { SimpleGrid } from '@mantine/core'
import { VegaEmbed } from 'react-vega'
import type { VisualizationSpec } from 'vega-embed'
import { inGroup, SIDES, useCompareGroups } from '../../lib/compareGroups'
import { useData } from '../../lib/data'
import { BLUE, BOARD_DARK, BOARD_LIGHT, LIGHT_BLUE, MUTED, ORANGE, PANEL, VEGA_OPTIONS } from '../../lib/theme'

// Small habits read from the move lists (habits.json): each metric is a [numerator,
// denominator] pair per opening and Elo bracket, summed over the group before dividing.

type Pair = [number, number]
type Row = { opening_family: string; elo_bracket: number } & Record<string, Pair>

const HABITS = [
  { metric: 'never_castled', title: 'Never castle', unit: 'of players', pct: true },
  { metric: 'early_queen', title: 'Bring the queen out in the first 5 moves', unit: 'of players', pct: true },
  { metric: 'castle_move', title: 'Castle on move…', unit: 'on average, when they castle', pct: false },
  { metric: 'castled_long', title: 'Castle queenside', unit: 'of players', pct: true },
  { metric: 'checkmate', title: 'Game ends in checkmate', unit: 'of games', pct: true },
  { metric: 'scholars_mate', title: "Scholar's-mate-style finish", unit: 'queen mates on f7/f2 by move 8', pct: true },
  { metric: 'avg_moves', title: 'Game length', unit: 'moves on average', pct: false },
  { metric: 'underpromotion', title: 'Promote to something other than a queen', unit: 'of promotions', pct: true },
]
const PIECES = [
  { metric: 'mate_by_Q', name: 'Queen', color: BLUE },
  { metric: 'mate_by_R', name: 'Rook', color: LIGHT_BLUE },
  { metric: 'mate_by_B', name: 'Bishop', color: ORANGE },
  { metric: 'mate_by_N', name: 'Knight', color: BOARD_DARK },
  { metric: 'mate_by_P', name: 'Pawn', color: BOARD_LIGHT },
  { metric: 'mate_by_K', name: 'King', color: MUTED },
]

const fmt = (v: number, pct: boolean) =>
  pct ? `${(v * 100).toFixed(v < 0.01 ? 2 : v < 0.1 ? 1 : 0)}%` : v.toFixed(1)

// One small bar chart per habit, A above B. Each habit gets its own x scale (they mix shares
// and move counts), so bars compare within a habit, which is the comparison asked for.
const habitSpec: VisualizationSpec = {
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: { name: 'table' },
  facet: {
    field: 'title',
    type: 'nominal',
    title: null,
    sort: HABITS.map((h) => h.title),
    header: { labelFontSize: 13, labelFontWeight: 700, labelColor: '#2a2a31', labelAnchor: 'start', labelLimit: 330 },
  },
  columns: 2,
  spacing: { row: 14, column: 40 },
  resolve: { scale: { x: 'independent' } },
  spec: {
    width: 330,
    height: 44,
    encoding: {
      y: { field: 'group', type: 'nominal', title: null, axis: { labelFontWeight: 700, ticks: false, domain: false } },
      x: { field: 'value', type: 'quantitative', axis: null, scale: { zero: true } },
      color: { field: 'group', type: 'nominal', scale: { domain: ['A', 'B'], range: [ORANGE, BLUE] }, legend: null },
      tooltip: [
        { field: 'title', title: 'Habit' },
        { field: 'group', title: 'Group' },
        { field: 'label', title: 'Value' },
        { field: 'unit', title: '' },
        { field: 'den', title: 'Out of', format: ',' },
      ],
    },
    layer: [
      { mark: { type: 'bar', cornerRadiusEnd: 3, height: 16 } },
      { mark: { type: 'text', align: 'left', dx: 5, fontWeight: 700, fontSize: 12 }, encoding: { text: { field: 'label' } } },
    ],
  },
}

const mateSpec: VisualizationSpec = {
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: { name: 'table' },
  title: { text: 'Which piece delivers checkmate?', subtitle: 'share of the group’s checkmates', subtitleColor: MUTED },
  width: 'container',
  height: 80,
  mark: { type: 'bar', stroke: PANEL, strokeWidth: 1, height: 22 },
  encoding: {
    y: { field: 'group', type: 'nominal', title: null, axis: { labelFontWeight: 700, ticks: false, domain: false } },
    x: { field: 'value', type: 'quantitative', stack: 'normalize', title: null, axis: { format: '%' } },
    color: {
      field: 'piece',
      type: 'nominal',
      title: null,
      sort: PIECES.map((p) => p.name),
      scale: { domain: PIECES.map((p) => p.name), range: PIECES.map((p) => p.color) },
      legend: { orient: 'bottom', direction: 'horizontal' },
    },
    order: { field: 'order' },
    tooltip: [
      { field: 'group', title: 'Group' },
      { field: 'piece', title: 'Piece' },
      { field: 'share', title: 'Share of mates', format: '.1%' },
      { field: 'value', title: 'Checkmates', format: ',' },
    ],
  },
}

export default function Habits() {
  const rows = useData<Row[]>('habits.json')
  const { groups } = useCompareGroups()

  const totals = useMemo(
    () =>
      SIDES.map((s) => {
        const sum = new Map<string, Pair>()
        for (const r of rows ?? []) {
          if (!inGroup(groups[s.key], r.elo_bracket, r.opening_family)) continue
          for (const m of [...HABITS, ...PIECES].map((h) => h.metric)) {
            const [n, d] = sum.get(m) ?? [0, 0]
            sum.set(m, [n + r[m][0], d + r[m][1]])
          }
        }
        return { group: s.key.toUpperCase(), sum }
      }),
    [rows, groups],
  )

  const habits = useMemo(() => {
    const values = totals.flatMap(({ group, sum }) =>
      HABITS.map((h) => {
        const [n, d] = sum.get(h.metric) ?? [0, 0]
        const value = d ? n / d : 0
        return { title: h.title, unit: h.unit, group, value, den: d, label: d ? fmt(value, h.pct) : '–' }
      }),
    )
    return { ...habitSpec, data: { values } } as VisualizationSpec
  }, [totals])

  const mates = useMemo(() => {
    const values = totals.flatMap(({ group, sum }) => {
      const all = PIECES.reduce((a, p) => a + (sum.get(p.metric)?.[0] ?? 0), 0)
      return PIECES.map((p, order) => {
        const n = sum.get(p.metric)?.[0] ?? 0
        return { group, piece: p.name, value: n, share: all ? n / all : 0, order }
      })
    })
    return { ...mateSpec, data: { values } } as VisualizationSpec
  }, [totals])

  return (
    <SimpleGrid cols={1} spacing="xl">
      <VegaEmbed spec={habits} options={VEGA_OPTIONS} />
      <VegaEmbed spec={mates} options={VEGA_OPTIONS} style={{ width: '100%', maxWidth: 760 }} />
    </SimpleGrid>
  )
}
