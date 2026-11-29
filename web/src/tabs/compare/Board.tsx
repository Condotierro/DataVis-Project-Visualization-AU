import { useMemo, useState } from 'react'
import { Group, SegmentedControl, Select, SimpleGrid, Stack, Text } from '@mantine/core'
import { Chessboard } from 'react-chessboard'
import { scaleDivergingSqrt, scaleSequentialSqrt } from 'd3-scale'
import { interpolateBlues } from 'd3-scale-chromatic'
import { interpolateRgbBasis } from 'd3-interpolate'
import { useData } from '../../lib/data'
import { ALL, groupLabel, inGroup, useCompareGroups } from '../../lib/compareGroups'
import { BLUE, ORANGE } from '../../lib/theme'

// The two groups on two boards, plus a third board with the difference. Each board shows a
// square's SHARE of the group's events, so groups with very different game counts compare.
// Per-opening data only exists for plain moves (square_heatmap_openings.json), so a group with
// an opening limits the metric to moves.

type Row = { side: string; piece: string; elo_bracket: number; counts: number[]; metric?: string; opening_family?: string }

const SQUARES = [...'12345678'].flatMap((rank) => [...'abcdefgh'].map((file) => file + rank))
const EMPTY_BOARD = '8/8/8/8/8/8/8/8 w - - 0 1'
const NOTATION_STYLE = { color: '#fff', textShadow: '0 0 2px #000', fontWeight: 600 }

const METRICS = [
  { value: 'moves', label: 'Moves' },
  { value: 'captures', label: 'Captures' },
  { value: 'checks', label: 'Checks' },
  { value: 'mates', label: 'Checkmates' },
]
const PIECES = [
  { value: 'all', label: 'All pieces' },
  { value: 'P', label: 'Pawn' },
  { value: 'N', label: 'Knight' },
  { value: 'B', label: 'Bishop' },
  { value: 'R', label: 'Rook' },
  { value: 'Q', label: 'Queen' },
  { value: 'K', label: 'King' },
]

function shares(rows: Row[] | undefined, f: (r: Row) => boolean) {
  const sum = new Array(64).fill(0)
  for (const r of rows ?? []) if (f(r)) r.counts.forEach((n, i) => (sum[i] += n))
  const total = sum.reduce((a, b) => a + b, 0)
  return { share: sum.map((n) => n / Math.max(total, 1)), total }
}

const pct = (x: number) => `${(x * 100).toFixed(2)}%`

export default function Board() {
  const [pickedMetric, setMetric] = useState('moves')
  const [side, setSide] = useState('both')
  const [piece, setPiece] = useState('all')
  const { groups } = useCompareGroups()
  const anyOpening = groups.a.opening !== ALL || groups.b.opening !== ALL
  const metric = anyOpening ? 'moves' : pickedMetric
  const [hovered, setHovered] = useState<number | null>(null)
  const moveRows = useData<Row[]>('square_heatmap.json')
  const eventRows = useData<Row[]>(metric === 'moves' ? null : 'square_events.json')
  const openingRows = useData<Row[]>(anyOpening ? 'square_heatmap_openings.json' : null)

  const [low, high] = useMemo(
    () =>
      [groups.a, groups.b].map((g) =>
        shares(
          g.opening !== ALL ? openingRows : metric === 'moves' ? moveRows : eventRows,
          (r) =>
            (metric === 'moves' || r.metric === metric) &&
            (side === 'both' || r.side === side) &&
            (piece === 'all' || r.piece === piece) &&
            inGroup(g, r.elo_bracket, r.opening_family),
        ),
      ),
    [moveRows, eventRows, openingRows, metric, side, piece, groups],
  )
  const diff = low.share.map((s, i) => high.share[i] - s)

  // Both boards share one scale, so the same color means the same share on either.
  const seq = scaleSequentialSqrt([0, Math.max(1e-9, ...low.share, ...high.share)], (t) =>
    interpolateBlues(0.05 + 0.9 * t),
  )
  const maxDiff = Math.max(1e-9, ...diff.map(Math.abs))
  const div = scaleDivergingSqrt([-maxDiff, 0, maxDiff], interpolateRgbBasis([ORANGE, '#fefefe', BLUE]))

  const lowLabel = `A: ${groupLabel(groups.a)}`
  const highLabel = `B: ${groupLabel(groups.b)}`
  const boards = [
    { title: lowLabel, sub: `${low.total.toLocaleString()} ${metric}`, color: (i: number) => seq(low.share[i]) },
    { title: highLabel, sub: `${high.total.toLocaleString()} ${metric}`, color: (i: number) => seq(high.share[i]) },
    {
      title: 'Difference',
      sub: 'orange: more in group A · blue: more in group B',
      color: (i: number) => div(diff[i]),
    },
  ]

  return (
    <Stack gap="md">
      <Group gap="md">
        <SegmentedControl
          data={METRICS.map((m) => ({ ...m, disabled: anyOpening && m.value !== 'moves' }))}
          value={metric}
          onChange={setMetric}
        />
        <SegmentedControl data={['both', 'white', 'black']} value={side} onChange={setSide} />
        <Select data={PIECES} value={piece} onChange={(v) => setPiece(v ?? 'all')} allowDeselect={false} w={140} />
        {anyOpening && (
          <Text size="sm" c="dimmed">
            Captures, checks and checkmates need both groups on “All openings”.
          </Text>
        )}
      </Group>
      <SimpleGrid cols={3} spacing="lg">
        {boards.map((b) => (
          <Stack key={b.title} gap={6}>
            <Text fw={700}>{b.title}</Text>
            <Chessboard
              options={{
                id: b.title,
                position: EMPTY_BOARD,
                allowDragging: false,
                squareStyles: Object.fromEntries(SQUARES.map((sq, i) => [sq, { background: b.color(i) }])),
                darkSquareNotationStyle: NOTATION_STYLE,
                lightSquareNotationStyle: NOTATION_STYLE,
                onMouseOverSquare: ({ square }) => setHovered(SQUARES.indexOf(square)),
                onMouseOutSquare: () => setHovered(null),
              }}
            />
            <Text size="sm" c="dimmed">
              {b.sub}
            </Text>
          </Stack>
        ))}
      </SimpleGrid>
      <Group gap="xl" mih={24}>
        {hovered !== null ? (
          <>
            <Text fw={700}>{SQUARES[hovered]}</Text>
            <Text>
              {lowLabel}: {pct(low.share[hovered])}
            </Text>
            <Text>
              {highLabel}: {pct(high.share[hovered])}
            </Text>
            <Text c={diff[hovered] > 0 ? BLUE : ORANGE} fw={600}>
              {diff[hovered] > 0 ? '+' : ''}
              {(diff[hovered] * 100).toFixed(2)} points
            </Text>
          </>
        ) : (
          <Text c="dimmed">Hover a square on any board to compare it</Text>
        )}
      </Group>
    </Stack>
  )
}
