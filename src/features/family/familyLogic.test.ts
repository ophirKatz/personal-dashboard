import { describe, expect, it } from 'vitest'
import { saveBabyId, savedBabyId } from '../baby/babyLogic'
import { pickFamily, saveFamilyId, savedFamilyId } from './familyLogic'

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
