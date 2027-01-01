const approvedLeagues = new Set(['NBA','NFL','NHL','MLB','WNBA']);
const books = {draftkings:'DraftKings',fanduel:'FanDuel',betmgm:'BetMGM',caesars:'Caesars',
  betrivers:'BetRivers',fanatics:'Fanatics',bet365:'bet365',pinnacle:'Pinnacle'};
const json = (payload,status=200) => Response.json(payload,{status,headers:{'Cache-Control':'no-store'}});
const cached = new Map();
const pending = new Map();

function scheduleGame(game) {
  return {id:game.eventID,name:[game.teams?.away?.names?.long,game.teams?.home?.names?.long].filter(Boolean).join(' @ ') || game.info?.title || 'Event',
    date:game.status?.startsAt,status:game.status?.displayLong};
}
function bookQuotes(game) {
  const quotes = [];
  for (const market of Object.values(game.odds ?? {})) {
    if (market.cancelled || market.ended) continue;
    const kind = market.playerID ? 'Player props' : market.periodID !== 'game' ? 'Periods' :
      ({ml:'Moneyline',sp:'Spread',ou:'Total'})[market.betTypeID] ?? 'Other markets';
    const side = market.sideID;
    const team = game.teams?.[side]?.names?.long;
    const label = [market.marketName ?? 'Market',team ?? side].filter(Boolean).join(' · ');
    for (const [id,book] of Object.entries(market.byBookmaker ?? {})) {
      for (const entry of [book,...(Array.isArray(book.altLines) ? book.altLines : Object.values(book.altLines ?? {}))]) {
        if (!entry || (entry.available ?? book.available)!==true || !/^[+-]?\d+$/.test(entry.odds) || Math.abs(Number(entry.odds))<100) continue;
        const line = entry.spread ?? entry.overUnder ?? null;
        const price = Number(entry.odds);
        quotes.push({group:market.oddID,kind,label,line,price,book:books[id] ?? id,at:entry.lastUpdatedAt ?? book.lastUpdatedAt});
      }
    }
  }
  return quotes;
}
async function callOdds(params,key) {
  const url = new URL('https://api.sportsgameodds.com/v2/events/');
  url.search = params;
  const response = await fetch(url,{headers:{'x-api-key':key},signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw new Error('Odds feed unavailable');
  const data = await response.json();
  if (!data.success || !Array.isArray(data.data)) throw new Error('Unexpected odds feed response');
  return data;
}
async function oddsRoute(url,env) {
  if (!env.SPORTS_GAME_ODDS_API_KEY) return json({configured:false});
  const league = url.searchParams.get('league');
  const event = url.searchParams.get('event');
  if (!approvedLeagues.has(league) || (event && !/^[A-Za-z0-9_-]{1,80}$/.test(event))) return json({error:'Invalid league or event.'},400);
  const key = league+':'+(event??'');
  const entry = cached.get(key);
  if (entry && entry.expires>Date.now()) return json(entry.payload);
  if (!pending.has(key)) {
    const params = new URLSearchParams(event
      ? {eventID:event,includeAltLines:'true'}
      : {leagueID:league,oddsAvailable:'true',type:'match',oddID:'points-home-game-ml-home',limit:'30'});
    const work = callOdds(params,env.SPORTS_GAME_ODDS_API_KEY).then(({data,nextCursor})=>{
      const payload = event
        ? {configured:true,games:data.filter(game=>game.leagueID===league).map(game=>({...scheduleGame(game),quotes:bookQuotes(game)}))}
        : {configured:true,games:data.map(scheduleGame),limited:Boolean(nextCursor)};
      if (cached.size>=100) cached.delete(cached.keys().next().value);
      cached.set(key,{expires:Date.now()+30000,payload});
      return payload;
    }).finally(()=>pending.delete(key));
    pending.set(key,work);
  }
  try {return json(await pending.get(key));}
  catch {return json({configured:true,error:'The multi-book feed is unavailable.'},502);}
}
export default {
  async fetch(request,env) {
    const url = new URL(request.url);
    if (request.method!=='GET' && request.method!=='HEAD') return new Response('Method not allowed',{status:405});
    if (url.pathname==='/api/markets') return oddsRoute(url,env);
    const path = url.pathname==='/' ? '/index.html' : url.pathname;
    if (!Object.hasOwn(assets,path)) return new Response('Not found',{status:404});
    return new Response(request.method==='HEAD'?null:assets[path],{headers:{
      'Content-Type':path.endsWith('.js')?'text/javascript;charset=utf-8':'text/html;charset=utf-8',
      'X-Content-Type-Options':'nosniff','Cache-Control':'no-cache'
    }});
  }
};
