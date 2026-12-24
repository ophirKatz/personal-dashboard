// How hard a Petdoku layout is for a person: solves it by deduction only (never by guessing) and records
// which techniques it took.
export type PetdokuRating = {
  solved: boolean
  /** Times a "these k colours fit only in k rows/columns" (or the reverse) deduction was needed, k ≥ 2. */
  groups: number
  /** Times nothing simpler worked and a cell had to be ruled out by following "a pet here" to a dead end. */
  lookaheads: number
}

type State = { cand: Uint8Array; placed: Uint8Array }

export function ratePetdoku(size: number, regions: number[]): PetdokuRating {
  const n = size
  // Units 0..n-1 are rows, n..2n-1 columns, 2n..3n-1 colours; each needs exactly one pet.
  const units: number[][] = Array.from({ length: 3 * n }, () => [])
  const unitsOf: number[][] = []
  for (let i = 0; i < n * n; i++) {
    const own = [Math.floor(i / n), n + (i % n), 2 * n + regions[i]]
    unitsOf.push(own)
    for (const u of own) units[u].push(i)
  }
  // Every cell a pet at i rules out.
  const attacks = unitsOf.map((own, i) => {
    const out = new Set<number>(own.flatMap(u => units[u]))
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const r = Math.floor(i / n) + dr
        const c = (i % n) + dc
        if (r >= 0 && c >= 0 && r < n && c < n) out.add(r * n + c)
      }
    }
    out.delete(i)
    return [...out]
  })

  const place = (s: State, i: number) => {
    s.placed[i] = 1
    for (const j of attacks[i]) s.cand[j] = 0
  }

  /** Places forced pets and crosses off cells that would leave some unit empty. False on a dead end. */
  const basics = (s: State): boolean => {
    for (let changed = true; changed; ) {
      changed = false
      for (let u = 0; u < 3 * n; u++) {
        let count = 0
        let last = -1
        let done = false
        for (const i of units[u]) {
          if (!s.cand[i]) continue
          if (s.placed[i]) done = true
          count++
          last = i
        }
        if (count === 0) return false
        if (count === 1 && !done) {
          place(s, last)
          changed = true
        }
      }
      if (changed) continue
      for (let u = 0; u < 3 * n; u++) {
        const open = units[u].filter(i => s.cand[i])
        if (open.length < 2 || open.length > 4) continue
        for (const j of attacks[open[0]]) {
          if (s.cand[j] && !units[u].includes(j) && open.every(i => attacks[i].includes(j))) {
            s.cand[j] = 0
            changed = true
          }
        }
      }
    }
    return true
  }

  /** One "k units of one kind fit only inside k units of another" elimination, smallest k first. */
  const group = (s: State): number => {
    const kinds = [[2, 0], [2, 1], [0, 2], [1, 2], [0, 1], [1, 0]]
    const masks = kinds.map(([from, to]) => {
      const list: { unit: number; mask: number }[] = []
      for (let u = 0; u < n; u++) {
        const open = units[from * n + u].filter(i => s.cand[i])
        if (open.some(i => s.placed[i])) continue
        let mask = 0
        for (const i of open) mask |= 1 << (unitsOf[i][to] - to * n)
        list.push({ unit: u, mask })
      }
      return list
    })
    for (let k = 1; k <= 4; k++) {
      for (let p = 0; p < kinds.length; p++) {
        const [from, to] = kinds[p]
        const list = masks[p]
        const chosen: number[] = []
        const search = (start: number, mask: number): boolean => {
          if (chosen.length === k) {
            let hit = false
            for (let t = 0; t < n; t++) {
              if (!(mask & (1 << t))) continue
              for (const i of units[to * n + t]) {
                if (s.cand[i] && !s.placed[i] && !chosen.includes(unitsOf[i][from] - from * n)) {
                  s.cand[i] = 0
                  hit = true
                }
              }
            }
            return hit
          }
          for (let a = start; a < list.length; a++) {
            const next = mask | list[a].mask
            let bits = 0
            for (let m = next; m; m &= m - 1) bits++
            if (bits > k) continue
            chosen.push(list[a].unit)
            const hit = search(a + 1, next)
            chosen.pop()
            if (hit) return true
          }
          return false
        }
        if (search(0, 0)) return k
      }
    }
    return 0
  }

  /** basics + groups until stuck. */
  const reason = (s: State, tally?: PetdokuRating): boolean => {
    for (;;) {
      if (!basics(s)) return false
      const k = group(s)
      if (k === 0) return true
      if (k > 1 && tally) tally.groups++
    }
  }

  const state: State = { cand: new Uint8Array(n * n).fill(1), placed: new Uint8Array(n * n) }
  const rating: PetdokuRating = { solved: false, groups: 0, lookaheads: 0 }
  while (reason(state, rating)) {
    if (state.placed.reduce((a, b) => a + b, 0) === n) {
      rating.solved = true
      break
    }
    let found = false
    for (let i = 0; i < n * n && !found; i++) {
      if (!state.cand[i] || state.placed[i]) continue
      const trial: State = { cand: state.cand.slice(), placed: state.placed.slice() }
      place(trial, i)
      if (!reason(trial)) {
        state.cand[i] = 0
        rating.lookaheads++
        found = true
      }
    }
    if (!found) break
  }
  return rating
}
