const el = id => document.getElementById(id);
const leagues = {NBA:'basketball/nba',NFL:'football/nfl',MLB:'baseball/mlb',NHL:'hockey/nhl',WNBA:'basketball/wnba','College football':'football/college-football',
  'Men’s college basketball':'basketball/mens-college-basketball','Women’s college basketball':'basketball/womens-college-basketball',
  'Premier League':'soccer/eng.1','Champions League':'soccer/uefa.champions',MLS:'soccer/usa.1',UFC:'mma/ufc' };
const timeZone = 'America/Los_Angeles';
const dateFormat = new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'});
const clock = new Intl.DateTimeFormat('en-US',{timeZone,hour:'numeric',minute:'2-digit'});
const official = {
  NBA:['NBA official injury reports','https://official.nba.com/'],
  NFL:['NFL injury reports','https://www.nfl.com/injuries/'],
  MLB:['MLB starting lineups','https://www.mlb.com/starting-lineups'],
  NHL:['NHL projected lineups','https://www.nhl.com/news/topic/game-previews/']
};
let slate, matchup, selected, scoreboard;
const expandedHistory = new Set();
const heading = (label, parent) => add(parent,'h3',label);
function add(parent,tag,value,css) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  if (css) node.className = css;
  parent.append(node);
  return node;
}
function external(parent,title,url) {
  if (typeof url !== 'string' || !url.startsWith('https://')) return;
  const a = add(parent,'a',title);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
}
function panel(parent,label) {
  const section = add(parent,'section',undefined,'panel');
  heading(label,section);
  return section;
}
async function fetchFeed(league,resource,signal) {
  const response = await fetch('https://site.api.espn.com/apis/site/v2/sports/' + leagues[league] + '/' + resource,
    {signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),cache:'no-store'});
  if (!response.ok) throw new Error('ESPN feed unavailable');
  return response.json();
}
function competition(event) {return event.competitions?.[0] ?? {};}
function teamName(team) {return team.team?.shortDisplayName ?? team.team?.displayName ?? 'Team';}
function gameStatus(event) {return event.status ?? competition(event).status ?? {};}
function status(event) {
  const {type,displayClock} = gameStatus(event);
  if (type?.state==='pre') {
    const start = Date.parse(event.date);
    return Number.isFinite(start) ? clock.format(new Date(start))+' PT' : type.shortDetail ?? 'Scheduled';
  }
  const detail = type?.shortDetail ?? type?.detail ?? type?.description;
  return detail || (type?.state==='in' ? displayClock || 'In progress' : 'Status unavailable');
}
function scoreRows(event) {
  const liveOrFinal = ['in','post'].includes(gameStatus(event).type?.state);
  const teams = [...(competition(event).competitors ?? [])].sort((a,b)=>
    Number(a.homeAway==='home')-Number(b.homeAway==='home'));
  return teams.map(team=>{
    const value = typeof team.score==='object' ? team.score?.displayValue ?? team.score?.value : team.score;
    const name = team.team?.shortDisplayName ?? team.team?.displayName ?? team.athlete?.displayName ?? team.athlete?.fullName;
    return {name,value:liveOrFinal && value!=null && value!=='' ? String(value) : null};
  }).filter(team=>team.name);
}
function renderScore(root,event,league,featured=false) {
  const top = add(root,'span',undefined,'score-top');
  add(top,'span',league);
  const live = gameStatus(event).type?.state==='in';
  add(top,'span',(live ? 'LIVE · ' : '')+status(event),live?'score-live':'');
  const teams = scoreRows(event);
  if (!teams.length) add(root,'strong',event.shortName ?? event.name ?? 'Event');
  for (const team of teams) {
    const line = add(root,'span',undefined,featured?'score-row score-feature':'score-row');
    add(line,'span',team.name);
    if (team.value!==null) add(line,'strong',team.value,'score-value');
  }
}
function market(event,summary,root) {
  const box = panel(root,'Market & matchup signals');
  const game = competition(event);
  const odds = game.odds?.[0] ?? summary?.pickcenter?.[0];
  const price = odds?.details;
  add(box,'p',[price,odds?.overUnder != null ? 'Total ' + odds.overUnder : null].filter(Boolean).join(' · ') || 'Lines unavailable','market');
  const provider = odds?.provider?.displayName ?? odds?.provider?.name;
  if (provider) add(box,'p',provider + (event.status?.type?.state === 'pre' ? ' via ESPN' : ' · ESPN listed line'));
  const teams = [game.competitors?.find(t=>t.homeAway==='away'),game.competitors?.find(t=>t.homeAway==='home')].filter(Boolean);
  const read = add(box,'ul');
  for (const team of teams) {
    const record = team.records?.find(r=>r.type==='total')?.summary;
    const split = team.records?.find(r=>r.type===(team.homeAway==='home'?'home':'road'))?.summary;
    const moneyline = odds?.moneyline?.[team.homeAway]?.close?.odds;
    const numeric = Number(moneyline);
    const implied = numeric > 0 ? 10000 / (100 + numeric) : 100 * -numeric / (100 - numeric);
    const line = Number.isFinite(numeric) && Math.abs(numeric) >= 100
      ? 'ML ' + moneyline + ' (' + implied.toFixed(1) + '% break-even)' : null;
    add(read,'li',[teamName(team),record,split ? split + ' ' + team.homeAway : null,line].filter(Boolean).join(' · '));
  }
  const prediction = summary?.predictor;
  if (event.status?.type?.state === 'pre' && prediction?.homeTeam?.gameProjection != null && teams.length === 2) {
    const projection = Number(prediction.homeTeam.gameProjection);
    if (Number.isFinite(projection)) add(box,'p','ESPN win projection · ' + teamName(teams[1]) + ' ' +
      projection.toFixed(1) + '% · ' + teamName(teams[0]) + ' ' + (100-projection).toFixed(1) + '%');
  }
  if (event.status?.type?.state === 'pre') add(box,'p','Spread: compare home and road records with recent scores. Total: check recent scoring and whose availability is uncertain. Moneyline: compare the price with the matchup projection when available.');
  return teams;
}
function renderForm(root,teams,summary,pending) {
  const section = panel(root,'Recent form');
  const groups = summary?.lastFiveGames;
  if (!Array.isArray(groups) || !groups.some(group=>group.events?.length)) {
    add(section,'p',pending ? 'Loading recent results…' : 'Recent results unavailable for this matchup.');
    return;
  }
  const grid = add(section,'div',undefined,'split');
  for (const team of teams) {
    const column = add(grid,'div');
    add(column,'strong',teamName(team));
    const group = groups.find(g=>String(g.team?.id ?? g.teamId)===String(team.id));
    const games = group?.events?.slice(0,5) ?? [];
    if (!games.length) {add(column,'p','No recent results returned.');continue;}
    const list = add(column,'ul');
    for (const game of games) {
      const opponent = game.opponent?.abbreviation ?? game.opponent?.displayName ?? game.opponent?.name;
      const score = typeof game.score === 'string' ? game.score : null;
      add(list,'li',[game.gameResult,opponent,score].filter(Boolean).join(' · ') || 'Result unavailable');
    }
  }
}
function renderInjuries(root,teams,summary,injuryFeed,pending,league) {
  const section = panel(root,'Player availability');
  if (official[league]) external(section,...official[league]);
  const grid = add(section,'div',undefined,'split');
  for (const team of teams) {
    const column = add(grid,'div');
    add(column,'strong',teamName(team));
    const find = groups => Array.isArray(groups) && groups.find(g=>String(g.team?.id ?? g.id)===String(team.id));
    const notes = find(summary?.injuries)?.injuries ?? find(injuryFeed?.injuries)?.injuries ?? [];
    if (!notes.length) {
      add(column,'p',pending ? 'Loading player reports…' :
        injuryFeed || summary ? 'No player reports returned. Check the lineup source for confirmation.' : 'Player reports unavailable.');
      continue;
    }
    const list = add(column,'ul');
    for (const item of notes) {
      const row = add(list,'li');
      add(row,'strong',(item.athlete?.displayName ?? item.athlete?.fullName ?? 'Player') + ' · ' + (item.status ?? 'Status unavailable'));
      const note = item.shortComment || item.longComment || item.details?.detail;
      if (note) add(row,'div',note,'sub');
    }
  }
}
function renderMovement(root,event,league,summary,injuries,teams,observe) {
  const key = league + ':' + event.id;
  if (observe) {
    const odds = oddsSnapshot(competition(event),summary);
    const players = playerSnapshot(injuries?.injuries,summary?.injuries,teams);
    if (odds.length) recordMovement(key,'odds',odds);
    if (players) recordMovement(key,'players',[{reported:players}]);
  }
  const history = readMovement()[key] ?? {};
  const section = panel(root,'Pregame changes');
  add(section,'p','Snapshots recorded while this game is open in your browser. Times show when the app saw each update.');
  const timestamp = new Intl.DateTimeFormat('en-US',{timeZone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  for (const [kind,title] of [['odds','Odds changes'],['players','Player status changes']]) {
    const entries = history[kind] ?? [];
    const item = add(section,'details');
    item.style.marginTop = '12px';
    const sectionKey = key+':'+kind;
    item.open = expandedHistory.has(sectionKey);
    item.ontoggle = () => {
      if (item.open) expandedHistory.add(sectionKey);
      else expandedHistory.delete(sectionKey);
    };
    add(item,'summary',title+' ('+entries.length+')');
    if (!entries.length) {add(item,'p','No snapshots recorded yet.');continue;}
    const list = add(item,'ul');
    for (const [i,entry] of entries.entries()) {
      let text;
      if (kind==='odds') text=entry.state.join(' | ');
      else {
        const previous = new Map(entries[i+1]?.state[0].reported ?? []);
        const current = new Map(entry.state[0].reported);
        const changes = [...current].filter(([name,status])=>previous.get(name)!==status)
          .map(([name,status])=>name+' · '+status);
        for (const name of previous.keys()) if (!current.has(name)) changes.push(name+' · report no longer listed');
        text=changes.join(' | ') || 'No player reports listed';
      }
      add(list,'li',timestamp.format(new Date(entry.at))+' PT · '+text);
    }
  }
}
function renderMatch(event,league,summary,injuries,pending) {
  const root = el('detail');
  root.replaceChildren();
  const game = panel(root,event.shortName ?? event.name ?? 'Matchup');
  renderScore(game,event,league,true);
  if (competition(event).venue?.fullName) add(game,'p',competition(event).venue.fullName);
  const link = event.links?.find(l=>l.rel?.includes('summary')) ?? event.links?.[0];
  external(game,'ESPN game page',link?.href);
  const log = add(game,'a','Log a bet on this game','sub');
  log.href = 'ledger.html?' + new URLSearchParams({league,matchup:event.shortName ?? event.name ?? ''});
  log.style.color = 'var(--lime)';
  const teams = market(event,summary,root);
  renderInjuries(root,teams,summary,injuries,pending,league);
  renderForm(root,teams,summary,pending);
  const today = el('date').value === dateFormat.format(new Date());
  renderMovement(root,event,league,summary,injuries,teams,!pending && today && Date.now() < Date.parse(event.date) && event.status?.type?.state==='pre');
  if (summary?.leaders?.length) {
    const section = panel(root,'Team stat leaders');
    for (const group of summary.leaders) {
      const lines = (group.leaders ?? []).flatMap(category=>{
        const lead = category.leaders?.[0];
        const name = lead?.athlete?.displayName ?? lead?.athlete?.fullName;
        return name ? [[category.displayName ?? category.name,name,lead.displayValue].filter(Boolean).join(' · ')] : [];
      });
      if (lines.length) {
        add(section,'strong',group.team?.displayName ?? group.team?.abbreviation ?? 'Team');
        const list = add(section,'ul');
        for (const line of lines) add(list,'li',line);
      }
    }
    if (!section.querySelector('li')) section.remove();
  }
}
async function openMatch(entry,board,keepDetails=false) {
  const {event,league,key} = entry;
  const changed = selected!==key;
  matchup?.abort();
  matchup = new AbortController();
  const {signal} = matchup;
  selected = key;
  for (const button of board.buttons.values()) button.setAttribute('aria-pressed',String(button.dataset.game===key));
  if (changed || !keepDetails) renderMatch(event,league,null,null,true);
  if (changed || !keepDetails) loadNews(league,board.controller.signal);
  if (!board.injuries.has(league) && board.date===dateFormat.format(new Date()) && (official[league] || league==='WNBA')) {
    board.injuries.set(league,fetchFeed(league,'injuries',board.controller.signal).catch(()=>null));
  }
  const [summary,report] = await Promise.allSettled([
    fetchFeed(league,'summary?event='+encodeURIComponent(event.id),signal),board.injuries.get(league)
  ]);
  if (!signal.aborted) renderMatch(event,league,summary.value,report.value,false);
}
function renderBoard(board,refresh=false) {
  const root = el('games');
  const liveOnly = el('liveOnly').getAttribute('aria-pressed')==='true';
  const entries = [...board.feeds].flatMap(([league,events])=>events.map(event=>({event,league,key:league+':'+event.id})));
  const isLive = item => gameStatus(item.event).type?.state==='in';
  const list = entries.filter(item=>!liveOnly || isLive(item)).sort((a,b)=>
    Number(isLive(b))-Number(isLive(a)) || (Date.parse(a.event.date)||0)-(Date.parse(b.event.date)||0));
  const failures = board.failed ? ' · '+board.failed+' feeds unavailable' : '';
  const updated = board.updated ? ' · Checked '+clock.format(new Date(board.updated))+' PT' : '';
  if (board.updated) el('feedStatus').textContent =
    entries.filter(isLive).length+' live · '+entries.length+' games and events'+updated+failures;
  if (!list.length) {
    matchup?.abort();
    board.buttons.clear();
    root.replaceChildren();
    add(root,'p',liveOnly?'No games live right now.':'No games or events listed.');
    el('detail').replaceChildren();
    return;
  }
  for (const [index,entry] of list.entries()) {
    let button = board.buttons.get(entry.key);
    if (!button) {
      button = add(root,'button',undefined,'game');
      button.type = 'button';
      button.dataset.game = entry.key;
      board.buttons.set(entry.key,button);
    }
    if (root.children[index]!==button) root.insertBefore(button,root.children[index] ?? null);
    button.replaceChildren();
    renderScore(button,entry.event,entry.league);
    button.onclick = ()=>openMatch(entry,board);
  }
  const visible = new Set(list.map(entry=>entry.key));
  for (const [key,button] of board.buttons) if (!visible.has(key)) {
    button.remove();
    board.buttons.delete(key);
  }
  while (root.children.length>list.length) root.lastElementChild.remove();
  const entry = list.find(entry=>entry.key===selected) ?? list[0];
  openMatch(entry,board,refresh && entry.key===selected && Boolean(el('detail').firstElementChild));
}
async function load(refresh=false) {
  const league = el('league').value;
  const date = el('date').value;
  if (!date) return;
  if (!refresh || scoreboard?.league!==league || scoreboard?.date!==date) {
    slate?.abort();
    matchup?.abort();
    slate = new AbortController();
    scoreboard = {league,date,controller:slate,feeds:new Map(),injuries:new Map(),buttons:new Map()};
    el('games').replaceChildren();
    el('detail').replaceChildren();
    el('headlines').replaceChildren();
    el('feedStatus').textContent = 'Loading '+league+' scores…';
  }
  const board = scoreboard;
  if (board.loading) return;
  board.loading = true;
  const {signal} = board.controller;
  try {
    const scope = league==='All sports' ? Object.keys(leagues) : [league];
    const query = 'scoreboard?limit=100&dates='+date.replaceAll('-','');
    const reports = await Promise.allSettled(scope.map(name=>fetchFeed(name,query,signal)));
    if (signal.aborted) return;
    board.failed = reports.filter(report=>report.status==='rejected' || !Array.isArray(report.value?.events)).length;
    reports.forEach((report,i)=>{
      if (Array.isArray(report.value?.events)) board.feeds.set(scope[i],report.value.events);
    });
    if (board.failed===scope.length) {
      el('feedStatus').textContent = board.updated
        ? 'Score refresh failed · Showing last update from '+clock.format(new Date(board.updated))+' PT'
        : 'ESPN’s score feeds could not be loaded. Use Refresh to try again.';
      return;
    }
    board.updated = Date.now();
    board.injuries.clear();
    renderBoard(board,refresh);
  } finally {
    board.loading = false;
  }
}
let newsRequest;
function loadNews(league,slateSignal) {
  newsRequest?.abort();
  newsRequest = new AbortController();
  const signal = AbortSignal.any([slateSignal,newsRequest.signal]);
  const news = el('headlines');
  news.replaceChildren();
  heading(league + ' headlines',news);
  fetchFeed(league,'news?limit=7',signal).then(feed=>{
    if (signal.aborted) return;
    const list = add(news,'ul');
    for (const article of feed.articles ?? []) {
      const row = add(list,'li');
      const href = article.links?.web?.href;
      if (href?.startsWith('https://')) external(row,article.headline,href);
      else row.textContent = article.headline;
      if (article.published && !Number.isNaN(Date.parse(article.published))) add(row,'small',' · ' + dateFormat.format(new Date(article.published)));
    }
    if (!list.children.length) add(news,'p','No headlines returned.');
  }).catch(()=>{if (!signal.aborted) add(news,'p','Headlines unavailable.');});
}
el('date').value = dateFormat.format(new Date());
el('today').onclick = ()=>{el('date').value=dateFormat.format(new Date());load();};
el('date').onchange = el('league').onchange = ()=>load();
el('refresh').onclick = ()=>load(true);
el('liveOnly').onclick = ()=>{
  const button = el('liveOnly');
  button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));
  if (scoreboard?.updated) renderBoard(scoreboard);
};
function resumeScores() {
  if (el('auto').checked && !document.hidden && el('date').value===dateFormat.format(new Date())) load(true);
}
document.addEventListener('visibilitychange',()=>{
  if (Date.now()-(scoreboard?.updated ?? 0)>=30000) resumeScores();
});
setInterval(resumeScores,30000);
load();
