import { describe, expect, it } from 'vitest'
import { waitingInvites } from './PendingInvitesBanner'

describe('invites waiting for an answer', () => {
  it('leaves out the ones answered "maybe"', () => {
    const invites = [{ id: 'a', response_status: 'needsAction' }, { id: 'b', response_status: 'tentative' }]
    expect(waitingInvites(invites).map(i => i.id)).toEqual(['a'])
  })
})
