import { useMemo, useState } from 'react'
import { Group, SegmentedControl, Stack, Text } from '@mantine/core'
import { defaultPieces } from 'react-chessboard'
import { VegaEmbed } from 'react-vega'
import type { VisualizationSpec } from 'vega-embed'
import { bracketLabel, MIN_BRACKET_GAMES } from '../../lib/chess'
import { ALL, groupLabel, inGroup, shortOpening, useCompareGroups, type CompareGroup } from '../../lib/compareGroups'
import { useData } from '../../lib/data'
import { BLUE, MUTED, ORANGE, TEXT, VEGA_OPTIONS } from '../../lib/theme'

// How often each of the 32 starting pieces is still on the board when the game ends
// (piece_survival.json, from preprocessing/survival.py). After Dieuwertje van Dijk's
// "Survival rates of chess pieces": every piece is drawn hollow and filled from the bottom
// up to its survival rate, so the board itself is the chart. The empty middle ranks hold
// the details of the selected piece.

type Row = { opening_family: string; elo_bracket: number; games: number; captured: number[]; capture_move_sum: number[] }

// Slot order of survival.py: a1..h1, a2..h2, a7..h7, a8..h8
const FILES = 'abcdefgh'
const SLOT_SQUARES = [1, 2, 7, 8].flatMap((rank) => [...FILES].map((f) => f + rank))
const slotOf = (square: string) => SLOT_SQUARES.indexOf(square)
const BACK = 'RNBQKBNR'
const NAMES: Record<string, string> = { R: 'rook', N: 'knight', B: 'bishop', Q: 'queen', K: 'king', P: 'pawn' }

const isWhite = (sq: string) => sq[1] === '1' || sq[1] === '2'
const typeOf = (sq: string) => (sq[1] === '1' || sq[1] === '8' ? BACK[FILES.indexOf(sq[0])] : 'P')
const pieceKey = (sq: string) => (isWhite(sq) ? 'w' : 'b') + typeOf(sq)
function pieceName(sq: string) {
  const t = typeOf(sq)
  const which = t === 'P' ? `${sq[0]}-pawn` : t === 'Q' || t === 'K' ? NAMES[t] : `${NAMES[t]} (${sq})`
  return `${isWhite(sq) ? 'White' : 'Black'} ${which}`
}

function survival(rows: Row[], g: CompareGroup) {
  let games = 0
  const captured = new Array(32).fill(0)
  const moveSum = new Array(32).fill(0)
  for (const r of rows) {
    if (!inGroup(g, r.elo_bracket, r.opening_family)) continue
    games += r.games
    r.captured.forEach((c, i) => (captured[i] += c))
    r.capture_move_sum.forEach((s, i) => (moveSum[i] += s))
  }
  return {
    games,
    rate: captured.map((c) => 1 - c / Math.max(games, 1)),
    takenOn: captured.map((c, i) => (c ? moveSum[i] / c : null)),
  }
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`
const LIGHT = '#e4e3e0'
const DARK = '#cbcac6'

/**
 * One piece, filled from the bottom to `level`: the hollow outline underneath, the solid
 * piece on top cut off by a clip-path (which animates when the level changes).
 */
function FilledPiece(props: { piece: string; level: number }) {
  const draw = defaultPieces[props.piece]
  const white = props.piece[0] === 'w'
  // The drawing spans y = 9..39.5 of its 45-unit box; the fill covers that span.
  const top = ((9 + (1 - props.level) * 30.5) / 45) * 100
  const layer = { position: 'absolute', inset: 0 } as const
  return (
    <div style={{ position: 'relative', width: '100%', aspectRatio: '1', marginBottom: '-12%' }}>
      {/* The empty part: grey under white pieces, so their white fill stands out; faded for black. */}
      {white
        ? draw({ fill: '#a9a8a4', svgStyle: { ...layer, opacity: 0.6 } })
        : draw({ fill: 'transparent', svgStyle: { ...layer, opacity: 0.45 } })}
      {draw({ svgStyle: { ...layer, clipPath: `inset(${top}% 0 0 0)`, transition: 'clip-path 600ms ease' } })}
    </div>
  )
}

/** The survival rate under a piece, outlined in its group's color when two groups are shown. */
function Tag({ level, white, color }: { level: number; white: boolean; color?: string }) {
  return (
    <div
      style={{
        fontSize: 11,
        fontWeight: 700,
        lineHeight: '15px',
        padding: '0 5px',
        borderRadius: 4,
        background: white ? '#fefefe' : TEXT,
        color: white ? TEXT : '#fefefe',
        border: `1.5px solid ${color ?? (white ? '#8a8986' : TEXT)}`,
        whiteSpace: 'nowrap',
      }}
    >
      {pct(level).replace('.0%', '%')}
    </div>
  )
}

const chartSpec = (a: CompareGroup, b: CompareGroup, names: string[], colors: string[]): VisualizationSpec => ({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: { name: 'table' },
  width: 'container',
  height: 150,
  layer: [
    // The two groups' Elo ranges, shaded behind the lines.
    ...[
      { g: a, color: ORANGE },
      { g: b, color: BLUE },
    ].map(({ g, color }) => ({
      data: { values: [{ x: Math.max(g.elo[0], 800), x2: Math.min(g.elo[1] + 200, 2600) }] },
      mark: { type: 'rect' as const, color, opacity: 0.15 },
      encoding: { x: { field: 'x', type: 'quantitative' as const }, x2: { field: 'x2' } },
    })),
    {
      mark: { type: 'line' as const, point: true, strokeWidth: 2.5 },
      encoding: {
        x: {
          field: 'mid',
          type: 'quantitative',
          title: 'Average Elo of both players',
          scale: { domain: [800, 2600] },
          axis: { values: [800, 1200, 1600, 2000, 2400], format: 'd' },
        },
        y: { field: 'rate', type: 'quantitative', title: 'Survives', axis: { format: '.0%', tickCount: 4 }, scale: { zero: false } },
        color: { field: 'series', type: 'nominal', title: null, scale: { domain: names, range: colors }, legend: { orient: 'top', labelLimit: 300 } },
        tooltip: [
          { field: 'series', title: 'Openings' },
          { field: 'label', title: 'Elo' },
          { field: 'rate', title: 'Survives', format: '.1%' },
          { field: 'games', title: 'Games', format: ',' },
        ],
      },
    },
  ],
})

export default function Survival() {
  const rows = useData<Row[]>('piece_survival.json')
  const { groups } = useCompareGroups()
  const [mode, setMode] = useState<'a' | 'b' | 'diff'>('a')
  // Nothing selected at first; clicking the selected piece again deselects it.
  const [selected, setSelected] = useState<string | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const focus = hovered ?? selected

  const A = useMemo(() => survival(rows ?? [], groups.a), [rows, groups.a])
  const B = useMemo(() => survival(rows ?? [], groups.b), [rows, groups.b])

  // The focused piece across every Elo bracket, once per opening the groups use (one line if
  // both groups use the same opening, in ink; else one per group, in its color).
  const chart = useMemo(() => {
    if (!focus) return null
    const series =
      groups.a.opening === groups.b.opening
        ? [{ opening: groups.a.opening, color: TEXT }]
        : [
            { opening: groups.a.opening, color: ORANGE },
            { opening: groups.b.opening, color: BLUE },
          ]
    const name = (o: string) => (o === ALL ? 'All openings' : shortOpening(o))
    const slot = slotOf(focus)
    const values = series.flatMap(({ opening }) => {
      const byBracket = new Map<number, { games: number; captured: number }>()
      for (const r of rows ?? []) {
        if (opening !== ALL && r.opening_family !== opening) continue
        const acc = byBracket.get(r.elo_bracket) ?? { games: 0, captured: 0 }
        acc.games += r.games
        acc.captured += r.captured[slot]
        byBracket.set(r.elo_bracket, acc)
      }
      return [...byBracket]
        .filter(([b, v]) => v.games >= MIN_BRACKET_GAMES && b >= 800 && b <= 2400)
        .map(([b, v]) => ({
          series: name(opening),
          mid: b + 100,
          label: bracketLabel(b),
          rate: 1 - v.captured / v.games,
          games: v.games,
        }))
    })
    return {
      ...chartSpec(groups.a, groups.b, series.map((s) => name(s.opening)), series.map((s) => s.color)),
      data: { values },
    } as VisualizationSpec
  }, [rows, focus, groups])

  const i = focus ? slotOf(focus) : -1
  const diff = focus ? B.rate[i] - A.rate[i] : 0
  // With nothing selected, the card points at the piece the groups disagree on most (kings
  // always survive, so they never qualify).
  const biggest = SLOT_SQUARES.map((sq, k) => ({ sq, d: B.rate[k] - A.rate[k] })).reduce((m, x) =>
    Math.abs(x.d) > Math.abs(m.d) ? x : m,
  )

  const square = (rank: number, file: number) => {
    const sq = FILES[file] + rank
    const light = (rank + file) % 2 === 1
    const slot = slotOf(sq)
    return (
      <div
        key={sq}
        onClick={() => slot >= 0 && setSelected((cur) => (cur === sq ? null : sq))}
        onMouseEnter={() => slot >= 0 && setHovered(sq)}
        onMouseLeave={() => setHovered(null)}
        style={{
          background: light ? LIGHT : DARK,
          position: 'relative',
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'center',
          padding: '0 2% 5%',
          cursor: slot >= 0 ? 'pointer' : undefined,
          boxShadow: sq === selected ? `inset 0 0 0 3px ${ORANGE}` : sq === hovered ? `inset 0 0 0 2px ${MUTED}` : undefined,
        }}
      >
        {file === 0 && <Corner text={String(rank)} pos={{ top: 3, left: 5 }} />}
        {rank === 1 && <Corner text={FILES[file]} pos={{ top: 3, right: 5 }} />}
        {slot >= 0 && (
          <Stack gap={2} align="center" w="100%">
            <Group gap={0} wrap="nowrap" justify="center" w="100%">
              {(mode === 'diff' ? [A, B] : [mode === 'a' ? A : B]).map((g, k) => (
                // Two pieces overlap a little (the drawings are narrower than their box), so each can be bigger.
                <div key={k} style={{ width: mode === 'diff' ? '62%' : '92%', marginLeft: k ? '-16%' : 0 }}>
                  <FilledPiece piece={pieceKey(sq)} level={g.rate[slot]} />
                </div>
              ))}
            </Group>
            <Group gap={4} wrap="nowrap" justify="center">
              {(mode === 'diff' ? [A, B] : [mode === 'a' ? A : B]).map((g, k) => (
                <Tag
                  key={k}
                  level={g.rate[slot]}
                  white={isWhite(sq)}
                  color={mode === 'diff' ? (k ? BLUE : ORANGE) : undefined}
                />
              ))}
            </Group>
          </Stack>
        )}
      </div>
    )
  }

  return (
    <Stack gap="md">
      <SegmentedControl
        w="fit-content"
        data={[
          { value: 'a', label: 'Group A' },
          { value: 'b', label: 'Group B' },
          { value: 'diff', label: 'Side by side' },
        ]}
        value={mode}
        onChange={(v) => setMode(v as typeof mode)}
      />
      <Group justify="center">
        <div
          style={{
            width: 'min(100%, 820px)',
            aspectRatio: '1',
            display: 'grid',
            gridTemplateColumns: 'repeat(8, 1fr)',
            gridTemplateRows: 'repeat(8, 1fr)',
            position: 'relative',
            borderRadius: 6,
            overflow: 'hidden',
          }}
        >
          {[8, 7, 6, 5, 4, 3, 2, 1].flatMap((rank) => [...Array(8).keys()].map((file) => square(rank, file)))}

          {/* The detail card over the empty ranks 6 to 3, as in the original infographic. */}
          <div
            style={{
              position: 'absolute',
              left: '4%',
              right: '4%',
              top: '27%',
              bottom: '27%',
              background: 'rgba(254,254,254,0.9)',
              borderRadius: 14,
              padding: '18px 24px',
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.25fr)',
              gap: 24,
              alignItems: 'center',
            }}
          >
            {focus && chart ? (
              <>
              <Stack gap={8}>
                <Text fz={26} fw={800} c="orange.6" lh={1.1}>
                  {pieceName(focus)}
                </Text>
                <Text size="sm">
                  <b style={{ color: ORANGE }}>A · {groupLabel(groups.a)}</b>
                  <br />
                  survives {pct(A.rate[i])}
                  {A.takenOn[i] && <>; when taken, on move {A.takenOn[i]!.toFixed(0)}</>}
                </Text>
                <Text size="sm">
                  <b style={{ color: BLUE }}>B · {groupLabel(groups.b)}</b>
                  <br />
                  survives {pct(B.rate[i])}
                  {B.takenOn[i] && <>; when taken, on move {B.takenOn[i]!.toFixed(0)}</>}
                </Text>
                <Text size="sm" fw={600}>
                  {Math.abs(diff) < 0.005
                    ? 'Both groups keep it about as often.'
                    : `Group ${diff > 0 ? 'B' : 'A'} keeps it ${Math.abs(diff * 100).toFixed(1)} points more often.`}
                </Text>
                <Text size="xs" c="dimmed">
                  {A.games.toLocaleString()} games in A, {B.games.toLocaleString()} in B
                </Text>
              </Stack>
                <VegaEmbed spec={chart} options={VEGA_OPTIONS} style={{ width: '100%' }} />
              </>
            ) : (
              <Stack gap={10} style={{ gridColumn: '1 / -1' }}>
                <Text fz={26} fw={800} c="orange.6" lh={1.1}>
                  Pick a piece
                </Text>
                <Text>
                  Hover a piece to see how often it survives in each group and across every rating. Click it to keep it
                  selected; click it again to let go.
                </Text>
                <Text>
                  Biggest difference between the groups: the{' '}
                  <Text
                    span
                    fw={700}
                    td="underline"
                    style={{ cursor: 'pointer' }}
                    onClick={() => setSelected(biggest.sq)}
                  >
                    {pieceName(biggest.sq).toLowerCase()}
                  </Text>
                  , which group {biggest.d > 0 ? 'B' : 'A'} keeps {Math.abs(biggest.d * 100).toFixed(1)} points more
                  often.
                </Text>
                <Text size="xs" c="dimmed">
                  {A.games.toLocaleString()} games in A, {B.games.toLocaleString()} in B
                </Text>
              </Stack>
            )}
          </div>
        </div>
      </Group>
    </Stack>
  )
}

function Corner({ text, pos }: { text: string; pos: React.CSSProperties }) {
  return <span style={{ position: 'absolute', fontSize: 12, fontWeight: 700, color: MUTED, ...pos }}>{text}</span>
}
