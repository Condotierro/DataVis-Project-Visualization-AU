import type { ComponentType } from 'react'
import ResultsByElo from './ResultsByElo'
import Openings from './Openings'
import BoardHeatmap from './BoardHeatmap'
import GameEndings from './GameEndings'
import Compare from './Compare'

// To add a visualization: copy _Template.tsx, then add one line here.
// `id` becomes the URL hash (e.g. .../#openings), so tabs can be linked directly.
// `ownEloFilter`: the tab picks its own Elo ranges, so the global Elo filter is hidden on it.
export const tabs: { id: string; title: string; component: ComponentType; ownEloFilter?: boolean }[] = [
  { id: 'results', title: 'Results by Elo', component: ResultsByElo },
  { id: 'openings', title: 'Openings', component: Openings },
  { id: 'board', title: 'Board heatmap', component: BoardHeatmap },
  { id: 'endings', title: 'How games end', component: GameEndings },
  { id: 'compare', title: 'Compare groups', component: Compare, ownEloFilter: true },
]
