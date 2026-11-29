import { Group, Paper, RangeSlider, Select, Stack, Text, type ComboboxData } from '@mantine/core'
import { useState } from 'react'
import { ALL, MAX, MIN, groupLabel, SIDES, useCompareGroups, type CompareGroup, type Pair } from './compareGroups'
import { useData } from './data'

// The ECO families, under their group ("After e4 e5", ...), as Mantine's grouped Select data.
type Meta = { board_openings: { group: string; items: string[] }[] }

const MARKS = [800, 1200, 1600, 2000, 2400, 2800].map((v) => ({ value: v, label: v === MAX ? '2800+' : String(v) }))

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
        <Text fw={800}>
          <span style={{ color: props.color }}>{props.name}</span>{' '}
          <Text span c="dimmed" fw={500}>
            {groupLabel(shown)}
          </Text>
        </Text>
        <Group gap="lg" align="flex-start" wrap="nowrap">
          <RangeSlider
            flex={1}
            min={MIN}
            max={MAX}
            step={200}
            minRange={0}
            color={props.color}
            value={shown.elo}
            onChange={setDraft}
            onChangeEnd={(elo) => {
              setDraft(null)
              props.onChange({ ...props.value, elo })
            }}
            label={null}
            marks={MARKS}
            mb="lg"
            mt={8}
          />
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
      </Stack>
    </Paper>
  )
}
