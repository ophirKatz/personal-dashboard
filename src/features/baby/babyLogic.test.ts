import { describe, expect, it } from 'vitest'
import type { Baby } from './babyEvents'
import { pickBaby, validateBabyInput } from './babyLogic'

const baby = (id: string): Baby => ({ id, family_id: 'f', name: id, birth_date: null, sex: null })

describe('pickBaby', () => {
  const babies = [baby('noa'), baby('ori'), baby('gal')]

  it('prefers the baby asked for over the one used last', () => {
    expect(pickBaby(babies, 'ori', 'gal')?.id).toBe('ori')
  })

  it('uses the one used last when nothing is asked for', () => {
    expect(pickBaby(babies, null, 'gal')?.id).toBe('gal')
  })

  it('ignores babies that are no longer there (removed, or a stale link)', () => {
    expect(pickBaby(babies, 'removed', 'also-removed')?.id).toBe('noa')
    expect(pickBaby(babies, 'removed', 'gal')?.id).toBe('gal')
  })

  it('has nothing to show when the family has no babies', () => {
    expect(pickBaby([], 'ori', 'gal')).toBeNull()
  })
})

describe('validateBabyInput', () => {
  it('accepts a name with or without a birth date', () => {
    expect(validateBabyInput({ name: 'Noa', birthDate: '' })).toBeNull()
    expect(validateBabyInput({ name: ' Noa ', birthDate: '2026-11-20' })).toBeNull()
  })

  it('accepts a date that is still ahead (the due date)', () => {
    expect(validateBabyInput({ name: 'Noa', birthDate: '2027-02-01' })).toBeNull()
  })

  it('needs a name that is not blank or too long', () => {
    expect(validateBabyInput({ name: '   ', birthDate: '' })).toMatch(/name/)
    expect(validateBabyInput({ name: 'x'.repeat(61), birthDate: '' })).toMatch(/60 characters/)
  })

  it('rejects a date that is not one', () => {
    expect(validateBabyInput({ name: 'Noa', birthDate: '2026-13-45' })).toMatch(/birth date/)
    expect(validateBabyInput({ name: 'Noa', birthDate: 'yesterday' })).toMatch(/birth date/)
  })
})
