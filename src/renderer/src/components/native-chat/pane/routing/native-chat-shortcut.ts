import { keybindingMatchesAction } from '../../../../../../shared/keybindings/matching'
import { canRunActionOnCurrentSurface } from '@/lib/workspace/surface/current-workspace-surface'
import { useAppStore } from '@/store/index'
import type {
  KeybindingInput,
  KeybindingOverrides
} from '../../../../../../shared/keybindings/types'

export function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac')
}

export function matchesNativeChatToggleShortcut(
  e: KeybindingInput,
  platform: NodeJS.Platform,
  keybindings?: KeybindingOverrides
): boolean {
  if (!canRunActionOnCurrentSurface(useAppStore.getState(), 'terminal.toggleNativeChat')) {
    return false
  }
  return keybindingMatchesAction('terminal.toggleNativeChat', e, platform, keybindings)
}
