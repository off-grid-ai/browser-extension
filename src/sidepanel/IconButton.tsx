// The one icon-only button. Drop-in from the Off Grid component library.
import type { ReactElement } from 'react'
import {
  IconButton as LibraryIconButton,
  type IconButtonProps
} from '@offgrid/operator-ui/extension/IconButton'

export type { IconButtonProps }

export const IconButton: (props: IconButtonProps) => ReactElement = LibraryIconButton
