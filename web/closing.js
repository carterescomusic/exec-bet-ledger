function compareClose(bet) {
  const close = bet.close;
  if (!close || !Number.isFinite(close.odds) || !Number.isFinite(bet.odds)) return null;
  const implied = odds => odds > 0 ? 10000 / (odds + 100) : -100 * odds / (100 - odds);
  const price = Math.round((implied(close.odds) - implied(bet.odds)) * 100) / 100;
  if (close.market === 'Moneyline') return {price};
  if (!Number.isFinite(close.taken) || !Number.isFinite(close.line)) return null;
  const points = close.market === 'Spread' || close.side === 'Under'
    ? close.taken - close.line : close.line - close.taken;
  return {points,price,comparable:points === 0 || bet.odds === close.odds};
}
