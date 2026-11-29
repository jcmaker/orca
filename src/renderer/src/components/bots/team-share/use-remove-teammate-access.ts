// Removing a teammate's access, asked first: the one confirm every entry point uses, ending in the
// same removeBotTeamShare the Share dialog calls.
import { useCallback } from 'react'
import { toast } from 'sonner'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../../shared/bot-types'
import { removeBotTeamShare } from './bot-team-share-rpc'

export type RemovableTeammate = { shareId: string; name: string }

/** Asks, then removes; resolves true once the host removed them, false if kept or it failed. */
export function useRemoveTeammateAccess(
  bot: Pick<Bot, 'id' | 'hostId' | 'name'>
): (person: RemovableTeammate) => Promise<boolean> {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  return useCallback(
    async (person) => {
      const firstName = person.name.trim().split(/\s+/)[0] || person.name
      const confirmed = await confirm({
        title: t('bots.teamShare.removeAccess.title', 'Remove {{name}}’s access?', {
          name: person.name
        }),
        description: t(
          'bots.teamShare.removeAccess.body',
          '{{firstName}} loses access to {{agent}} and their devices are disconnected from it. Their workspace on your computer closes, including its terminals, and automations made for them are paused. Their chats stay.',
          { firstName, agent: bot.name }
        ),
        confirmLabel: t('bots.teamShare.removeAccess.confirm', 'Remove access'),
        confirmVariant: 'destructive'
      })
      if (!confirmed) {
        return false
      }
      return removeBotTeamShare(bot, person.shareId).then(
        () => true,
        (error: unknown) => {
          toast.error(error instanceof Error ? error.message : String(error))
          return false
        }
      )
    },
    [bot, confirm, t]
  )
}
