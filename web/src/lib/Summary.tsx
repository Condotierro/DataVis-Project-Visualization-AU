import { Flex, Paper, SimpleGrid, Text, Title } from '@mantine/core'
import { useData } from './data'
import { EloBrush } from './eloFilter'

type Meta = { games: number; first_date: string; last_date: string; time_controls: string[] }

// Lichess writes dates as 2026.09.01. The sample covers one month, so only that is shown: Sept 2026.
const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric' })
const formatMonth = (d: string) => monthFormat.format(new Date(d.replaceAll('.', '-')))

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
            <>
              <SimpleGrid cols={2} spacing="xl">
                <Stat value={meta.games.toLocaleString('en-GB')} label="Rated games" />
                <Stat value={meta.time_controls.map(formatTimeControl).join(', ')} label="Time control (blitz)" />
              </SimpleGrid>
              <Text fz={22} fw={800} lh={1.1} mt={{ base: 'xs', md: 'lg' }}>
                {formatMonth(meta.first_date)}
              </Text>
              <Text size="xs" c="dimmed" mt={2}>
                Sampled from lichess.org
              </Text>
            </>
          )}
        </div>
        {withEloFilter && <EloBrush />}
      </Flex>
    </Paper>
  )
}
