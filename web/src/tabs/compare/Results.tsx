import { useMemo } from 'react'
import { VegaEmbed } from 'react-vega'
import type { VisualizationSpec } from 'vega-embed'
import { RESULT_MARK, resultColor, toResultRows } from '../../lib/chess'
import { groupLabel, inGroup, SIDES, useCompareGroups } from '../../lib/compareGroups'
import { useData } from '../../lib/data'
import { VEGA_OPTIONS } from '../../lib/theme'

// Who wins in each group: one 100% stacked bar per group, white wins / draws / black wins.

type Row = { opening_family: string; elo_bracket: number; games: number; white: number; draw: number; black: number }

const spec: VisualizationSpec = {
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: { name: 'table' },
  width: 'container',
  height: 110,
  layer: [
    {
      mark: RESULT_MARK,
      encoding: {
        y: { field: 'group', type: 'nominal', title: null, sort: null, axis: { labelFontWeight: 700, labelLimit: 280 } },
        x: { field: 'count', type: 'quantitative', stack: 'normalize', title: 'Share of games', axis: { format: '%', values: [0, 0.25, 0.5, 0.75, 1] } },
        color: resultColor,
        order: { field: 'order' },
        tooltip: [
          { field: 'group', title: 'Group' },
          { field: 'result', title: 'Result' },
          { field: 'share', title: 'Share', format: '.1%' },
          { field: 'count', title: 'Games', format: ',' },
          { field: 'games', title: 'Games in group', format: ',' },
        ],
      },
    },
    {
      // Each segment's share written inside it, where it fits.
      transform: [{ filter: 'datum.share > 0.06' }],
      mark: { type: 'text', fontWeight: 700, fontSize: 12 },
      encoding: {
        y: { field: 'group', type: 'nominal', sort: null },
        x: { field: 'mid', type: 'quantitative' },
        text: { field: 'share', format: '.0%' },
        color: { condition: { test: "datum.result === 'Black wins'", value: '#fefefe' }, value: '#2a2a31' },
      },
    },
  ],
}

export default function Results() {
  const rows = useData<Row[]>('openings_by_eco.json')
  const { groups } = useCompareGroups()

  const fullSpec = useMemo(() => {
    const sums = SIDES.map((s) => {
      const g = groups[s.key]
      const acc = { group: `${s.name}: ${groupLabel(g)}`, games: 0, white: 0, draw: 0, black: 0 }
      for (const r of rows ?? []) {
        if (!inGroup(g, r.elo_bracket, r.opening_family)) continue
        acc.games += r.games
        acc.white += r.white
        acc.draw += r.draw
        acc.black += r.black
      }
      return acc
    })
    // Midpoint of each stacked segment, for the labels.
    const values = toResultRows(sums.filter((s) => s.games > 0)).map((r, _, all) => {
      const before = all.filter((o) => o.group === r.group && o.order < r.order).reduce((a, o) => a + o.share, 0)
      return { ...r, mid: before + r.share / 2 }
    })
    return { ...spec, data: { values } } as VisualizationSpec
  }, [rows, groups])

  return <VegaEmbed spec={fullSpec} options={VEGA_OPTIONS} style={{ width: '100%' }} />
}
