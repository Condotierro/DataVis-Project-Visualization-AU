import type { ReactNode } from 'react'
import { Box, Paper, Stack, Text, Title } from '@mantine/core'
import { GroupPickers } from '../lib/GroupPickers'
import { PAGE } from '../lib/theme'
import Board from './compare/Board'
import Habits from './compare/Habits'
import Openings from './compare/Openings'
import Results from './compare/Results'
import Survival from './compare/Survival'

// One page, two groups of games (an Elo range plus an opening each, picked at the top), and
// every section below compares them. The pickers stay on screen while scrolling, so any
// change re-draws all sections at once.

function Section(props: { title: string; description: ReactNode; children: ReactNode }) {
  return (
    <Paper p="lg">
      <Stack gap="md">
        <div>
          <Title order={3}>{props.title}</Title>
          <Text c="dimmed" maw="80ch" mt={4} lh={1.5}>
            {props.description}
          </Text>
        </div>
        {props.children}
      </Stack>
    </Paper>
  )
}

export default function Compare() {
  return (
    <Stack gap="lg">
      <div>
        <Title order={2}>Compare two groups of games</Title>
        <Text c="dimmed" maw="80ch" mt={6} lh={1.55}>
          Pick an Elo range and an opening for each group, for example beginners against strong players, or the
          Sicilian against the French at the same rating. Every chart below compares the two: orange is group A, blue
          is group B.
        </Text>
      </div>

      <Box pos="sticky" top={0} py="xs" bg={PAGE} style={{ zIndex: 10 }}>
        <GroupPickers />
      </Box>

      <Section title="Who wins?" description="Share of white wins, draws and black wins in each group.">
        <Results />
      </Section>

      <Section
        title="Which pieces survive?"
        description="How often each piece is still on the board when the game ends; each piece is filled up to its survival rate. Switch between the groups to watch the levels change. Hover or click a piece: the card shows it in both groups and across every rating."
      >
        <Survival />
      </Section>

      <Section
        title="Where do they play?"
        description="Each square's share of the group's moves (or captures, checks, checkmates), so groups of different sizes compare. The third board is B minus A: blue squares are used more by group B, orange ones by group A. Hover a square for the numbers."
      >
        <Board />
      </Section>

      <Section title="Habits" description="Small habits read straight from the move lists, group A against group B.">
        <Habits />
      </Section>

      <Section
        title="Which openings do they choose?"
        description="One row per opening family: how often each group plays it, or how well white scores with it. Rows are sorted from the openings group B prefers (top) to those group A prefers (bottom)."
      >
        <Openings />
      </Section>
    </Stack>
  )
}
