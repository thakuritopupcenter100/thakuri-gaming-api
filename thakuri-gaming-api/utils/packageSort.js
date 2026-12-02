const LEVEL_UP_ORDER = [6, 10, 15, 20, 25, 30];

function isLevelUpPassGame(game) {
    const slug = String(game?.slug || '');
    const name = String(game?.name || '');
    return /l[ae]vel[\s_-]*up/i.test(slug) || /l[ae]vel[\s_-]*up/i.test(name);
}

function getLevelUpRank(pkg) {
    const name = String(pkg?.name || '');
    const match = name.match(/(?:level|lvl)\s*[-:#]?\s*(\d+)/i) || name.match(/\b(\d+)\b/);
    const level = match ? Number(match[1]) : (Number(pkg?.amount) > 0 ? Number(pkg.amount) : null);

    if (level !== null && Number.isFinite(level)) {
        const priorityIdx = LEVEL_UP_ORDER.indexOf(level);
        if (priorityIdx !== -1) {
            return priorityIdx;
        }
        return 100 + level;
    }

    return 10000;
}

function sortGamePackages(game, packages) {
    const list = Array.isArray(packages) ? [...packages] : [];
    if (!isLevelUpPassGame(game)) {
        return list;
    }

    return list.sort((a, b) => {
        const rankDiff = getLevelUpRank(a) - getLevelUpRank(b);
        if (rankDiff !== 0) return rankDiff;

        const sortDiff = (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0);
        if (sortDiff !== 0) return sortDiff;

        return (Number(a.price) || 0) - (Number(b.price) || 0);
    });
}

module.exports = {
    isLevelUpPassGame,
    sortGamePackages
};
