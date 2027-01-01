const teams = [["Atlanta Hawks", "1"], ["Boston Celtics", "2"], ["Brooklyn Nets", "17"], ["Charlotte Hornets", "30"], ["Chicago Bulls", "4"], ["Cleveland Cavaliers", "5"], ["Dallas Mavericks", "6"], ["Denver Nuggets", "7"], ["Detroit Pistons", "8"], ["Golden State Warriors", "9"], ["Houston Rockets", "10"], ["Indiana Pacers", "11"], ["LA Clippers", "12"], ["Los Angeles Lakers", "13"], ["Memphis Grizzlies", "29"], ["Miami Heat", "14"], ["Milwaukee Bucks", "15"], ["Minnesota Timberwolves", "16"], ["New Orleans Pelicans", "3"], ["New York Knicks", "18"], ["Oklahoma City Thunder", "25"], ["Orlando Magic", "19"], ["Philadelphia 76ers", "20"], ["Phoenix Suns", "21"], ["Portland Trail Blazers", "22"], ["Sacramento Kings", "23"], ["San Antonio Spurs", "24"], ["Toronto Raptors", "28"], ["Utah Jazz", "26"], ["Washington Wizards", "27"]]
const byId = id => document.getElementById(id);
const [team,player,metric,side,line,odds] = ['team','player','metric','side','line','odds'].map(byId);
const notice = byId('notice');
const stats = byId('stats');
const key = 'exec-bet-prop-watch-v1';
let rosterRequest, gameRequest, feed;
let saved = [];
try { saved = JSON.parse(localStorage.getItem(key) ?? '[]'); }
catch { notice.textContent = 'Your saved props could not be loaded.'; }
const format = new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'America/Los_Angeles'});
function node(parent,tag,text,css) {
  const entry = document.createElement(tag);
  if (text !== undefined) entry.textContent = text;
  if (css) entry.className = css;
  parent.append(entry);
  return entry;
}
function options(select,placeholder,values) {
  select.replaceChildren(new Option(placeholder,''));
  for (const [label,id] of values) select.add(new Option(label,id));
}
function request(prev) {
  prev?.abort();
  return new AbortController();
}
async function get(url,controller) {
  const response = await fetch(url,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])});
  if (!response.ok) throw new Error('Feed unavailable');
  return response.json();
}
async function loadRoster(playerId) {
  rosterRequest = request(rosterRequest);
  gameRequest?.abort();
  const current = rosterRequest;
  feed = null;
  render();
  player.disabled = true;
  options(player,'Select a player',[]);
  if (!team.value) {notice.textContent = '';return;}
  notice.textContent = 'Loading roster…';
  try {
    const response = await get('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/'+team.value+'/roster',current);
    if (current.signal.aborted) return;
    const athletes = (response.athletes ?? []).map(p=>[p.displayName ?? p.fullName,p.id]).filter(([name,id])=>name && id)
      .sort(([a],[b])=>a.localeCompare(b));
    options(player,'Select a player',athletes);
    player.disabled = !athletes.length;
    notice.textContent = athletes.length ? '' : 'No players returned for this team.';
    if (playerId) {
      player.value = playerId;
      if (player.value) await loadGames();
      else notice.textContent = 'That player is no longer listed on this roster.';
    }
  } catch {
    if (!current.signal.aborted) notice.textContent = 'The roster could not be loaded. Choose the team again to retry.';
  }
}
async function loadGames() {
  gameRequest = request(gameRequest);
  const current = gameRequest;
  feed = null;
  render();
  if (!player.value) return;
  notice.textContent = 'Loading game log…';
  try {
    const result = await get('https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/'+player.value+'/gamelog',current);
    if (current.signal.aborted) return;
    feed = result;
    notice.textContent = '';
    render();
  } catch {
    if (!current.signal.aborted) notice.textContent = 'The game log could not be loaded. Choose the player again to retry.';
  }
}
function entries(source,name) {
  const season = source.seasonTypes?.find(row=>/regular season/i.test(row.displayName));
  const indices = (name === 'Points + rebounds + assists'
    ? ['PTS','REB','AST'] : [{Points:'PTS',Rebounds:'REB',Assists:'AST','Made threes':'3PT'}[name]])
    .map(label=>source.labels?.indexOf(label) ?? -1);
  const minute = source.labels?.indexOf('MIN') ?? -1;
  const seen = new Set();
  const games = [];
  for (const category of season?.categories ?? []) for (const game of category.events ?? []) {
    const info = source.events?.[game.eventId];
    if (!info?.gameDate || seen.has(game.eventId)) continue;
    const values = indices.map(i=>{
      const raw = game.stats?.[i];
      return raw == null || raw === '' ? NaN : Number(String(raw).split('-')[0]);
    });
    if (!values.every(Number.isFinite)) continue;
    seen.add(game.eventId);
    games.push({...info,value:values.reduce((sum,value)=>sum+value,0),minutes:game.stats?.[minute] ?? '—'});
  }
  return {season:season?.displayName,games:games.sort((a,b)=>Date.parse(b.gameDate)-Date.parse(a.gameDate))};
}
function settle(value,threshold,direction) {
  if (value === threshold) return 'Push';
  return (direction === 'Over' ? value > threshold : value < threshold) ? 'Hit' : 'Miss';
}
function price() {
  const number = Number(odds.value.trim());
  return /^[+-]?\d+$/.test(odds.value.trim()) && Math.abs(number)>=100 && Number.isFinite(number) ? number : null;
}
function render() {
  stats.replaceChildren();
  if (!feed) return;
  const result = entries(feed,metric.value);
  const {games} = result;
  if (!games.length) {node(stats,'p','No regular-season games for this statistic were returned.');return;}
  const threshold = line.valueAsNumber;
  const hasLine = line.value !== '' && line.validity.valid;
  const area = node(stats,'section',undefined,'ledger panel');
  node(area,'h2',result.season ?? 'Regular season');
  if (hasLine) {
    const grid = node(area,'div',undefined,'stats');
    for (const [label,sample] of [['Last 5',games.slice(0,5)],['Last 10',games.slice(0,10)],['Season',games]]) {
      const outcomes = sample.map(game=>settle(game.value,threshold,side.value));
      const hits = outcomes.filter(item=>item==='Hit').length;
      const misses = outcomes.filter(item=>item==='Miss').length;
      const pushes = outcomes.length-hits-misses;
      const card = node(grid,'div',undefined,'card');
      node(card,'span',label);
      node(card,'strong',hits+misses ? Math.round(100*hits/(hits+misses))+'%' : '—');
      node(card,'span',hits+'/'+(hits+misses)+' hits'+(pushes ? ' · '+pushes+' pushes' : ''));
    }
    const number = price();
    if (number !== null) {
      const probability = number > 0 ? 10000/(100+number) : -100*number/(100-number);
      node(area,'p','Break-even at your odds · '+probability.toFixed(1)+'%');
    }
  } else node(area,'p','Enter a line to see historical hit rates.');
  const scroll = node(area,'div',undefined,'scroll');
  const table = node(scroll,'table');
  const header = node(node(table,'thead'),'tr');
  for (const label of ['Date','Opponent','MIN',metric.value,...(hasLine?['Result']:[])]) node(header,'th',label).scope='col';
  const body = node(table,'tbody');
  for (const game of games.slice(0,10)) {
    const row = node(body,'tr');
    for (const value of [format.format(new Date(game.gameDate)),[game.atVs,game.opponent?.abbreviation].filter(Boolean).join(' '),game.minutes,game.value]) node(row,'td',value);
    if (hasLine) {
      const result = settle(game.value,threshold,side.value);
      node(row,'td',result,result==='Hit'?'positive':result==='Miss'?'negative':'');
    }
  }
}
function prop() {
  if (!byId('propForm').reportValidity() || !player.value) return null;
  if (odds.value.trim() && price()===null) {notice.textContent='Enter American odds such as -110 or +150.';return null;}
  return {team:team.value,player:player.value,name:player.selectedOptions[0].text,metric:metric.value,side:side.value,line:line.value,odds:odds.value.trim()};
}
function label(item) {
  return [item.name,item.side,item.line,item.metric].join(' ');
}
function store(next) {
  try {localStorage.setItem(key,JSON.stringify(next));}
  catch {notice.textContent='This browser could not save your watchlist.';return false;}
  saved=next;
  renderWatch();
  return true;
}
function renderWatch() {
  const root=byId('watchlist');
  root.replaceChildren();
  if (!saved.length) {node(root,'p','No props saved yet.');return;}
  saved.forEach((item,index)=>{
    const row=node(root,'div',undefined,'watch-row');
    const open=node(row,'button',label(item)+(item.odds?' · '+item.odds:''));
    open.onclick=()=>{
      team.value=item.team;
      metric.value=item.metric;
      side.value=item.side;
      line.value=item.line;
      odds.value=item.odds;
      loadRoster(item.player);
    };
    const remove=node(row,'button','Remove');
    remove.setAttribute('aria-label','Remove '+label(item));
    remove.onclick=()=>store(saved.filter((_,i)=>i!==index));
  });
}
byId('watch').onclick=()=>{
  const item=prop();
  if (!item) return;
  const existing=saved.findIndex(row=>row.player===item.player && row.metric===item.metric && row.side===item.side && row.line===item.line);
  const next=existing<0?[item,...saved]:saved.map((row,i)=>i===existing?item:row);
  if (store(next)) notice.textContent='Prop saved to watchlist.';
};
byId('propForm').onsubmit=event=>{
  event.preventDefault();
  const item=prop();
  if (item) location.href='ledger.html?'+new URLSearchParams({league:'NBA',matchup:item.name,pick:label(item),odds:item.odds});
};
team.onchange=()=>loadRoster();
player.onchange=loadGames;
for (const field of [metric,side,line,odds]) field.oninput=render;
options(team,'Select a team',teams);
options(player,'Select a player',[]);
renderWatch();
