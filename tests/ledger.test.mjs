import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

const context = vm.createContext({crypto});
for (const file of ['ledger-core.js','closing.js'])
  vm.runInContext(await readFile(new URL('../web/' + file,import.meta.url),'utf8'),context);
const {winProfit,net,summarize,validOdds,readLedger,toCSV,planImport,compareClose} = context;
const plain = value => JSON.parse(JSON.stringify(value));
let next = 0;
const bet = (extra = {}) => ({id:'bet-' + ++next,pick:'Lakers +4.5',matchup:'LAL @ BOS',sport:'NBA',book:'DraftKings',
  date:'2027-01-01',type:'Straight',stake:100,odds:-110,status:'Pending',cash:null,close:null,...extra});

test('win profit for common prices',()=>{
  for (const [stake,odds,profit] of [[100,-110,90.91],[110,-110,100],[50,150,75],[100,100,100],[100,-100,100],[25,-105,23.81]])
    assert.equal(winProfit(stake,odds),profit);
});
test('half-cents round up',()=>{
  for (const [stake,odds,profit] of [[14.5,113,16.39],[1206.5,113,1363.35],[12.75,114,14.54],[1,-160,.63]])
    assert.equal(winProfit(stake,odds),profit);
  assert.equal(winProfit(100000000,1000000),1000000000000);
});
test('net for every result',()=>{
  const nets = {Won:90.91,Lost:-100,Push:0,Void:0,Pending:0};
  for (const [status,value] of Object.entries(nets)) assert.equal(net(bet({status})),value);
  assert.equal(net(bet({status:'Cash out',cash:70})),-30);
  assert.equal(net(bet({status:'Cash out',cash:0})),-100);
});
test('summary and ROI leave out pushes, voids and pending bets',()=>{
  const bets = [bet({stake:110,status:'Won'}),bet({stake:50,odds:264,status:'Lost'}),bet({stake:25,status:'Push'}),
    bet({stake:10,status:'Void'}),bet({stake:40,odds:200,status:'Cash out',cash:55}),bet({stake:30})];
  assert.deepEqual(plain(summarize({starting:1000,bets})),{profit:65,risk:30,settled:200,roi:32.5,bank:1035,wins:1,losses:1});
  assert.equal(summarize({starting:null,bets:[bet({status:'Push'})]}).roi,null);
});
test('odds validation',()=>{
  for (const value of ['-110','+150','100',' -100 ',150]) assert.ok(validOdds(value),String(value));
  for (const value of ['99','-50','0','1.91','EVEN','',null,1000001]) assert.ok(!validOdds(value),String(value));
});
test('closing line comparison',()=>{
  assert.equal(compareClose(bet({close:{market:'Moneyline',odds:-130}})).price,4.14);
  const total = side => compareClose(bet({close:{market:'Total / Prop',side,odds:-110,taken:220,line:222}})).points;
  assert.deepEqual([total('Over'),total('Under')],[2,-2]);
});
test('damaged saved data is reported and readable bets are kept',()=>{
  assert.equal(readLedger(null).damaged,false);
  for (const raw of ['{bad','{}','null','[]','{"starting":5,"bets":{}}']) assert.equal(readLedger(raw).damaged,true,raw);
  const good = bet();
  const result = readLedger(JSON.stringify({starting:500,bets:[good,{pick:'broken'},null]}));
  assert.equal(result.damaged,true);
  assert.equal(result.data.starting,500);
  assert.deepEqual(plain(result.data.bets),[good]);
});
test('bets saved before the game field existed still load',()=>{
  const {matchup,...old} = bet();
  const result = readLedger(JSON.stringify({starting:null,bets:[old]}));
  assert.equal(result.damaged,false);
  assert.equal(result.data.bets[0].matchup,'');
});
const awkward = [bet({pick:'+4.5 "Lakers", first half',status:'Won'}),bet({pick:"'=SUM(1)",status:'Cash out',cash:0}),
  bet({close:{market:'Total / Prop',odds:-115,taken:220,line:222,side:'Under'}}),bet({type:'Parlay',odds:264,status:'Lost'})];
test('CSV export and import round trip',()=>{
  const plan = planImport(toCSV(awkward),[]);
  assert.deepEqual(plain(plan.added),plain(awkward));
  assert.equal(plan.skipped.length,0);
});
test('importing twice adds nothing, even after a bet is settled',()=>{
  const file = toCSV(awkward);
  const settled = awkward.map(item=>({...item,status:'Won'}));
  assert.equal(planImport(file,settled).added.length,0);
  assert.equal(planImport(file,settled.map(item=>({...item,id:'other-' + item.id}))).added.length,0);
});
test('identical bets in one file are both kept',()=>{
  const twins = [bet(),bet()];
  assert.equal(planImport(toCSV(twins),[]).added.length,2);
  assert.equal(planImport(toCSV(twins),[twins[0]]).added.length,1);
});
test('older exports and spreadsheet edits import',()=>{
  const header = 'Date,Pick,Sport,Sportsbook,Type,Stake USD,American odds,Result,Cash-out payout USD,Net USD,Closing market,Taken line,Closing line,Closing American odds';
  const plan = planImport('\uFEFF' + header + '\n1/2/2027,Under 224.5,NBA,DK,Straight,"$1,250.00",+150,Won,,1875,Total / Prop,224.5,222,-110\n2027-02-30,Bad date,,,Straight,5,-110,Won\n2027-01-01,Bad odds,,,Straight,5,-50,Won\n\n',[]);
  assert.equal(plan.added.length,1);
  const [added] = plan.added;
  assert.deepEqual([added.date,added.stake,added.odds,added.close.side],['2027-01-02',1250,150,'Under']);
  assert.deepEqual(plain(plan.skipped),[{row:3,problem:'invalid date'},{row:4,problem:'invalid odds'}]);
});
test('files that are not ledger exports are refused',()=>{
  assert.throws(()=>planImport('a,b\n1,2',[]),/Missing column/);
  assert.throws(()=>planImport('"Date',[]),/incomplete/);
});
