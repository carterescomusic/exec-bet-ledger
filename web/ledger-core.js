// Bet math, saved-data checks and CSV handling. No page access, so tests can load it directly.
const betStatuses = ['Pending','Won','Lost','Push','Void','Cash out'];
const closeMarkets = ['Moneyline','Spread','Total / Prop'];
const toCents = dollars => Math.round((dollars + Number.EPSILON) * 100);

function validOdds(value) {
  const text = String(value ?? '').trim();
  return /^[+-]?\d+$/.test(text) && Math.abs(Number(text)) >= 100 && Math.abs(Number(text)) <= 1000000;
}
// Whole-number arithmetic, so exact half-cents always round up.
function winProfit(stake,odds) {
  const top = BigInt(toCents(stake)) * BigInt(odds > 0 ? odds : 100);
  const bottom = BigInt(odds > 0 ? 100 : -odds);
  return Number((2n * top + bottom) / (2n * bottom)) / 100;
}
function net(bet) {
  switch (bet.status) {
    case 'Won': return winProfit(bet.stake,bet.odds);
    case 'Lost': return -bet.stake;
    case 'Cash out': return (toCents(bet.cash) - toCents(bet.stake)) / 100;
    default: return 0;
  }
}
function summarize(ledger) {
  const total = (statuses,amount) => ledger.bets.reduce((sum,bet)=>
    statuses.includes(bet.status) ? sum + toCents(amount(bet)) : sum,0) / 100;
  const profit = ledger.bets.reduce((sum,bet)=>sum + Math.round(net(bet) * 100),0) / 100;
  const risk = total(['Pending'],bet=>bet.stake);
  // ROI leaves out pushes and voids (stake returned) and pending bets.
  const settled = total(['Won','Lost','Cash out'],bet=>bet.stake);
  return {
    profit,risk,settled,
    roi:settled ? 100 * profit / settled : null,
    bank:ledger.starting === null ? null : (toCents(ledger.starting) + Math.round(profit * 100) - toCents(risk)) / 100,
    wins:ledger.bets.filter(bet=>bet.status === 'Won').length,
    losses:ledger.bets.filter(bet=>bet.status === 'Lost').length
  };
}

function validDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(text + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0,10) === text;
}
function betProblem(bet) {
  if (!bet || typeof bet !== 'object') return 'not a bet';
  if (typeof bet.pick !== 'string' || !bet.pick.trim()) return 'missing pick';
  if (typeof bet.date !== 'string' || !validDate(bet.date)) return 'invalid date';
  if (!Number.isFinite(bet.stake) || bet.stake < .01 || bet.stake > 100000000) return 'invalid stake';
  if (typeof bet.odds !== 'number' || !validOdds(bet.odds)) return 'invalid odds';
  if (!betStatuses.includes(bet.status)) return 'unknown result';
  if (bet.status === 'Cash out' && (!Number.isFinite(bet.cash) || bet.cash < 0)) return 'missing cash-out payout';
  return null;
}
// Returns every readable bet, and damaged:true if anything could not be read.
function readLedger(raw) {
  const empty = {starting:null,bets:[]};
  if (raw === null) return {data:empty,damaged:false};
  let saved;
  try { saved = JSON.parse(raw); } catch { return {data:empty,damaged:true}; }
  if (!saved || typeof saved !== 'object') return {data:empty,damaged:true};
  const list = Array.isArray(saved.bets) ? saved.bets : [];
  const text = value => typeof value === 'string' ? value : '';
  const bets = list.filter(bet=>!betProblem(bet)).map(bet=>({...bet,
    id:bet.id || crypto.randomUUID(),sport:text(bet.sport),book:text(bet.book),
    type:text(bet.type) || 'Straight',matchup:text(bet.matchup)}));
  const startingOk = saved.starting === null || Number.isFinite(saved.starting);
  return {data:{...saved,starting:startingOk ? saved.starting : null,bets},
    damaged:!Array.isArray(saved.bets) || bets.length !== list.length || !startingOk};
}

const csvColumns = [
  ['Date',bet=>bet.date],['Pick',bet=>bet.pick],['Game',bet=>bet.matchup],['Sport',bet=>bet.sport],
  ['Sportsbook',bet=>bet.book],['Type',bet=>bet.type],['Stake USD',bet=>bet.stake],['American odds',bet=>bet.odds],
  ['Result',bet=>bet.status],['Cash-out payout USD',bet=>bet.cash],
  ['Net USD',bet=>bet.status === 'Pending' ? '' : net(bet)],['Closing market',bet=>bet.close?.market],
  ['Taken line',bet=>bet.close?.taken],['Closing line',bet=>bet.close?.line],
  ['Closing American odds',bet=>bet.close?.odds],
  ['Closing side',bet=>bet.close?.market === 'Total / Prop' ? bet.close.side : ''],['Bet ID',bet=>bet.id]
];
function toCSV(bets) {
  // A leading apostrophe stops spreadsheets from running text as a formula.
  const cell = value => '"' + String(typeof value === 'string' && /^'*\s*[=+@-]/.test(value) ? "'" + value : value ?? '').replaceAll('"','""') + '"';
  return [csvColumns.map(([name])=>name),...bets.map(bet=>csvColumns.map(([,read])=>read(bet)))]
    .map(row=>row.map(cell).join(',')).join('\r\n');
}
function parseCSV(text) {
  const rows = [];
  let row = [], value = '', quoted = false;
  const source = text.replace(/^\uFEFF/,'');
  for (let i = 0;i < source.length;i++) {
    const char = source[i];
    if (quoted) {
      if (char !== '"') value += char;
      else if (source[i+1] === '"') {value += '"';i++;}
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ',') {row.push(value);value = '';}
    else if (char === '\n') {row.push(value);rows.push(row);row = [];value = '';}
    else if (char !== '\r') value += char;
  }
  if (quoted) throw new Error('This CSV file is incomplete.');
  if (value || row.length) {row.push(value);rows.push(row);}
  return rows;
}
function csvDate(text) {
  const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return us ? us[3] + '-' + us[1].padStart(2,'0') + '-' + us[2].padStart(2,'0') : text;
}
// Compares a CSV with the current bets. Nothing is changed here.
function planImport(text,current) {
  const [header = [],...rows] = parseCSV(text);
  const names = header.map(name=>name.trim());
  for (const name of ['Date','Pick','Stake USD','American odds','Result'])
    if (!names.includes(name)) throw new Error('This is not an Exec Bet Ledger export. Missing column: ' + name + '.');
  const parsed = [], skipped = [];
  rows.forEach((row,index)=>{
    if (row.every(value=>!value.trim())) return;
    const read = name => (row[names.indexOf(name)] ?? '').replace(/^'(?='*\s*[=+@-])/,'').trim();
    const number = name => {
      const value = read(name).replace(/[$,]/g,'');
      return value === '' ? null : Number(value);
    };
    const status = read('Result');
    const bet = {id:read('Bet ID') || null,pick:read('Pick').slice(0,250),matchup:read('Game').slice(0,120),
      sport:read('Sport').slice(0,48),book:read('Sportsbook').slice(0,48),date:csvDate(read('Date')),
      type:read('Type') === 'Parlay' ? 'Parlay' : 'Straight',stake:number('Stake USD'),odds:number('American odds'),
      status,cash:status === 'Cash out' ? number('Cash-out payout USD') : null,close:null};
    const problem = betProblem(bet);
    if (problem) {skipped.push({row:index + 2,problem});return;}
    const market = read('Closing market'), closeOdds = number('Closing American odds');
    if (closeMarkets.includes(market) && validOdds(closeOdds)) {
      const taken = number('Taken line'), line = number('Closing line');
      // Older exports have no side column, so fall back to the pick's own wording.
      const words = bet.pick.match(/\b(over|under)\b/gi) ?? [];
      const side = ['Over','Under'].includes(read('Closing side')) ? read('Closing side')
        : words.length === 1 ? words[0][0].toUpperCase() + words[0].slice(1).toLowerCase() : null;
      const linesOk = Number.isFinite(taken) && Number.isFinite(line);
      if (market === 'Moneyline') bet.close = {market,odds:closeOdds,taken:null,line:null,side:'Over'};
      else if (linesOk && (market === 'Spread' || side)) bet.close = {market,odds:closeOdds,taken,line,side:side ?? 'Over'};
    }
    parsed.push(bet);
  });
  // Match by ID first, then by the bet itself, so importing twice adds nothing.
  const unmatched = new Map(current.map(bet=>[bet.id,bet]));
  const fresh = parsed.filter(bet=>!(bet.id && unmatched.delete(bet.id)));
  const signature = bet => JSON.stringify([bet.date,bet.pick.trim(),bet.sport.trim(),bet.book.trim(),bet.type,bet.stake,bet.odds]);
  const left = new Map();
  for (const bet of unmatched.values()) left.set(signature(bet),(left.get(signature(bet)) ?? 0) + 1);
  const used = new Set(current.map(bet=>bet.id));
  const added = [];
  for (const bet of fresh) {
    const key = signature(bet), count = left.get(key) ?? 0;
    if (count) {left.set(key,count - 1);continue;}
    const id = bet.id && !used.has(bet.id) ? bet.id : crypto.randomUUID();
    used.add(id);
    added.push({...bet,id});
  }
  return {added,duplicates:parsed.length - added.length,skipped};
}
