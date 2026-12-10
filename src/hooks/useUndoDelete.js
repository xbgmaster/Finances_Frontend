import { useCallback } from 'react'
import { useToast } from '../components/Toast'
import { useI18n } from '../i18n/I18nContext'

// How long the "Undo" toast stays before the delete is sent to the API.
export const UNDO_MS = 5000

/**
 * Delete with an "Undo" toast instead of a confirmation dialog.
 * The item is hidden right away (`hide`), and the API call (`run`) only happens
 * after UNDO_MS. "Undo" cancels the call and puts the item back (`restore`).
 * The timer is not tied to the page, so leaving the page still completes the delete.
 */
export default function useUndoDelete() {
  const toast = useToast()
  const { t } = useI18n()

  return useCallback(({ run, hide, restore, after, message }) => {
    let undone = false
    hide?.()
    const timer = setTimeout(async () => {
      if (undone) return
      try {
        await run()
        await after?.()
      } catch (err) {
        restore?.()
        toast.error(err?.response?.data?.message || t.expenses.deleteError)
      }
    }, UNDO_MS)
    toast.info(message || t.common.deletedUndo, {
      duration: UNDO_MS,
      action: {
        label: t.common.undo,
        onClick: () => {
          undone = true
          clearTimeout(timer)
          restore?.()
        },
      },
    })
  }, [toast, t])
}
