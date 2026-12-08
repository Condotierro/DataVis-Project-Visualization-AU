import { AppShell, Burger, Group, NavLink, Stack, Title } from '@mantine/core'
import { useDisclosure, useHash } from '@mantine/hooks'
import { tabs } from './tabs'
import { PAGE, TEXT } from './lib/theme'
import classes from './App.module.css'
import { EloFilterProvider } from './lib/eloFilter'
import { Summary } from './lib/Summary'
import { PresentationLinks } from './lib/PresentationLinks'

/** The site mark: a corner of a board, in the same colors as the favicon. */
function Mark() {
  return <img src="./favicon.svg" width={28} height={28} alt="" />
}

export default function App() {
  // The active tab lives in the URL hash (e.g. .../#openings) so tabs can be linked directly.
  const [hash, setHash] = useHash()
  const active = tabs.find((t) => `#${t.id}` === hash)?.id ?? tabs[0].id
  const activeTab = tabs.find((t) => t.id === active)!
  const ActiveTab = activeTab.component
  const [opened, { toggle, close }] = useDisclosure()

  return (
    <EloFilterProvider>
      <AppShell
        header={{ height: { base: 56, sm: 0 } }}
        navbar={{ width: 232, breakpoint: 'sm', collapsed: { mobile: !opened } }}
        padding="lg"
      >
        <AppShell.Header bg={TEXT} withBorder={false} hiddenFrom="sm">
          <Group h="100%" px="md" gap="sm">
            <Burger opened={opened} onClick={toggle} size="sm" color={PAGE} aria-label="Show views" />
            <Mark />
            <Title order={1} c={PAGE}>
              ChessViz
            </Title>
          </Group>
        </AppShell.Header>

        <AppShell.Navbar bg={TEXT} withBorder={false} p="md">
          <Group gap="sm" mb="xl" visibleFrom="sm">
            <Mark />
            <Title order={1} c={PAGE}>
              ChessViz
            </Title>
          </Group>
          <Stack gap={4}>
            {tabs.map((t) => (
              <NavLink
                key={t.id}
                href={`#${t.id}`}
                label={t.title}
                active={t.id === active}
                className={classes.navLink}
                onClick={(e) => {
                  e.preventDefault()
                  setHash(`#${t.id}`)
                  close()
                }}
              />
            ))}
          </Stack>
          <PresentationLinks />
        </AppShell.Navbar>

        <AppShell.Main>
          {/* Above the tab, so the Elo brush survives switching tabs and filters all of them. */}
          <Summary withEloFilter={!activeTab.ownEloFilter} />
          <ActiveTab key={active} />
        </AppShell.Main>
      </AppShell>
    </EloFilterProvider>
  )
}
