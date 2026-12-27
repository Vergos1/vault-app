import type { Meta, StoryObj } from '@storybook/react-vite'
import { SkipLink } from './skip-link'

const meta = { title: 'Layouts/SkipLink', component: SkipLink } satisfies Meta<typeof SkipLink>

export default meta
type Story = StoryObj<typeof meta>

/** Hidden until it gets keyboard focus: press Tab in the canvas to see it. */
export const Default: Story = {}
