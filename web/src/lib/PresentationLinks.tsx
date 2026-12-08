import { Box, Group, Modal, Text, UnstyledButton } from '@mantine/core'
import { useDisclosure } from '@mantine/hooks'
import { IconFileTypePdf, IconPlayerPlay } from '@tabler/icons-react'
import type { ReactNode } from 'react'
import classes from '../App.module.css'

// The deploy workflow copies the video (from Git LFS) and the built report (from the
// report-latest release) into public/presentation/; only the subtitles are committed there.
const BASE = `${import.meta.env.BASE_URL}presentation/`

function Item({ icon, children, ...props }: { icon: ReactNode; children: ReactNode } & (
  | { component: 'a'; href: string; target: string; rel: string }
  | { onClick: () => void }
)) {
  return (
    <UnstyledButton className={classes.presentationLink} {...props}>
      <Group gap={6} wrap="nowrap">
        {icon}
        {children}
      </Group>
    </UnstyledButton>
  )
}

/** Sidebar footer: the course deliverables, the report PDF and the video with subtitles. */
export function PresentationLinks() {
  const [opened, { open, close }] = useDisclosure()

  return (
    <Box mt="auto" pt="md">
      <Text size="xs" fw={700} tt="uppercase" c="gray.5" mb={4}>
        Presentation
      </Text>
      <Group gap="md">
        <Item
          component="a"
          href={`${BASE}report.pdf`}
          target="_blank"
          rel="noopener"
          icon={<IconFileTypePdf size={18} stroke={1.75} />}
        >
          Report
        </Item>
        <Item onClick={open} icon={<IconPlayerPlay size={18} stroke={1.75} />}>
          Video
        </Item>
      </Group>

      <Modal opened={opened} onClose={close} title="ChessViz presentation" size="xl" centered>
        {/* The browser's own player; subtitles start on (`default`) and can be turned off from its CC menu. */}
        <video controls autoPlay preload="metadata" style={{ width: '100%', aspectRatio: '16 / 9', display: 'block', background: '#000' }}>
          <source src={`${BASE}video.mp4`} type="video/mp4" />
          <track kind="subtitles" src={`${BASE}video.vtt`} srcLang="en" label="English" default />
        </video>
      </Modal>
    </Box>
  )
}
