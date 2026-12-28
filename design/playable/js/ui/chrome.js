// Tier pips / chip shared by Catch Card, Crate pick and Sea Life rows.
export function pips(tier) {
  const map = { Common: 1, Rare: 2, Epic: 3, Legendary: 4 };
  const n = map[tier] || 1;
  let html = '';
  for (let i = 0; i < 4; i++) html += `<i class="pip ${i < n ? '' : 'pip--off'}"></i>`;
  return `<span class="pips" aria-hidden="true">${html}</span>`;
}

export function tierChip(tier) {
  return `<span class="tierpips tier-${tier.toLowerCase()}">${pips(tier)} <span>${tier}</span></span>`;
}
