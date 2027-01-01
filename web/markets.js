const field = id => document.getElementById(id);
const leagues = {NBA:'basketball/nba',NFL:'football/nfl',MLB:'baseball/mlb',NHL:'hockey/nhl',WNBA:'basketball/wnba'};
const timeZone = 'America/Los_Angeles';
const clock = new Intl.DateTimeFormat('en-US',{timeZone,hour:'numeric',minute:'2-digit'});
const day = new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'});
let slate, match, selected, rows = [], shown = 30;

function add(root,tag,label,css) {
  const node = document.createElement(tag);
  if (label !== undefined) node.textContent = label;
  if (css) node.className = css;
  root.append(node);
  return node;
}
function setOptions(select,options) {
  select.replaceChildren(...options.map(name=>new Option(name,name)));
}
async function getJSON(url,signal) {
  const response = await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(13000)]),cache:'no-store'});
  if (!response.ok) throw new Error('Feed unavailable');
  return response.json();
}
function price(value) {
  const normalized = String(value ?? '').trim().replace('−','-').replace(/^EVEN$/i,'+100');
  const number = Number(normalized);
  return /^[+-]?\d+$/.test(normalized) && Math.abs(number)>=100 ? number : null;
}
function displayPrice(number) {return number>0?'+'+number:String(number);}
function espnGame(event) {
  const contest = event.competitions?.[0] ?? {};
  const teams = Object.fromEntries((contest.competitors ?? []).map(entry=>[entry.homeAway,entry.team?.shortDisplayName]));
  const quotes = [];
  for (const offer of contest.odds ?? []) {
    const book = offer.provider?.displayName ?? offer.provider?.name ?? 'ESPN listed line';
    for (const [market,kind,sides] of [
      ['moneyline','Moneyline',['away','home','draw']],
      ['pointSpread','Spread',['away','home']],
      ['total','Total',['over','under']]
    ]) for (const side of sides) {
      const current = offer[market]?.[side]?.close;
      const amount = price(current?.odds);
      if (amount===null) continue;
      const label = teams[side] ?? side[0].toUpperCase()+side.slice(1);
      const line = current.line ?? current.spread ?? current.overUnder ?? (kind==='Total'?offer.overUnder:null);
      // ESPN writes totals as o224.5 and u224.5; the label already says Over or Under.
      const shownLine = typeof line==='string' ? line.replace(/^[ou](?=\d)/i,'') : line;
      if (kind!=='Moneyline' && (line==null || line==='')) continue;
      quotes.push({group:market+':'+side,kind,label:kind==='Moneyline'?label+' moneyline':label,
        line:shownLine,price:amount,book,at:null});
    }
  }
  return {id:event.id,name:event.shortName ?? event.name,date:event.date,status:event.status?.type?.shortDetail,
    open:event.status?.type?.state==='pre',quotes};
}
function rowGroups(list) {
  const groups = new Map();
  for (const row of list) {
    const raw = String(row.line ?? '').trim().replace(/^[ou](?=[+-]?\d)/i,'').replace('−','-');
    const line = raw && Number.isFinite(Number(raw)) ? String(Number(raw)) : raw;
    const key = JSON.stringify([row.group ?? row.label,line]);
    if (!groups.has(key)) groups.set(key,new Map());
    const books = groups.get(key);
    const prior = books.get(row.book);
    if (!prior || (Date.parse(row.at)||0)>=(Date.parse(prior.at)||0)) books.set(row.book,row);
  }
  return [...groups.values()].map(group=>[...group.values()].sort((a,b)=>b.price-a.price));
}
function render() {
  const root = field('quotes');
  root.replaceChildren();
  const query = field('query').value.trim().toLowerCase();
  const kind = field('kind').value;
  const groups = rowGroups(rows.filter(row=>(!kind || kind==='All markets' || row.kind===kind) &&
    [row.label,row.kind,row.book,row.line].join(' ').toLowerCase().includes(query)));
  if (!groups.length) {add(root,'p',rows.length?'No lines match these filters.':'No market quotes available for this game.');return;}
  for (const group of groups.slice(0,shown)) {
    const lead = group[0];
    const title = [lead.label,lead.line].filter(value=>value!=null && value!=='').join(' ');
    const section = add(root,'article',undefined,'panel market-group');
    add(section,'h3',title);
    add(section,'p',lead.kind);
    for (const row of group) {
      const item = add(section,'div',undefined,'quote');
      add(item,'div',row.book);
      add(item,'strong',displayPrice(row.price),'positive');
      const timestamp = Date.parse(row.at);
      const best = group.length>1 && row.price===lead.price ? 'Best listed' : '';
      add(item,'small',[best,Number.isFinite(timestamp)?clock.format(new Date(timestamp))+' PT':null].filter(Boolean).join(' · '));
      if (selected?.open!==false) {
        const log = add(item,'a','Log bet');
        log.href = 'ledger.html?'+new URLSearchParams({league:field('league').value,matchup:selected.name,pick:title,book:row.book,odds:displayPrice(row.price)});
      }
    }
  }
  if (groups.length>shown) add(root,'button','Show more markets').onclick=()=>{shown+=30;render();};
}
async function openGame(game,league,buttons) {
  match?.abort();
  match = new AbortController();
  const {signal} = match;
  selected = game;
  rows=[];
  shown=30;
  for (const button of buttons) button.setAttribute('aria-pressed',String(button.dataset.game===game.id));
  field('quotes').replaceChildren();
  field('filters').hidden = true;
  if (!game.quotes) add(field('quotes'),'p','Loading markets…');
  try {
    rows = game.quotes ?? (await getJSON('/api/markets?'+new URLSearchParams({league,event:game.id}),signal)).games?.[0]?.quotes ?? [];
    if (signal.aborted) return;
    const previous = field('kind').value;
    const markets = ['All markets',...new Set(rows.map(row=>row.kind))];
    setOptions(field('kind'),markets);
    if (markets.includes(previous)) field('kind').value=previous;
    field('filters').hidden=!rows.length;
    render();
  } catch {
    if (!signal.aborted) field('quotes').textContent='Could not load this game’s markets. Select it again to retry.';
  }
}
async function load() {
  slate?.abort();
  match?.abort();
  slate = new AbortController();
  const {signal} = slate;
  const league = field('league').value;
  const root = field('games');
  root.replaceChildren();
  field('quotes').replaceChildren();
  field('filters').hidden = true;
  field('source').textContent = 'Loading markets…';
  try {
    let source;
    try {source = await getJSON('/api/markets?'+new URLSearchParams({league}),signal);}
    catch {if (signal.aborted) return;source={error:true};}
    let games = source.games;
    if (!Array.isArray(games)) {
      const data=await getJSON('https://site.api.espn.com/apis/site/v2/sports/'+leagues[league]+'/scoreboard?dates='+day.format(new Date()).replaceAll('-',''),signal);
      games = (data.events ?? []).map(espnGame);
    }
    if (signal.aborted) return;
    field('source').textContent = Array.isArray(source.games)
      ? 'Sports Game Odds · Multi-book feed'+(source.limited?' · First 30 events':'')
      : 'ESPN · '+(source.error?'Multi-book feed temporarily unavailable':'Multi-book feed awaiting setup');
    if (!games.length) {add(root,'p','No games listed.');return;}
    const buttons = games.map(game=>{
      const button=add(root,'button',game.name,'game');
      button.dataset.game=game.id;
      const time=Date.parse(game.date);
      add(button,'small',[game.status,Number.isFinite(time)?clock.format(new Date(time))+' PT':null].filter(Boolean).join(' · '));
      return button;
    });
    buttons.forEach((button,i)=>{button.onclick=()=>openGame(games[i],league,buttons);});
    openGame(games.find(game=>game.id===selected?.id) ?? games.find(game=>game.quotes?.length) ?? games[0],league,buttons);
  } catch {
    if (!signal.aborted) field('source').textContent='The market feed could not be loaded. Tap Refresh to try again.';
  }
}
setOptions(field('league'),Object.keys(leagues));
field('league').onchange=field('refresh').onclick=load;
field('kind').onchange=field('query').oninput=()=>{shown=30;render();};
load();
