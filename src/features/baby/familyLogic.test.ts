import { describe, expect, it } from 'vitest'
import type { Baby } from './babyEvents'
import { pickBaby, pickFamily, saveBabyId, saveFamilyId, savedBabyId, savedFamilyId, validateBabyInput } from './familyLogic'

const baby = (id: string): Baby => ({ id, family_id: 'f', name: id, birth_date: null, sex: null })
const mine = (id: string) => ({ family: { id, name: id } })

describe('pickFamily', () => {
  const families = [mine('a'), mine('b')]

  it('uses the one picked last time if it is still there', () => {
    expect(pickFamily(families, 'b')?.family.id).toBe('b')
  })

  it('falls back to the first, e.g. after leaving the remembered one', () => {
    expect(pickFamily(families, 'gone')?.family.id).toBe('a')
    expect(pickFamily(families, null)?.family.id).toBe('a')
  })

  it('has nothing to show for someone in no family', () => {
    expect(pickFamily([], 'a')).toBeNull()
  })
})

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

describe('remembering the last choice', () => {
  const memory = () => {
    const values = new Map<string, string>()
    return { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => void values.set(k, v) }
  }

  it('keeps the family and the baby separately', () => {
    const store = memory()
    saveFamilyId('f1', store)
    saveBabyId('b1', store)
    expect(savedFamilyId(store)).toBe('f1')
    expect(savedBabyId(store)).toBe('b1')
  })

  it('reads nothing when nothing was saved, or storage is unavailable', () => {
    expect(savedBabyId(memory())).toBeNull()
    expect(savedBabyId(null)).toBeNull()
    expect(() => saveBabyId('b1', null)).not.toThrow()
  })

  it('does not throw when storage refuses', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(savedFamilyId(broken)).toBeNull()
    expect(() => saveFamilyId('f1', broken)).not.toThrow()
  })
})
