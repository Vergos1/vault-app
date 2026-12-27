import { defineDomain } from '@/registry/types'
import { SKELETON } from './model/skeleton'

export const manifest = defineDomain({
  id: 'checklists',
  routes: [
    {
      path: 'checklists',
      page: () => import('./views').then((m) => m.ChecklistsPage),
      handle: { skeleton: 'grid', ...SKELETON }
    },
    {
      path: 'checklists/:id',
      page: () => import('./views').then((m) => m.ChecklistPage),
      // The title alone: what follows it is the record's (a run's progress card, a template's description, either
      // filled or folded into «+ Опис»), and the route serves templates and runs alike.
      handle: { skeleton: 'detail', title: true }
    }
  ]
})
