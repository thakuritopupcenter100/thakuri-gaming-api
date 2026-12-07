const LEVEL_UP_ORDER = [6, 10, 15, 20, 25, 30]

export function isLevelUpPassGame(game) {
  const slug = String(game?.slug || '')
  const name = String(game?.name || '')
  return /l[ae]vel[\s_-]*up/i.test(slug) || /l[ae]vel[\s_-]*up/i.test(name)
}

function getLevelUpRank(pkg) {
  const name = String(pkg?.name || '')
  const match = name.match(/(?:level|lvl)\s*[-:#]?\s*(\d+)/i) || name.match(/\b(\d+)\b/)
  const level = match ? Number(match[1]) : (Number(pkg?.amount) > 0 ? Number(pkg.amount) : null)

  if (level !== null && Number.isFinite(level)) {
    const priorityIdx = LEVEL_UP_ORDER.indexOf(level)
    if (priorityIdx !== -1) {
      return priorityIdx
    }
    return 100 + level
  }

  return 10000
}

export function isLevelUpPassPackage(pkg) {
  const name = String(pkg?.name || '')
  const badge = String(pkg?.badge || '')
  const category = String(pkg?.category || '')
  return (
    /l[ae]vel[\s_-]*up/i.test(category) ||
    /\blevel\s*(6|10|15|20|25|30)\b/i.test(name) ||
    /l[ae]vel[\s_-]*up/i.test(name) ||
    /l[ae]vel[\s_-]*up/i.test(badge)
  )
}

export function isMembershipPackage(pkg) {
  const name = String(pkg?.name || '')
  const badge = String(pkg?.badge || '')
  const category = String(pkg?.category || '')
  return (
    /membership/i.test(category) ||
    /membership/i.test(name) ||
    /membership/i.test(badge) ||
    /\b(lite\s*weekly|weekly|monthly)\b/i.test(name)
  )
}

function getMembershipRank(pkg) {
  const name = String(pkg?.name || '').toLowerCase()
  const hasMonthly = name.includes('monthly')
  const hasWeekly = name.includes('weekly')
  const hasLite = name.includes('lite')
  if (hasMonthly && hasWeekly) return 3
  if (hasMonthly) return 2
  if (hasLite && hasWeekly) return 0
  if (hasWeekly) return 1
  return 100
}

export function splitFreeFirePackages(packages) {
  const list = Array.isArray(packages) ? packages : []
  const mainPackages = []
  const levelUpPackages = []
  const membershipPackages = []
  for (const pkg of list) {
    if (isLevelUpPassPackage(pkg)) {
      levelUpPackages.push(pkg)
    } else if (isMembershipPackage(pkg)) {
      membershipPackages.push(pkg)
    } else {
      mainPackages.push(pkg)
    }
  }
  levelUpPackages.sort((a, b) => {
    const aComplete = /complete/i.test(a?.name || '')
    const bComplete = /complete/i.test(b?.name || '')
    if (aComplete !== bComplete) return aComplete ? 1 : -1
    const rankDiff = getLevelUpRank(a) - getLevelUpRank(b)
    if (rankDiff !== 0) return rankDiff
    return (Number(a.price) || 0) - (Number(b.price) || 0)
  })
  membershipPackages.sort((a, b) => {
    const rankDiff = getMembershipRank(a) - getMembershipRank(b)
    if (rankDiff !== 0) return rankDiff
    return (Number(a.price) || 0) - (Number(b.price) || 0)
  })
  return { mainPackages, levelUpPackages, membershipPackages }
}

export function sortGamePackages(game, packages) {
  const list = Array.isArray(packages) ? [...packages] : []
  if (!isLevelUpPassGame(game)) {
    return list
  }

  return list.sort((a, b) => {
    const rankDiff = getLevelUpRank(a) - getLevelUpRank(b)
    if (rankDiff !== 0) return rankDiff

    const sortDiff = (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0)
    if (sortDiff !== 0) return sortDiff

    return (Number(a.price) || 0) - (Number(b.price) || 0)
  })
}
