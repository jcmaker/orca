import { describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import { sendLayoutApply } from './layout-apply-send'

describe("a layout change in a viewed teammate's workspace", () => {
  it('stays in this window and never reaches main', () => {
    const call = vi.fn()
    vi.stubGlobal('api', { runtime: { call } })
    const sent = sendLayoutApply(
      useAppStore.getState(),
      'person:home-1:bot-1:acct-p',
      { type: 'setGroupRatios', ratios: [] },
      { apply: vi.fn(), asToday: vi.fn() }
    )
    expect(sent).toBe(false)
    expect(call).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
