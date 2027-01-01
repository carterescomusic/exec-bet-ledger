const movementKey = 'exec-bet-movement-v1';
function readMovement() {
  try { return JSON.parse(localStorage.getItem(movementKey) ?? '{}'); }
  catch { return {}; }
}
function recordMovement(key,kind,state,now = Date.now()) {
  if (!state.length) return;
  const history = readMovement();
  const keepSince = now - 30 * 86400000;
  const game = history[key] ?? {};
  const entries = (game[kind] ?? []).filter(entry=>entry.at >= keepSince);
  if (JSON.stringify(entries[0]?.state) === JSON.stringify(state)) return;
  game[kind] = [{at:now,state},...entries].slice(0,24);
  history[key] = game;
  const retained = Object.entries(history).filter(([,value])=>
    Math.max(value.odds?.[0]?.at ?? 0,value.players?.[0]?.at ?? 0) >= keepSince)
    .sort(([,a],[,b])=>Math.max(b.odds?.[0]?.at ?? 0,b.players?.[0]?.at ?? 0)-
      Math.max(a.odds?.[0]?.at ?? 0,a.players?.[0]?.at ?? 0)).slice(0,70);
  try { localStorage.setItem(movementKey,JSON.stringify(Object.fromEntries(retained))); }
  catch { return false; }
  return true;
}
function oddsSnapshot(competition,summary) {
  const offers = competition.odds?.length ? competition.odds : summary?.pickcenter ?? [];
  return offers.flatMap(offer=>{
    const lines = [offer.details,offer.overUnder == null?null:'Total '+offer.overUnder];
    for (const side of ['away','home']) {
      const price = offer.moneyline?.[side]?.close?.odds;
      if (price) lines.push(side+' ML '+price);
    }
    const book = offer.provider?.displayName ?? offer.provider?.name;
    return lines.some(Boolean) ? [[book,...lines].filter(Boolean).join(' · ')] : [];
  }).sort();
}
function playerSnapshot(groups,eventSummary,teams) {
  if (!Array.isArray(groups) && !Array.isArray(eventSummary)) return null;
  return teams.flatMap(team=>{
    const find = rows=>rows?.find(group=>String(group.team?.id ?? group.id)===String(team.id));
    return (find(groups)?.injuries ?? find(eventSummary)?.injuries ?? []).flatMap(item=>{
      const name = item.athlete?.displayName ?? item.athlete?.fullName;
      return name && item.status ? [[name,item.status]] : [];
    });
  }).sort(([a],[b])=>a.localeCompare(b));
}
