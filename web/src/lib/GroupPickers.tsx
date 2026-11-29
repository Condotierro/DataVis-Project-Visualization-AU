import { Group, Paper, RangeSlider, Select, Stack, Text, type ComboboxData } from '@mantine/core'
import { useState } from 'react'
import { ALL, MAX, MIN, groupLabel, SIDES, useCompareGroups, type CompareGroup, type Pair } from './compareGroups'
import { useData } from './data'

// The ECO families, under their group ("After e4 e5", ...), as Mantine's grouped Select data.
type Meta = { board_openings: { group: string; items: string[] }[] }

// The slider's handles sit on the BOUNDARIES between 200-wide brackets, so a range that ends at
// the 1400 handle reads "under 1400". A group stores bracket starts, so the upper handle is the
// last bracket's start + 200. The ends stand for "everything below 800" and "2800 and up".
const LOW = MIN
const HIGH = MAX + 200
const toSlider = ([lo, hi]: Pair): Pair => [lo, hi + 200]
const fromSlider = ([lo, hi]: Pair): Pair => [lo, hi - 200]
// A dot on every boundary, a number on every other one.
const MARKS = Array.from({ length: (HIGH - LOW) / 200 + 1 }, (_, k) => LOW + k * 200).map((v) => ({
  value: v,
  label: v > LOW && v < HIGH && (v - 1000) % 400 === 0 ? String(v) : undefined,
}))

/** Group A and group B side by side: an Elo range slider and an opening each. */
export function GroupPickers() {
  const { groups, setGroups } = useCompareGroups()
  const meta = useData<Meta>('meta.json')
  const openings = [{ value: ALL, label: 'All openings' }, ...(meta?.board_openings ?? [])]
  return (
    <Group gap="md" align="stretch" grow preventGrowOverflow={false}>
      {SIDES.map((s) => (
        <OnePicker
          key={s.key}
          name={s.name}
          color={s.color}
          value={groups[s.key]}
          openings={openings}
          onChange={(g) => setGroups((all) => ({ ...all, [s.key]: g }))}
        />
      ))}
    </Group>
  )
}

function OnePicker(props: {
  name: string
  color: string
  value: CompareGroup
  openings: ComboboxData
  onChange: (g: CompareGroup) => void
}) {
  // The slider moves `draft` while dragging; the charts only update on release.
  const [draft, setDraft] = useState<Pair | null>(null)
  const shown = { ...props.value, elo: draft ?? props.value.elo }
  return (
    <Paper p="sm" px="md" miw={320} style={{ borderTop: `4px solid ${props.color}` }}>
      <Stack gap={6}>
        <Group gap="md" justify="space-between" wrap="nowrap">
          <Text fw={800} style={{ whiteSpace: 'nowrap' }}>
            <span style={{ color: props.color }}>{props.name}</span>{' '}
            <Text span c="dimmed" fw={500}>
              {groupLabel({ ...shown, opening: ALL })}
            </Text>
          </Text>
          <Select
            data={props.openings}
            value={props.value.opening}
            onChange={(v) => props.onChange({ ...props.value, opening: v ?? ALL })}
            allowDeselect={false}
            searchable
            w={230}
            comboboxProps={{ width: 380, position: 'bottom-end' }}
            aria-label={`${props.name} opening`}
          />
        </Group>
        <RangeSlider
          min={LOW}
          max={HIGH}
          step={200}
          minRange={200}
          color={props.color}
          value={toSlider(shown.elo)}
          onChange={(v) => setDraft(fromSlider(v))}
          onChangeEnd={(v) => {
            setDraft(null)
            props.onChange({ ...props.value, elo: fromSlider(v) })
          }}
          label={(v) => (v <= LOW ? 'lowest' : v >= HIGH ? 'highest' : v)}
          marks={MARKS}
          mb="lg"
          mx={6}
        />
      </Stack>
    </Paper>
  )
}
