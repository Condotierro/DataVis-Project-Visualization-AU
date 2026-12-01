import { Flex, Paper, SimpleGrid, Text, Title } from '@mantine/core'
import { useData } from './data'
import { EloBrush } from './eloFilter'

type Meta = { games: number; first_date: string; last_date: string; time_controls: string[] }

// Lichess writes dates as 2026.09.01. Shown with the month as a word, so nobody reads it as
// month-first or day-first: 1 Sep 2026.
const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const formatDate = (d: string) => dateFormat.format(new Date(d.replaceAll('.', '-')))

// "180+0" (seconds + increment, as in the PGN header) as players say it: "3+0".
const formatTimeControl = (tc: string) => {
  const [base, inc] = tc.split('+').map(Number)
  return base % 60 === 0 ? `${base / 60}+${inc}` : tc
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <Text fz={22} fw={800} lh={1.1}>
        {value}
      </Text>
      <Text size="xs" c="dimmed" mt={2}>
        {label}
      </Text>
    </div>
  )
}

/** The panel above every tab: what the sample is, and (unless the tab picks its own) the Elo filter. */
export function Summary({ withEloFilter }: { withEloFilter: boolean }) {
  const meta = useData<Meta>('meta.json')

  return (
    <Paper p="md" mb="lg">
      <Flex direction={{ base: 'column', md: 'row' }} gap="xl">
        <div>
          <Title order={4} mb="sm">
            Summary
          </Title>
          {meta && (
            <SimpleGrid cols={2} spacing="xl" verticalSpacing="md">
              <Stat value={meta.games.toLocaleString('en-GB')} label="Rated games, Lichess" />
              <Stat value={formatDate(meta.first_date)} label="First game" />
              <Stat value={meta.time_controls.map(formatTimeControl).join(', ')} label="Time control (blitz)" />
              <Stat value={formatDate(meta.last_date)} label="Last game" />
            </SimpleGrid>
          )}
        </div>
        {withEloFilter && <EloBrush />}
      </Flex>
    </Paper>
  )
}
