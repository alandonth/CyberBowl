import {PLAY_ART_SCRIPT} from './play-art.js';

import {TEAM_PROFILES,POWERS,POWER_ICONS} from './team-powers.js';
const TEAMS = ['New York','Miami','Washington','Los Angeles','Dallas','Minnesota','Indianapolis','Cleveland','Chicago','San Francisco','Denver','Seattle'];
const PLAYS = ['Run Left','Run Right','Short Pass','Long Pass'];
const REACTIONS = {'😂':'Laugh','💪':'Flex','😰':'Worried','😑':'Unimpressed'};
// Rows are Defense; columns are Offense, matching the physical card alignment.
const MATRIX = [
  ['-5','5','red','yellow'],
  ['blue','-5','red','choice'],
  ['5','blue','x','yellow+white'],
  ['5','blue','red+white','x']
];
const DIE_TYPES={yac:'red',breakBlue:'blue',slipBlue:'blue',extraRed:'red',returnYellow:'yellow',fumbleWhite:'white',blockWhite:'white'};
const DICE = {blue:[0,3,5,5,10,10],red:[0,5,5,10,15,15],yellow:[0,20,20,25,30,30],white:['catch','catch','turn over','turn over','incomplete','incomplete']};
const MEMORY = new Map();
const json = (data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','access-control-allow-origin':'*'}});
const codegen=()=>Array.from({length:5},()=> 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random()*32)]).join('');
const cleanName=v=>String(v||'').trim().replace(/[<>]/g,'').slice(0,18)||'PLAYER';
const freshState=(creator)=>({code:'',phase:'lobby',version:1,createdAt:Date.now(),players:[{id:'p1',name:cleanName(creator),team:'',powers:[],ready:false},{id:'p2',name:'',team:'',powers:[],ready:false}],offense:0,quarter:1,score:[0,0],possession:0,down:1,spot:25,firstDown:35,offensePlay:null,defensePlay:null,picks:{},pickStartedAt:null,selectedPower:null,powerStartedAt:null,rolls:{},pendingDice:[],result:null,log:[],winner:null});
async function getRoom(env,code){
  if(env?.DB) { const row=await env.DB.prepare('SELECT state_json,version FROM matches WHERE code=?').bind(code).first(); if(!row)return null; const s=JSON.parse(row.state_json);s.version=row.version;return s; }
  return MEMORY.get(code)||null;
}
async function insertRoom(env,s){
  if(env?.DB){
    const result=await env.DB.prepare('INSERT INTO matches(code,state_json,version,updated_at) VALUES(?,?,?,?) ON CONFLICT(code) DO NOTHING').bind(s.code,JSON.stringify(s),s.version,Date.now()).run();
    return Boolean(result.meta?.changes);
  }
  if(MEMORY.has(s.code))return false;
  MEMORY.set(s.code,structuredClone(s));
  return true;
}
function kickoff(s){
  s.phase='playing';
  s.pickStartedAt=Date.now();
  const first=s.quarterOpeners[0];
  pushLog(s,`KICKOFF · ${s.players[first].team} opens Q1 and Q2. ${s.players[1-first].team} opens Q3 and Q4.`);
}
const TOSS_PAUSE_MS = 1800;
function flipCoin(s){
  const toss=s.coinToss;
  toss.face=Math.random()<0.5?'heads':'tails';
  toss.winner=toss.face===toss.call?1:0;
  pushLog(s,`COIN TOSS · ${s.players[toss.caller].name} called ${toss.call}. ${toss.face.toUpperCase()} · ${s.players[toss.winner].name} wins the toss.`);
}
function playMatchup(s){
  const offense=PLAYS.indexOf(s.offensePlay),defense=PLAYS.indexOf(s.defensePlay);
  return offense<0||defense<0?null:{offense,defense,cell:MATRIX[defense][offense]};
}
function fieldPosition(spot){
  if(spot<=0)return 'Own goal line';
  if(spot>=100)return 'Opponent goal line';
  if(spot===50)return 'Midfield';
  return spot<50?`Own ${spot}`:`Opponent ${100-spot}`;
}
function rollerFor(s,die){
  return ['fumbleWhite','blockWhite','returnYellow'].includes(die)||(die==='blue'&&s.selectedPower==='sack')?1-s.offense:s.offense;
}
function visibleState(s,player){
  const {pendingResolution,reactions=[],...state}=s;
  const noticeTime=s.powerEvent?Math.max(0,s.powerEvent.expiresAt-Date.now()):0;
  const powerEvent=noticeTime?{...s.powerEvent,remainingMs:noticeTime}:null;
  const readyRemainingMs=s.phase==='result'?Math.max(0,(s.readyUntil??Date.now()+READY_WINDOW_MS)-Date.now()):0;
  const playAnimation=s.playAnimation?{...s.playAnimation,elapsed:Math.max(0,Date.now()-s.playAnimation.startedAt)}:null;
  const offeredPowers=s.phase==='power'&&[0,1].includes(player)?powerOffers(s,player):[];
  const diceRollers=s.phase==='rolling'?Object.fromEntries(s.pendingDice.map(die=>[die,rollerFor(s,die)])):{};
  return {...state,gameVersion:s.gameVersion??s.version,reactions:reactions.filter(event=>Date.now()-event.at<4000),powerEvent,readyRemainingMs,playAnimation,diceRollers,fieldPosition:fieldPosition(s.spot),matchup:s.phase==='playing'||s.phase==='lobby'?null:s.matchup??playMatchup(s),offeredPowers,viewer:player,picks:s.phase==='playing'?{[player]:s.picks?.[player]}:s.picks,players:s.players.map((p,i)=>({...p,remainingPowers:p.powers.filter(id=>!p.used?.includes(id)).length,powers:i===player?p.powers:[],used:p.used||[]}))};
}
function pushLog(s,message){s.log.unshift({message,at:Date.now()});s.log=s.log.slice(0,14);}
function moveSpot(s,yards){
  const next=s.spot+yards;
  if(next>=100){s.score[s.offense]+=7;pushLog(s,`${s.players[s.offense].team} scores a touchdown · 7 points`);nextPossession(s);return 'TOUCHDOWN!';}
  if(next<=0){s.score[1-s.offense]+=2;pushLog(s,`${s.players[1-s.offense].team} scores a safety · 2 points`);nextPossession(s);return 'SAFETY!';}
  s.spot=Math.max(0,next);
  if(s.spot>=s.firstDown){s.down=1;s.firstDown=Math.min(100,s.spot+10);return 'FIRST DOWN!';}
  s.down++;
  if(s.down>4){pushLog(s,`Turnover on downs · ${s.players[s.offense].team} stopped at ${fieldPosition(s.spot)}`);nextPossession(s,{onDowns:true});return 'TURNOVER ON DOWNS';}
  return yards>0?`${yards} YARD GAIN!`:yards<0?`${Math.abs(yards)} YARD LOSS!`:'NO GAIN!';
}
function nextPossession(s,{nextSpot=25,onDowns=false,receiving=false}={}){
  const previousQuarter=s.quarter;
  if(s.possession===1){
    if(s.quarter===4){s.phase='over';s.winner=s.score[0]===s.score[1]?'TIE':s.score[0]>s.score[1]?0:1;pushLog(s,'FINAL WHISTLE');return;}
    s.possession=0;
    s.quarter++;
    if(s.quarter===3)s.players.forEach(p=>p.used=[]);
    const opener=s.quarterOpeners?.[s.quarter-1];
    if(opener!==undefined)s.offense=opener;
    else if(s.quarter===3||onDowns||receiving)s.offense=1-s.offense;
  }else{
    s.possession=1;
    s.offense=1-s.offense;
  }
  // The spot is measured from the offense's own goal line.
  if(previousQuarter===2&&s.quarter===3)nextSpot=25;
  else if(onDowns)nextSpot=100-s.spot;
  s.down=1;s.spot=Math.max(1,Math.min(99,nextSpot));s.firstDown=Math.min(100,s.spot+10);s.phase='playing';s.picks={};s.offensePlay=null;s.defensePlay=null;s.selectedPower=null;s.pendingDice=[];s.rolls={};s.result=null;s.pickStartedAt=Date.now();
}
const POWER_WINDOW_MS = 8000;
const PICK_WINDOW_MS = 20000;
const READY_WINDOW_MS = 20000;
const FIXED_MATCHUP_REVEAL_MS = 3000;
function powerOffers(s,player){
  if(s.powerDeclined?.includes(player))return [];
  const offense=player===s.offense,stage=s.powerStage??'before';
  if(s.selectedPower||s.reactedWithStar)return [];
  let eligible=[];
  if(stage==='star'&&offense)eligible=['star'];
  if(stage==='catch'&&offense)eligible=['catch'];
  if(stage==='kick'&&offense)eligible=['clutch'];
  if(stage==='return'&&!offense)eligible=['return'];
  if(stage==='before'){
    if(s.specialType==='fieldGoal')eligible=offense?['steel']:[];
    else if(s.specialType==='punt')eligible=offense?['punt']:['block'];
    else if(s.offensePlay?.startsWith('Run'))eligible=offense?['break',...(s.matchup?.cell==='-5'?['slip']:[])]:['stuffed','punch'];
    else if(s.offensePlay?.includes('Pass'))eligible=offense?['scramble']:['coverage','sack','tipped'];
  }
  const {powers,used}=s.players[player];
  return eligible.filter(id=>powers.includes(id)&&!used?.includes(id));
}
function openPowerWindow(s,stage){
  s.powerStage=stage;
  s.powerDeclined=[];
  if(!s.players.some((_,player)=>powerOffers(s,player).length))return false;
  s.phase='power';
  s.powerStartedAt=Date.now();
  s.powerWindowId=s.version+1;
  return true;
}
function revealPlays(s,message){
  s.offensePlay=s.picks[s.offense];
  s.defensePlay=s.picks[1-s.offense];
  s.matchup=playMatchup(s);
  pushLog(s,message??`PLAY REVEALED · ${s.offensePlay} vs ${s.defensePlay}`);
  if(openPowerWindow(s,'before'))return;
  if(['5','-5'].includes(s.matchup.cell)){
    s.phase='matchupReveal';
    s.matchupRevealUntil=Date.now()+FIXED_MATCHUP_REVEAL_MS;
    s.pickStartedAt=null;
    return;
  }
  resolveTable(s);
}
function completePass(s,yards,note=''){
  s.completedPass={yards,note};
  if(!openPowerWindow(s,'catch'))animateYards(s,yards,note);
}
function declinePower(s){
  s.powerStartedAt=null;
  switch(s.powerStage){
    case 'catch': animateYards(s,s.completedPass.yards,s.completedPass.note);return;
    case 'star': finishPassRoll(s);return;
    case 'kick': animatePlay(s,{kind:'fieldGoal',yards:distanceTotal(s.rolls)});return;
    case 'return': animatePlay(s,{kind:'punt',yards:distanceTotal(s.rolls)});return;
    default: if(s.specialType)startKickRoll(s);else if(s.completedPass)animateYards(s,s.completedPass.yards,s.completedPass.note);else resolveTable(s);
  }
}
function startRoll(s,dice,rolls={}){
  s.pendingDice=dice;
  s.rolls=rolls;
  s.phase='rolling';
  if(s.powerPlay){
    for(const die of dice){
      if(isPowerDie(s,die))s.powerPlay.bonusDice[die]=rollerFor(s,die);
    }
  }
}
function isPowerDie(s,die){
  return Boolean(DIE_TYPES[die])||
    (s.selectedPower==='clutch'&&die===s.powerEvent.die)||
    (s.selectedPower==='tipped'&&die==='white'&&!s.matchup?.cell.includes('white'));
}
function startKickRoll(s){
  const dice=['blue','red','yellow'];
  if(s.selectedPower==='steel')dice.push('extraRed');
  startRoll(s,dice);
}
function usePower(s,id,die){
  s.powerStartedAt=null;
  s.selectedPower=id;
  if(id==='star'){
    s.reactedWithStar=true;
    s.rolls.white='catch';
    s.diceReveal.originalWhite=s.diceReveal.rolls.white;
    s.diceReveal.rolls={...s.rolls};
    finishPassRoll(s);
    return;
  }
  switch(id){
    case 'stuffed': animatePlay(s,{kind:'stuffed',yards:0,note:'Defense shuts it down at the line.'});return;
    case 'coverage': animatePlay(s,{kind:'incomplete',yards:0});return;
    case 'sack': animateYards(s,-3,'QB Sack');return;
    case 'scramble': animateYards(s,5,'QB Scramble');return;
    case 'catch': startRoll(s,['yac'],{...s.rolls});return;
    case 'slip': startRoll(s,['slipBlue']);return;
    case 'clutch': {
      const rolls={...s.rolls};
      delete rolls[die];
      startRoll(s,[die],rolls);
      return;
    }
    case 'return': startRoll(s,['returnYellow'],{...s.rolls});return;
    case 'punt':
    case 'steel': startKickRoll(s);return;
    case 'block': startRoll(s,['blockWhite']);return;
    default: resolveTable(s);
  }
}
function consumePower(s,player,id){
  const team=s.players[player];
  // A saved roll from before this change may already have recorded the card.
  if(team.used?.includes(id))return;
  team.used=[...(team.used||[]),id];
  pushLog(s,`${POWERS.find(p=>p.id===id).name} played!`);
}
function resolveTable(s){
  const {cell}=s.matchup??playMatchup(s);
  if(cell==='choice'){s.phase='choice';s.pendingDice=['yellow'];return;}
  if(s.selectedPower==='tipped'){
    if(cell==='x')startRoll(s,['white']);
    else startRoll(s,[...new Set([...cell.split('+'),'white'])]);
    return;
  }
  if(cell==='x'){animatePlay(s,{kind:'incomplete',yards:0});return;}
  const fixed=cell==='5'||cell==='-5';
  if(s.selectedPower==='break'||s.selectedPower==='punch'){
    s.fixedRunYards=fixed?Number(cell):0;
    startRoll(s,[...(fixed?[]:cell.split('+')),s.selectedPower==='break'?'breakBlue':'fumbleWhite']);
    return;
  }
  if(fixed){animateYards(s,Number(cell));return;}
  startRoll(s,cell.split('+'));
}
const PLAY_ANIMATION_MS = 1400;
function animateYards(s,yards,note=''){
  animatePlay(s,{kind:'yards',yards,note,power:s.selectedPower});
}
function animatePlay(s,resolution){
  const position=spot=>s.offense===0?spot:100-spot;
  const endSpot=Math.max(0,Math.min(100,s.spot+resolution.yards));
  s.playAnimation={
    from:position(s.spot),to:position(endSpot),direction:s.offense===0?1:-1,
    flight:resolution.kind==='punt'||resolution.kind==='fieldGoal',
    startedAt:Math.max(Date.now(),s.powerEvent?.expiresAt??0),duration:PLAY_ANIMATION_MS
  };
  s.pendingResolution=resolution;
  s.phase='animating';
  s.pickStartedAt=null;
  s.powerStartedAt=null;
}
function powerImpact(id,rolls,die){
  switch(id){
    case 'break': return `Break Tackle added ${rolls.breakBlue} yards to the run.`;
    case 'slip': return `Slip the Tackle replaced the loss with a ${rolls.slipBlue}-yard run.`;
    case 'star': return 'Star Receiver changed the white-die result to Catch.';
    case 'tipped': return `Ball Tipped forced a pass check that rolled ${rolls.white==='turn over'?'Turnover':rolls.white==='catch'?'Catch':'Incomplete'}.`;
    case 'punch': return rolls.fumbleWhite==='turn over'?'Punch the Ball forced a fumble.':'Punch the Ball left the run result unchanged.';
    case 'steel': return `Steel Toe added ${rolls.extraRed} yards to the kick total.`;
    case 'clutch': return die?`Clutch Kicker rerolled ${die} for ${rolls[die]} yards.`:'';
    case 'return': return `Punt Return added ${rolls.returnYellow} return yards.`;
    case 'block': return rolls.blockWhite==='turn over'?'Punt Block stopped the kick.':'Punt Block left the punt in play.';
    default: return '';
  }
}
function finishAnimation(s){
  const impact=powerImpact(s.selectedPower,s.rolls,s.powerEvent?.die);
  resolveAnimation(s);
  if(s.result&&(impact||s.powerPlay))s.result.powerImpact=impact||s.powerPlay.effect;
}
function resolveAnimation(s){
  const {kind,yards,note,power}=s.pendingResolution;
  const appliedPower=s.selectedPower??power;
  if(appliedPower){
    const defense=['stuffed','sack','coverage','punch','tipped','return','block'].includes(appliedPower);
    consumePower(s,defense?1-s.offense:s.offense,appliedPower);
  }
  if(s.reactedWithStar&&appliedPower!=='star')consumePower(s,s.offense,'star');
  if(kind==='punt'||kind==='fieldGoal'){settleSpecial(s,kind,yards);return;}
  if(kind==='fumble'||kind==='interception'){
    const catchSpot=Math.max(0,Math.min(100,s.spot+yards));
    const action=kind==='fumble'?'Defense recovers the fumble':'Defense intercepts the pass';
    const note=`${action} at ${s.players[s.offense].team}’s ${fieldPosition(catchSpot).toLowerCase()}.`;
    pushLog(s,note);
    finishPossessionWithResult(s,{headline:'TURNOVER!',yards,note},{nextSpot:100-catchSpot,receiving:true});
    return;
  }
  if(kind==='incomplete'){
    const headline=moveSpot(s,0);
    s.result={headline:headline==='TURNOVER ON DOWNS'?headline:'INCOMPLETE!',yards:0,
      note:headline==='TURNOVER ON DOWNS'?'Fourth down. Possession changes.':'No catch. Ball stays put; next down.'};
  }else{
    const headline=moveSpot(s,yards);
    s.result={headline:kind==='stuffed'?'RUN STUFFED!':headline,yards,note,spot:s.spot,down:s.down};
  }
  finishPlay(s);
}
function finishPlay(s){
  s.matchupRevealUntil=null;
  s.readyUntil=null;
  s.playAnimation=null;
  s.pendingResolution=null;
  s.powerStage=null;
  s.powerDeclined=[];
  s.fixedRunYards=0;
  s.reactedWithStar=false;
  if(s.phase!=='over'){
    s.phase='result';
    s.resultId=s.version+1;
    s.nextReady=[false,false];
    s.readyUntil=Date.now()+READY_WINDOW_MS;
  }
  s.pendingDice=[];s.rolls={};s.picks={};s.offensePlay=null;s.defensePlay=null;s.selectedPower=null;s.completedPass=null;s.powerStartedAt=null;s.pickStartedAt=null;
}
function startNextPlay(s){
  s.nextReady=[true,true];
  s.readyUntil=null;
  s.phase='playing';s.matchup=null;s.diceReveal=null;s.result=null;s.picks={};s.selectedPower=null;s.powerPlay=null;s.pickStartedAt=Date.now();
}
const DICE_REVEAL_MS = 2200;
function distanceTotal(rolls){
  return Object.values(rolls).reduce((total,face)=>total+(typeof face==='number'?face:0),0);
}
function revealDiceIfReady(s){
  if(!s.pendingDice.every(die=>s.rolls[die]!==undefined))return;
  const rolls={...s.rolls};
  s.diceReveal={rolls,total:distanceTotal(rolls),until:Date.now()+DICE_REVEAL_MS};
  s.phase='diceReveal';
}
function finishPossessionWithResult(s,result,options){
  nextPossession(s,options);
  s.result=result;
  finishPlay(s);
}
function settleSpecial(s,kind,yards){
  s.specialType=null;
  if(kind==='fieldGoal'){
    if(yards>=100-s.spot){
      s.score[s.offense]+=3;
      pushLog(s,`FIELD GOAL · ${s.players[s.offense].team} +3`);
      finishPossessionWithResult(s,{headline:'FIELD GOAL!',yards:0,note:`${yards} yards on the dice · 3 points`});
    }else{
      pushLog(s,'FIELD GOAL MISSED');
      finishPossessionWithResult(s,{headline:'NO GOOD!',yards:0,note:`${yards} yards on the dice · missed field goal`},{nextSpot:100-s.spot,receiving:true});
    }
    return;
  }
  if(kind==='punt'){
    const blocked=s.rolls.blockWhite==='turn over',specialist=s.selectedPower==='punt';
    const landing=s.spot+yards,touchback=!specialist&&landing>=100;
    const returnYards=s.rolls.returnYellow??0,returnSpot=100-landing+returnYards;
    const returnedForTouchdown=returnYards>0&&returnSpot>=100;
    const quarter=s.quarter,possession=s.possession;
    if(returnedForTouchdown)s.score[1-s.offense]+=7;
    pushLog(s,`PUNT · ${yards} yards`);
    nextPossession(s,{nextSpot:specialist?5:touchback?25:returnSpot,receiving:true});
    if(returnedForTouchdown&&possession===0)nextPossession(s);
    const distance=blocked?'The punt was blocked at the line of scrimmage.':specialist?'Punt Specialist pins the receiving team at its own 5.':
      touchback?`${yards}-yard punt reaches the goal line.`:`${yards}-yard punt lands at ${fieldPosition(landing)}.`;
    const returned=returnYards>0?` ${returnYards}-yard return${returnedForTouchdown?' for a touchdown':''}.`:'';
    const receiver=s.players[s.offense];
    s.result={
      headline:returnedForTouchdown?'RETURN TOUCHDOWN!':blocked?'PUNT BLOCKED!':touchback?'TOUCHBACK!':'PUNT AWAY',yards,
      note:s.phase==='over'?distance+returned:`${distance}${returned} ${receiver.team||receiver.name} starts ${quarter===2&&s.quarter===3?'the second half ':''}at ${fieldPosition(s.spot)}.`
    };
    finishPlay(s);
    return;
  }
}
function finishPassRoll(s){
  const {white}=s.rolls;
  const yards=distanceTotal(s.rolls);
  const cell=(s.matchup??playMatchup(s)).cell;
  if(white==='turn over')animatePlay(s,{kind:'interception',yards});
  else if(white==='incomplete'||(cell==='x'&&!s.reactedWithStar))animatePlay(s,{kind:'incomplete',yards:0});
  else if(s.reactedWithStar||s.selectedPower)animateYards(s,yards);
  else completePass(s,yards);
}
function settleDice(s){
  const vals=s.rolls,yards=distanceTotal(vals);
  if(s.specialType==='fieldGoal'){
    if(!openPowerWindow(s,'kick'))animatePlay(s,{kind:'fieldGoal',yards});
    return;
  }
  if(s.specialType==='punt'){
    if(vals.blockWhite==='turn over'){animatePlay(s,{kind:'punt',yards:0});return;}
    if(s.pendingDice[0]==='blockWhite'){startRoll(s,['blue','red','yellow'],{...vals});return;}
    const puntYards=yards-(vals.returnYellow??0);
    if(s.spot+puntYards>=100||!openPowerWindow(s,'return'))animatePlay(s,{kind:'punt',yards:puntYards});
    return;
  }
  if(s.selectedPower==='sack'){animateYards(s,-3,'QB Sack');return;}
  if(s.selectedPower==='catch'&&vals.yac!==undefined){
    const total=s.pendingDice.length===1&&Object.keys(vals).length===1?(s.completedPass?.yards??0)+yards:yards;
    animateYards(s,total,`Yards After Catch · +${vals.yac} yards`);
    return;
  }
  if(s.offensePlay?.includes('Pass')){
    if((vals.white!=='incomplete'&&vals.white!=='turn over')||!openPowerWindow(s,'star'))finishPassRoll(s);
    return;
  }
  const runYards=yards+(s.fixedRunYards??0);
  if(vals.fumbleWhite==='turn over')animatePlay(s,{kind:'fumble',yards:runYards});
  else animateYards(s,runYards);
}
async function mutate(env,code,fn){
  for(let i=0;i<4;i++){
    const s=await getRoom(env,code);if(!s)return {error:'Game code not found.',status:404};const version=s.version||1;const result=fn(s);
    if(result?.error)return {error:result.error,status:result.status||400};
    if(result?.unchanged)return {state:s};
    s.version=version+1;
    s.gameVersion=result?.reactionOnly?(s.gameVersion??version):s.version;
    if(env?.DB){const r=await env.DB.prepare('UPDATE matches SET state_json=?,version=?,updated_at=? WHERE code=? AND version=?').bind(JSON.stringify(s),s.version,Date.now(),code,version).run();if(!r.meta?.changes)continue;}
    else MEMORY.set(code,structuredClone(s));
    return {state:s,extra:result};
  }
  return {error:'The other player updated the game. Try again.',status:409};
}
async function api(req,env,url){
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type'}});
  const body=req.method==='POST'?await req.json().catch(()=>({})):{};
  if(url.pathname==='/api/create'){
    const s=freshState(body.name);
    for(let i=0;i<5;i++){
      s.code=codegen();
      if(await insertRoom(env,s))return json({code:s.code,player:0,state:visibleState(s,0)});
    }
    return json({error:'Could not reserve a match code. Try creating the match again.'},503);
  }
  if(url.pathname==='/api/join'){
    const code=String(body.code||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,5);
    const joined=await mutate(env,code,s=>{
      if(s.players[1].name||s.phase!=='lobby')return {error:'That game already has two players.',status:409};
      s.players[1]={id:'p2',name:cleanName(body.name),team:'',powers:[],ready:false};
    });
    return joined.error?json({error:joined.error},joined.status):json({code,player:1,state:visibleState(joined.state,1)});
  }
  if(url.pathname==='/api/state'){
    const code=url.searchParams.get('code')||'',player=Number(url.searchParams.get('player'));let s=await getRoom(env,code);if(!s)return json({error:'Game code not found.'},404);
    if(s.phase==='coinToss'&&s.coinToss&&!s.coinToss.face&&Date.now()>=s.coinToss.flipAt){
      await mutate(env,code,r=>{
        if(r.phase!=='coinToss'||!r.coinToss?.flipAt||r.coinToss.face||Date.now()<r.coinToss.flipAt)return {unchanged:true};
        flipCoin(r);
      });
    }else if(s.phase==='coinToss'&&s.coinToss?.kickoffAt&&Date.now()>=s.coinToss.kickoffAt){
      await mutate(env,code,r=>{
        if(r.phase!=='coinToss'||!r.coinToss?.kickoffAt||Date.now()<r.coinToss.kickoffAt)return {unchanged:true};
        kickoff(r);
      });
    }else if(s.phase==='result'&&(!s.readyUntil||Date.now()>=s.readyUntil)){
      await mutate(env,code,r=>{
        if(r.phase!=='result')return {unchanged:true};
        if(!r.readyUntil){
          r.resultId=r.resultId??r.version;
          r.readyUntil=Date.now()+READY_WINDOW_MS;
        }else if(Date.now()>=r.readyUntil)startNextPlay(r);
        else return {unchanged:true};
      });
    }else if(s.phase==='playing'&&s.pickStartedAt&&Date.now()-s.pickStartedAt>=PICK_WINDOW_MS){
      await mutate(env,code,r=>{
        if(r.phase!=='playing'||Date.now()-r.pickStartedAt<PICK_WINDOW_MS)return {unchanged:true};
        for(let p=0;p<2;p++)if(!r.picks[p])r.picks[p]=PLAYS[Math.floor(Math.random()*PLAYS.length)];
        revealPlays(r,'CLOCK EXPIRED · unlocked plays chosen at random');
      });
    }else if(s.phase==='power'&&Date.now()-s.powerStartedAt>=POWER_WINDOW_MS){
      await mutate(env,code,r=>{
        if(r.phase==='power'&&Date.now()-r.powerStartedAt>=POWER_WINDOW_MS)declinePower(r);
      });
    }else if(s.phase==='matchupReveal'&&Date.now()>=s.matchupRevealUntil){
      await mutate(env,code,r=>{
        if(r.phase!=='matchupReveal'||Date.now()<r.matchupRevealUntil)return {unchanged:true};
        r.matchupRevealUntil=null;
        resolveTable(r);
      });
    }else if(s.phase==='diceReveal'&&Date.now()>=s.diceReveal.until){
      await mutate(env,code,r=>{
        if(r.phase!=='diceReveal'||Date.now()<r.diceReveal.until)return {unchanged:true};
        settleDice(r);
      });
    }
    if(s.phase==='animating'&&Date.now()>=s.playAnimation.startedAt+s.playAnimation.duration){
      await mutate(env,code,r=>{
        if(r.phase!=='animating'||Date.now()<r.playAnimation.startedAt+r.playAnimation.duration)return {unchanged:true};
        finishAnimation(r);
      });
    }
    s=await getRoom(env,code);return json({state:visibleState(s,player)});
  }
  const code=String(body.code||'').toUpperCase(),player=Number(body.player);
  const out=await mutate(env,code,s=>{
    if(![0,1].includes(player))return {error:'Choose a player slot.'};
    if(!s.players[player].name)return {error:'That player has not joined yet.'};
    if(url.pathname==='/api/reaction'){
      const {id,emoji}=body;
      if(['lobby','coinToss'].includes(s.phase))return {error:'Reactions open at kickoff.'};
      if(typeof id!=='string'||!/^[\da-f-]{36}$/i.test(id)||!Object.hasOwn(REACTIONS,emoji))return {error:'Invalid reaction.'};
      const now=Date.now();
      const recent=(s.reactions??[]).filter(event=>now-event.at<30000);
      if(recent.some(event=>event.player===player&&event.id===id))return {unchanged:true};
      s.reactions=[...recent.slice(-63),{id,emoji,player,at:now}];
      return {reactionOnly:true};
    }
    if(url.pathname==='/api/forfeit'){
      if(s.phase==='over')return {unchanged:true};
      if(s.phase==='lobby')return {error:'Only active matches can be forfeited.'};
      const winner=1-player;
      const teamName=index=>s.players[index].team||s.players[index].name;
      const note=`${teamName(player)} forfeited. ${teamName(winner)} wins.`;
      s.phase='over';
      s.winner=winner;
      s.forfeitedBy=player;
      s.matchup=null;
      s.result={headline:'FORFEIT',note};
      s.specialType=null;
      finishPlay(s);
      pushLog(s,note);
      return;
    }
    if(url.pathname==='/api/setup'){
      if(s.phase!=='lobby')return {error:'The game has already started.'};
      if(!s.players[1].name)return {error:'Wait for the other player to join.'};
      if(s.players[player].ready)return {unchanged:true};
      const team=TEAMS.includes(body.team)?body.team:null,powers=Array.isArray(body.powers)?body.powers:[];
      if(!team||powers.length!==2||new Set(powers).size!==2||!powers.every(id=>TEAM_PROFILES[team].slice(1).includes(id))){
        return {error:'Choose exactly two different power cards from your team.'};
      }
      if(s.players[1-player].team===team)return {error:'Each player needs a different team.'};
      s.players[player].team=team;s.players[player].powers=powers;s.players[player].ready=true;
      if(s.players.every(p=>p.ready)){
        if(s.quarterOpeners)kickoff(s);
        else s.phase='coinToss';
      }
      return;
    }
    if(url.pathname==='/api/toss'){
      if(player!==1)return {error:'The joining player calls the toss.'};
      if(s.phase==='coinToss'&&s.coinToss&&s.coinToss.call===body.call)return {unchanged:true};
      if(s.phase!=='coinToss'||s.coinToss)return {error:'The coin toss is closed.'};
      const call=body.call;
      if(!['heads','tails'].includes(call))return {error:'Call heads or tails.'};
      s.coinToss={caller:player,call,flipAt:Date.now()+TOSS_PAUSE_MS};
      return;
    }
    if(url.pathname==='/api/toss-choice'){
      if(s.phase!=='coinToss'||!s.coinToss?.face||s.coinToss.choice)return {error:'The toss choice is closed.'};
      if(player!==s.coinToss.winner)return {error:'Only the toss winner chooses which half to open.'};
      const choice=body.choice;
      if(!['receive','defer'].includes(choice))return {error:'Choose to receive or defer.'};
      const first=choice==='receive'?player:1-player;
      s.coinToss.choice=choice;
      s.quarterOpeners=[first,first,1-first,1-first];
      s.offense=s.quarterOpeners[0];
      pushLog(s,`COIN TOSS · ${s.players[player].name} ${choice==='receive'?'chose to receive in the first half':'deferred to the second half'}.`);
      if(s.players.every(p=>p.ready))s.coinToss.kickoffAt=Date.now()+TOSS_PAUSE_MS;
      else s.phase='lobby';
      return;
    }
    if(url.pathname==='/api/pick'){
      if(s.phase!=='playing')return {error:'Play selection is closed.'};
      if(body.pickStartedAt!==undefined&&body.pickStartedAt!==s.pickStartedAt)return {error:'That play selection window has closed.'};
      if(Date.now()-s.pickStartedAt>=PICK_WINDOW_MS)return {error:'Time expired. The game selects any unlocked plays at random.'};
      if(s.picks[player])return {error:'Your play is already locked in.'};
      if(!PLAYS.includes(body.play))return {error:'Invalid play card.'};
      s.picks[player]=body.play;
      if(Object.keys(s.picks).length===2)revealPlays(s);
      return;
    }
    if(url.pathname==='/api/power'){
      if(body.id&&(s.selectedPower||s.reactedWithStar))return {error:'A power-up has already been used on this play.',status:409};
      if(s.phase!=='power')return {error:'No power-up window is open.'};
      if(body.powerWindowId!==undefined&&body.powerWindowId!==s.powerWindowId)return {error:'That power-up window has closed.'};
      if(body.powerStartedAt!==undefined&&body.powerStartedAt!==s.powerStartedAt)return {error:'That power-up window has closed.'};
      if(Date.now()-s.powerStartedAt>=POWER_WINDOW_MS){declinePower(s);return;}
      const offers=powerOffers(s,player),id=body.id;
      if(!offers.length)return {error:'No power card is available for you on this play.'};
      if(!id){
        s.powerDeclined=[...(s.powerDeclined||[]),player];
        if(!s.players.some((_,i)=>powerOffers(s,i).length))declinePower(s);
        return;
      }
      if(!offers.includes(id))return {error:'That power card is unavailable.'};
      if(id==='clutch'&&!['blue','red','yellow'].includes(body.die))return {error:'Choose a distance die to reroll.'};
      const card=POWERS.find(power=>power.id===id);
      s.powerEvent={id:s.version+1,player,card:id,die:body.die,name:card.name,
        effect:id==='clutch'?`The offense rerolls the ${body.die} die before the kick is settled.`:card.detail,
        expiresAt:Date.now()+5000};
      s.powerPlay={card:id,effect:s.powerEvent.effect,spot:s.spot,special:s.specialType,
        originalRolls:{...s.rolls},bonusDice:{},bonusRolls:{}};
      usePower(s,id,body.die);
      return;
    }
    if(url.pathname==='/api/choose'){
      if(s.phase!=='choice'||player!==s.offense)return {error:'Only offense can make this choice.'};
      if(Date.now()<s.powerEvent?.expiresAt)return {error:'Wait for the power-up reveal to finish.'};
      if(!['15','yellow'].includes(body.choice))return {error:'Choose 15 or yellow.'};
      s.matchup={...(s.matchup??playMatchup(s)),choice:body.choice};
      if(body.choice==='15'){
        if(s.powerPlay)s.powerPlay.originalRolls.guaranteed=15;
        if(s.selectedPower==='tipped')startRoll(s,['white'],{guaranteed:15});
        else completePass(s,15,'Safe play: guaranteed 15 yards.');
      }else startRoll(s,s.selectedPower==='tipped'?['yellow','white']:['yellow']);
      return;
    }
    if(url.pathname==='/api/roll'){
      if(s.phase!=='rolling'||!s.pendingDice.includes(body.die)||s.rolls[body.die]!==undefined)return {error:'That die cannot be rolled right now.'};
      if(Date.now()<s.powerEvent?.expiresAt)return {error:'Wait for the power-up reveal to finish.'};
      if(player!==rollerFor(s,body.die))return {error:'Your opponent rolls this die.',status:403};
      const die=body.die,faces=DICE[DIE_TYPES[die]??die];if(!faces)return {error:'Unknown die.'};
      const face=faces[Math.floor(Math.random()*faces.length)];
      s.rolls[die]=face;
      if(s.powerPlay){
        const target=Object.hasOwn(s.powerPlay.bonusDice,die)?s.powerPlay.bonusRolls:s.powerPlay.originalRolls;
        target[die]=face;
      }
      pushLog(s,`${die.toUpperCase()} DICE · ${face}`);revealDiceIfReady(s);return;
    }
    if(url.pathname==='/api/special'){
      if(s.phase!=='playing'||player!==s.offense)return {error:'Only offense can call special teams.'};
      if(body.pickStartedAt!==undefined&&body.pickStartedAt!==s.pickStartedAt)return {error:'That play selection window has closed.'};
      if(!['fieldGoal','punt'].includes(body.action))return {error:'Unknown special teams call.'};
      s.matchup=null;
      s.specialType=body.action;if(!openPowerWindow(s,'before'))startKickRoll(s);pushLog(s,body.action==='punt'?'PUNT CALLED':'FIELD GOAL ATTEMPT');return;
    }
    if(url.pathname==='/api/next'){
      const resultId=s.resultId??s.version;
      if(s.phase!=='result'||(body.resultId!==undefined&&body.resultId!==resultId)||
        (body.resultId===undefined&&body.version!==undefined&&body.version!==s.version))return {error:'This result is no longer active.'};
      if(s.readyUntil&&Date.now()>=s.readyUntil){startNextPlay(s);return;}
      if(s.nextReady?.[player])return {unchanged:true};
      s.resultId=resultId;
      s.readyUntil=s.readyUntil??Date.now()+READY_WINDOW_MS;
      s.nextReady=s.nextReady??[false,false];
      s.nextReady[player]=true;
      if(!s.nextReady.every(Boolean))return;

      startNextPlay(s);
      return;
    }
    return {error:'Unknown action.',status:404};
  });
  return out.error?json({error:out.error},out.status):json({state:visibleState(out.state,player)});
}

const HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#06101d"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="description" content="A head-to-head retro football card battle. Pick a play, roll the dice and drive downfield."><link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icon.svg"><link rel="apple-touch-icon" href="/icon.svg"><title>CyberBowl</title>
<style>
@import url('https://fonts.googleapis.com/css2?family=Press+Start+2P&family=VT323&display=swap');
:root{--bg:#08121b;--panel:#0d1b2b;--panel2:#122438;--line:#24374b;--muted:#9aabc0;--white:#f5f6eb;--lime:#d7ff46;--orange:#ff875d;--cyan:#6fe6e1;--red:#ff5358;--blue:#4b9fff;--shadow:0 18px 48px #0006}*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at 50% -20%,#173548 0,transparent 50%),var(--bg);color:var(--white);font-family:'VT323',monospace;min-height:100dvh}body:after{content:'';position:fixed;inset:0;pointer-events:none;z-index:8;background:repeating-linear-gradient(0deg,#00000012 0,#00000012 1px,transparent 1px,transparent 4px)}button,input{font:inherit}button{color:inherit;cursor:pointer}#app{max-width:540px;margin:auto;min-height:100dvh;padding:18px 16px calc(28px + env(safe-area-inset-bottom));position:relative}.top{display:flex;align-items:center;justify-content:space-between;margin-bottom:22px}.brand{display:flex;gap:10px;align-items:center}.brand-mark{height:36px;width:36px;background:var(--lime);color:#07111f;display:grid;place-items:center;font-weight:900;font-size:19px;clip-path:polygon(12% 0,88% 0,100% 12%,100% 88%,88% 100%,12% 100%,0 88%,0 12%)}.brand-name{font-family:'Press Start 2P',monospace;font-weight:400;font-size:10px;line-height:1.4;letter-spacing:0}.brand-name small{display:block;color:var(--lime);font:7px 'Press Start 2P',monospace;letter-spacing:0;margin-top:5px}.status{font:8px 'Press Start 2P',monospace;color:var(--cyan);letter-spacing:.9px}.eyebrow{font:8px 'Press Start 2P',monospace;letter-spacing:1.8px;color:var(--lime);text-transform:uppercase}.hero{margin:32px 0 26px}.hero h1{font-family:'Press Start 2P',monospace;font-size:clamp(30px,8vw,45px);line-height:1.28;letter-spacing:-2px;margin:11px 0 15px;text-transform:uppercase;font-weight:900}.hero h1 span{color:var(--lime)}.hero p{font-size:18px;color:#b5c4d2;max-width:370px;line-height:1.15;margin:0}.panel{border:1px solid var(--line);border-radius:2px;background:linear-gradient(145deg,#102b37,#0c1d2b);padding:17px;margin:13px 0;box-shadow:5px 5px 0 #020811;border:2px solid #38536a}.panel h2{font-family:'Press Start 2P',monospace;font-size:10px;line-height:1.65;text-transform:uppercase;letter-spacing:0;margin:0 0 8px}.field{width:100%;border:1px solid #334a62;background:#091522;color:white;border-radius:8px;padding:13px 12px;font:20px 'VT323',monospace;outline:none;margin:8px 0}.field:focus{border-color:var(--lime);box-shadow:0 0 0 2px #c8f16922}.btn{border:0;border-radius:2px;border:2px solid #e4ffa7;background:var(--lime);color:#0b1723;text-transform:uppercase;font-family:'Press Start 2P',monospace;font-weight:400;font-size:10px;line-height:1.7;letter-spacing:0;padding:12px 10px;min-height:52px;width:100%;box-shadow:4px 4px 0 #6c8f2d;transition:transform .12s,filter .12s}.btn:active,.choice:active,.power:active{transform:translateY(2px);filter:brightness(.9)}.btn.secondary{background:#20354b;color:white;box-shadow:0 4px 0 #101f2e}.btn.ghost{background:transparent;border:1px solid #40576e;box-shadow:none;color:#dbe4e8}.row{display:flex;gap:9px}.row>*{flex:1}.hint{font:16px 'VT323',monospace;color:var(--muted);line-height:1.5}.divider{height:1px;background:var(--line);margin:18px 0}.codebox{display:flex;align-items:center;justify-content:space-between;background:#091522;border:2px dashed #58738a;border-radius:2px;padding:12px 14px;margin:12px 0}.code{font:700 20px 'Press Start 2P',monospace;letter-spacing:4px;color:var(--lime)}.team-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin:10px 0 15px}.team{border:2px solid #2f4458;background:#0a1724;border-radius:2px;padding:10px 4px;color:#dce4e8;text-align:center;font-size:19px;font-weight:700}.team.selected{border-color:var(--lime);background:#293a26;color:var(--lime);box-shadow:inset 0 0 0 1px var(--lime)}.powers{display:grid;grid-template-columns:1fr;gap:8px;margin:10px 0 15px}.power{border:2px solid #33475b;border-radius:2px;padding:12px;background:#0a1724;text-align:left}.power.selected{border-color:var(--orange);box-shadow:inset 0 0 0 1px var(--orange);background:#30231f}.power b{display:block;font-size:18px;color:var(--orange);letter-spacing:.6px}.power small{display:block;color:#b3c0ce;font-size:14px;margin-top:2px}.scoreboard{border:1px solid #31465b;border-radius:2px;background:#091522;padding:14px;margin:12px 0;border:2px solid #405a67;box-shadow:4px 4px 0 #020811}.scoretop{display:flex;justify-content:space-between;font:8px 'Press Start 2P',monospace;letter-spacing:1px;color:var(--muted)}.scores{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:10px;margin:12px 0}.club{text-align:center;font-size:15px;color:#c5d1dc;line-height:1}.club strong{display:block;font-size:34px;color:white;margin-top:4px}.club.off strong{color:var(--lime)}.dash{font:16px 'Press Start 2P',monospace;color:#52677b}.fieldbar{height:18px;border:2px solid #c6e08e;border-radius:0;background:repeating-linear-gradient(90deg,#2e8545 0 9%,#cbe790 9% 9.5%,#2e8545 9.5% 10%);position:relative;margin:22px 4px 6px}.ball{position:absolute;width:22px;height:22px;border:3px solid var(--lime);border-radius:50%;background:#07111f;top:50%;transform:translate(-50%,-50%);transition:left .4s cubic-bezier(.2,.8,.2,1);box-shadow:0 0 18px #c8f169aa}.endlabels{display:flex;justify-content:space-between;color:#7e94a9;font:8px 'Press Start 2P',monospace}.game-meta{display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin:14px 0}.metric{padding:10px;border:1px solid #263b50;border-radius:8px;background:#0b1927;text-align:center}.metric small{display:block;font:8px 'Press Start 2P',monospace;color:var(--muted);letter-spacing:.8px}.metric b{font-size:20px}.metric-spot{padding-inline:4px}.phase-title{display:flex;justify-content:space-between;align-items:center;margin:17px 2px 8px}.phase-title h2{margin:0;text-transform:uppercase;font-size:22px}.clock{font:700 15px 'Press Start 2P',monospace;color:var(--orange)}.play-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px}.hiddenpick{text-align:center;color:var(--muted);font:12px 'DM Mono',monospace;padding:13px}.rolls{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}.die{border:2px solid #364a5d;background:#132438;border-radius:2px;padding:16px 10px;text-align:center;min-height:103px;display:flex;flex-direction:column;justify-content:center;align-items:center}.die .face{font:900 22px 'Press Start 2P',monospace}.die small{font:8px 'Press Start 2P',monospace;color:#b2c1d0;letter-spacing:1.2px;margin-top:7px}.die.canroll{border-color:var(--lime);box-shadow:0 0 22px #c8f16930;animation:pulse 1.3s infinite}.die.rolled{background:#24391f;border-color:var(--lime);color:var(--lime)}@keyframes pulse{50%{box-shadow:0 0 28px #c8f16970}}.result{border:2px solid var(--lime);border-radius:14px;text-align:center;padding:24px 15px;background:radial-gradient(ellipse at center,#273b23,#0b1825 75%);margin:13px 0;animation:slam .35s cubic-bezier(.2,1.4,.5,1)}@keyframes slam{from{transform:scale(.83);opacity:.2}to{transform:scale(1);opacity:1}}.result .result-tag{font:8px 'Press Start 2P',monospace;color:var(--lime);letter-spacing:2px}.result h1{font-family:'Press Start 2P',monospace;font-size:clamp(20px,6vw,30px);line-height:1.4;text-transform:uppercase;margin:11px 0 8px;color:white;text-shadow:3px 3px 0 #46612b}.result p{margin:0;color:#c1ceb8;font-size:16px}.versus{display:flex;justify-content:space-between;align-items:center;font-size:16px;color:#aab9c6;margin:10px 2px}.vs{font:8px 'Press Start 2P',monospace;color:#758b9c}.wait{text-align:center;padding:24px 12px;color:#c8d3dc}.wait .spin{font-size:32px;animation:spin 1.5s linear infinite;display:block;margin-bottom:6px}@keyframes spin{to{transform:rotate(360deg)}}.log{font:16px 'VT323',monospace;color:#8fa3b5;max-height:98px;overflow:auto}.log div{padding:5px 0;border-bottom:1px solid #203448}.toast{position:fixed;bottom:22px;left:50%;transform:translateX(-50%);background:#eff6e6;color:#0b1723;font:12px 'DM Mono',monospace;padding:11px 16px;border-radius:8px;box-shadow:var(--shadow);z-index:4}.foot{font:8px 'Press Start 2P',monospace;color:#63798c;text-align:center;margin:22px 0 4px;letter-spacing:.8px}.hide{display:none!important}@media(min-width:600px){#app{padding-top:25px}.hero{margin-top:44px}}
/* Playbook */
.play-card{display:block;width:100%;min-width:0;padding:8px;text-align:left;border:2px solid var(--card-ink);border-radius:2px;background:var(--card-shade);color:var(--white);box-shadow:3px 3px #020811}
.play-card.offense{--card-ink:#ff8878;--card-shade:#391f28}
.play-card.defense{--card-ink:#85cfff;--card-shade:#162e50}
button.play-card:hover,button.play-card:focus-visible{outline:2px solid var(--lime);outline-offset:2px}
button.play-card:active{transform:translateY(2px)}
button.play-card[aria-pressed="true"]{outline:2px solid var(--lime);outline-offset:2px}
.play-tabs{display:grid;grid-template-columns:1fr 1fr;margin:0 0 12px;border:2px solid #4a5866}
.play-tabs button{min-height:44px;padding:6px 4px;border:0;background:#474d55;color:var(--white);font:clamp(8px,2.5vw,11px)/1.5 'Press Start 2P',monospace}
.play-tabs button+button{border-left:2px solid #273743}
.play-tabs [data-play-tab="offense"][aria-pressed="true"]{background:#96373e}
.play-tabs [data-play-tab="special"][aria-pressed="true"]{background:#ffdd75;color:#101728}
.play-tabs button:focus-visible{outline:2px solid var(--lime);outline-offset:-3px}
.play-card.special{--card-ink:#ffdd75;--card-shade:#342b21}
#lock-play{margin-top:12px}
#lock-play:disabled{opacity:.6}
.card-side{display:block;color:var(--card-ink);font-size:14px;letter-spacing:.08em}
.card-name{display:block;font-size:clamp(19px,5vw,26px);line-height:1.05;margin:2px 0 7px;text-transform:uppercase}
.play-card canvas{display:block;width:100%;height:auto;image-rendering:pixelated;border:1px solid var(--card-ink)}
.card-description{display:block;font-size:16px;line-height:1.1;margin-top:6px}
.card-matchups{display:grid;gap:3px;margin-top:8px;padding-top:6px;border-top:1px solid #80b6d063}
.card-line{display:flex;justify-content:space-between;align-items:center;gap:4px;font-size:14px;line-height:1}
.card-line>span:first-child{flex-shrink:0}
.outcome{display:inline-flex;gap:3px;align-items:center;font-weight:bold;white-space:nowrap}
.dice-icon{display:inline-grid;place-items:center;min-width:1.15em;height:1.15em;border:1px solid #0a1020;box-shadow:1px 1px #020811;background:var(--die-color);color:#101728;font-size:.95em;font-weight:bold}
.die.rolled .face{font-size:clamp(12px,3.1vw,18px);overflow-wrap:anywhere}
.dice-red{--die-color:#ff8079}.dice-blue{--die-color:#83c8ff}.dice-yellow{--die-color:#ffdd75}.dice-white{--die-color:#f9f5e6}
.matchup-panel{border-color:#91aa69}
.matchup-outcome{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:12px;padding:8px 10px;background:#233825;border-left:3px solid var(--lime);font-size:18px}
.matchup-outcome .outcome{color:var(--lime);font-size:20px}
.matchup-choice{margin:8px 0 0;font-size:16px}
.locked-card{max-width:215px;margin:12px auto;text-align:left}
/* Arcade play resolution */
.resolution-field{position:relative;height:72px;margin:12px 0;border:2px solid #8ab4a0;background:repeating-linear-gradient(90deg,#193f34 0 9.5%,#497968 9.5% 10%);box-shadow:inset 0 0 0 4px #0d2422}
.resolution-track{position:absolute;inset:0 17px}
.resolution-start{position:absolute;top:0;bottom:0;left:var(--from);border-left:2px dashed #d7ff4670}
.resolution-marker{position:absolute;bottom:18px;left:var(--to);animation:field-travel var(--duration) linear var(--delay) both}
.resolution-sprite{display:block;transform:translateX(-50%) scaleX(var(--direction))}
.pixel-runner{position:relative;width:24px;height:26px;filter:drop-shadow(2px 2px #031018)}
.pixel-runner::before{content:'';position:absolute;top:0;left:7px;width:12px;height:8px;background:#ffdda1;box-shadow:0 3px #ff9e62}
.pixel-runner::after{content:'';position:absolute;left:5px;top:11px;width:15px;height:7px;background:var(--lime);box-shadow:0 3px #719b36}
.pixel-legs{position:absolute;left:7px;top:21px;width:5px;height:5px;background:#f5f6eb;box-shadow:8px 1px #f5f6eb}
.pixel-ball{position:absolute;z-index:1;right:0;top:14px;width:9px;height:6px;background:#f2aa6a;box-shadow:inset 0 2px #ffe2a9}
.resolution-moving .pixel-legs{animation:pixel-stride 145ms steps(2,end) infinite alternate}
.resolution-flight .resolution-sprite{animation:kick-arc var(--duration) ease-in-out var(--delay) both}
.resolution-flight .pixel-ball{top:auto;bottom:0;right:-4px}
@keyframes field-travel{from{left:var(--from)}to{left:var(--to)}}
@keyframes pixel-stride{to{transform:scaleX(-1)}}
@keyframes kick-arc{0%,100%{transform:translate(-50%,0)}50%{transform:translate(-50%,-27px)}}
@media(prefers-reduced-motion:reduce){
  .resolution-marker,.resolution-flight .resolution-sprite,.resolution-moving .pixel-legs,.result,.die.canroll{animation:none}
  .ball{transition:none}
}
/* Power cards and uses remaining */
.power .power-title,.power-title{display:flex;align-items:center;gap:8px}
.power-icon{display:inline-flex;position:relative;width:20px;height:20px;flex:0 0 20px;background:#161c2a;border:1px solid currentColor}
.power-icon::after{content:'';position:absolute;left:1px;top:1px;width:2px;height:2px;box-shadow:var(--pixels)}
.power-icon.offense,.power-chip.offense{color:#ff8580}
.power-icon.defense,.power-chip.defense{color:#83c8ff}
.power-icon.special,.power-chip.special{color:#ffdd75}
.power-tracker{border-top:1px solid var(--line);margin-top:10px;padding-top:8px}
.power-tracker .versus{margin:5px 0;flex-wrap:wrap;gap:6px}
.power-pips{display:inline-flex;gap:4px;margin-inline:5px}
.power-pip{width:10px;height:10px;background:var(--lime);border:1px solid var(--lime)}
.power-pip.used{background:transparent;border-color:var(--muted)}
.power-hand{display:flex;flex-wrap:wrap;gap:5px;margin-top:7px}
.power-chip{display:inline-flex;align-items:center;gap:5px;background:#131d2e;padding:3px 5px;font-size:14px}
.power-chip.used{color:var(--muted)}
.power-chip.used .power-icon{opacity:.5}
.power-chip.used .power-chip-name{text-decoration:line-through}
#power-notice:not(:empty){position:fixed;inset:0;z-index:12;display:grid;place-items:center;padding:20px;background:#020811eF}
#power-notice .panel{max-width:440px;width:100%;margin:0;text-align:center;border:3px solid var(--lime);box-shadow:7px 7px #66813d}
#power-notice h2{font-size:clamp(17px,4.2vw,25px);line-height:1.4;margin:12px 0}
#power-notice .power-icon{margin:auto}
.power-roll-box{border-color:var(--orange);background:#25232d}
/* Secondary match controls */
#passpower,#forfeit{border:1px solid #354759;background:#0c1e2b;color:var(--white);box-shadow:none}
#passpower{min-height:48px}
#forfeit{display:inline-flex;align-items:center;gap:5px;padding:0 8px;min-height:44px;font:9px 'Press Start 2P',monospace}
.match-header-controls{display:flex;align-items:center;gap:8px}
.control-x{color:var(--red);font:700 19px/1 'VT323',monospace}
.next-play-card .phase-title{margin-top:0}
@media(max-width:380px){.match-header-controls .status{display:none}}
/* Shared reactions stay outside the gameplay controls. */
.reaction-bar{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:10px 0 -6px}
.reaction-bar button{display:grid;place-items:center;min-width:0;min-height:44px;padding:0;border:1px solid #354759;border-radius:2px;background:#0c1e2b;font-size:21px}
.reaction-bar button:focus-visible{outline:2px solid var(--lime);outline-offset:2px}
.reaction-bar button:active{background:#20354b}
#reaction-layer{position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:7}
.floating-reaction{position:absolute;bottom:max(30px,env(safe-area-inset-bottom));font-size:42px;line-height:1;animation:reaction-rise 2s ease-out both}
@keyframes reaction-rise{0%{transform:translateY(0) scale(.8);opacity:0}15%{opacity:.95}65%{opacity:.9}100%{transform:translateY(-130px) scale(1.1);opacity:0}}
@keyframes reaction-fade{0%,60%{opacity:.9}100%{opacity:0}}
@media(prefers-reduced-motion:reduce){.floating-reaction{animation-name:reaction-fade}}
</style></head><body><main id="app"></main><div id="reaction-layer" aria-hidden="true"></div><div id="power-notice" tabindex="-1"></div><script>
const POWER_ICONS=${JSON.stringify(POWER_ICONS)},REACTIONS=${JSON.stringify(REACTIONS)};
const TEAM_PROFILES=${JSON.stringify(TEAM_PROFILES)},DIE_TYPES=${JSON.stringify(DIE_TYPES)};
const POWERS=${JSON.stringify(POWERS)},TEAMS=${JSON.stringify(TEAMS)},PLAYS=${JSON.stringify(PLAYS)},MATRIX=${JSON.stringify(MATRIX)};
${PLAY_ART_SCRIPT}
let room=null,player=0,busy=false,polling=false,pollFailures=0,toastTimer=null,forfeiting=false,playDraft=null,transitioning=false;
const PICK_WINDOW_MS=${PICK_WINDOW_MS},POWER_WINDOW_MS=${POWER_WINDOW_MS};
const app=document.querySelector('#app'),saved=JSON.parse(localStorage.getItem('cyberbowl-room')||'null');
const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const api=async(path,body)=>{const r=await fetch('/api/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...body,code:room?.code,player})});const d=await r.json();if(!r.ok)throw Error(d.error||'Something went wrong');if(room&&d.state?.code===room.code&&d.state.version>=room.version){const sameGame=d.state.gameVersion===room.gameVersion;room=d.state;if(sameGame)syncReactions();else render()}return d};
function toast(msg){let n=document.querySelector('.toast');if(n)n.remove();n=document.createElement('div');n.className='toast';n.textContent=msg;document.body.append(n);clearTimeout(toastTimer);toastTimer=setTimeout(()=>n.remove(),2300)}
function shell(content,action=''){return \`<header class="top"><div class="brand"><div class="brand-mark">CB</div><div class="brand-name">CYBERBOWL<small>8-BIT FOOTBALL · 1.0</small></div></div><div class="match-header-controls"><div class="status">● LIVE MATCH</div>\${action}</div></header>\${content}<footer class="foot">TWO PLAYERS · ONE FIELD · NO HUDDLE TOO LONG</footer>\`}
function landing(message=''){app.innerHTML=shell(\`\${message?\`<p class="panel" role="status">\${h(message)}</p>\`:''}<section class="hero"><div class="eyebrow">PICK YOUR PLAY. BEAT THE CLOCK.</div><h1>Call the<br><span>shot.</span></h1><p>Retro football strategy. Secret play cards. Big dice drama. Bring a friend into the game with one code.</p></section><section class="panel"><h2>Start a new match</h2><input class="field" id="name" maxlength="18" placeholder="Your player name" autocomplete="nickname"><button class="btn" id="create">Create game &amp; get a code</button><p class="hint">No account needed. Your friend joins with your 5-character code.</p></section><section class="panel"><h2>Join a match</h2><input class="field" id="joinname" maxlength="18" placeholder="Your player name" autocomplete="nickname"><input class="field" id="joincode" maxlength="5" placeholder="GAME CODE" style="text-transform:uppercase;letter-spacing:4px"><button class="btn secondary" id="join">Join the game</button></section>\`);
document.querySelector('#create').onclick=async()=>{try{busy=true;const r=await fetch('/api/create',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:document.querySelector('#name').value})});const d=await r.json();if(!r.ok)throw Error(d.error);player=d.player;room=d.state;save();render()}catch(e){toast(e.message)}finally{busy=false}};
document.querySelector('#join').onclick=async()=>{try{const r=await fetch('/api/join',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:document.querySelector('#joinname').value,code:document.querySelector('#joincode').value})});const d=await r.json();if(!r.ok)throw Error(d.error);room=d.state;player=d.player;save();render()}catch(e){toast(e.message)}};
}
function save(){localStorage.setItem('cyberbowl-room',JSON.stringify({code:room.code,player}))}
function inviteBox(){return \`<div class="eyebrow">GAME \${h(room.code)}</div><div class="codebox"><div><div class="hint">INVITE CODE</div><div class="code">\${h(room.code)}</div></div><button class="btn ghost" id="share" style="width:auto;min-height:40px;padding:9px 12px;font-size:14px">Share</button></div>\`}
function powerIcon(id){
  const [type,icon]=Object.entries(POWER_ICONS).find(([,icon])=>icon.cards.includes(id));
  const pixels=icon.pixels.flatMap((row,y)=>Array.from({length:8},(_,x)=>{
    const mask=1<<(7-x);
    if(!(row&mask))return null;
    const color=icon.laces?.[y]&mask?'#fff5e7':'currentColor';
    return (x*2)+'px '+(y*2)+'px '+color;
  }).filter(Boolean));
  return '<span class="power-icon '+type+'" aria-hidden="true" style="--pixels:'+pixels.join(',')+'"></span>';
}
function powerTitle(card){
  return '<b class="power-title">'+powerIcon(card.id)+h(card.name)+'</b>';
}
function powerTracker(){
  const counts=room.players.map(team=>{
    const pips=Array.from({length:2},(_,i)=>'<i class="power-pip'+(i<team.remainingPowers?'':' used')+'"></i>').join('');
    return '<span>'+h(team.name)+' <span class="power-pips" aria-hidden="true">'+pips+'</span>'+team.remainingPowers+'/2</span>';
  }).join('');
  const me=room.players[player];
  const hand=me.powers.map(id=>{
    const card=POWERS.find(p=>p.id===id);
    if(!card)return '';
    const used=me.used.includes(id);
    return '<span class="power-chip'+(used?' used':'')+'">'+powerIcon(id)+'<span class="power-chip-name">'+h(card.name)+'</span>'+(used?' · Used':'')+'</span>';
  }).join('');
  return '<div class="power-tracker" aria-label="Power-ups remaining"><small>POWER-UPS REMAINING</small><div class="versus">'+counts+
    '</div><div class="power-hand" aria-label="Your selected power-ups">'+hand+'</div></div>';
}
let powerNoticeKey=null,powerNoticeTimer;
function syncPowerNotice(){
  const event=room?.powerEvent;
  const key=event?room.code+':'+event.id:null;
  if(key===powerNoticeKey)return;
  powerNoticeKey=key;
  clearTimeout(powerNoticeTimer);
  const notice=document.querySelector('#power-notice');
  const dismiss=()=>{
    notice.innerHTML='';
    notice.removeAttribute('role');
    notice.removeAttribute('aria-modal');
    notice.removeAttribute('aria-labelledby');
    app.inert=false;
  };
  if(!event){dismiss();return;}
  app.inert=true;
  notice.setAttribute('role','dialog');
  notice.setAttribute('aria-modal','true');
  notice.setAttribute('aria-labelledby','activation-title');
  notice.innerHTML='<div class="panel">'+powerIcon(event.card)+'<h2 id="activation-title">'+
    h(room.players[event.player].name)+' played '+h(event.name)+'.</h2><p class="hint">'+h(event.effect)+'</p></div>';
  notice.focus();
  powerNoticeTimer=setTimeout(dismiss,event.remainingMs);
}
function selectedSetup(){const me=room.players[player],profile=TEAM_PROFILES[me.team];return \`<section class="panel">\${inviteBox()}<h2>Choose your team</h2><p class="hint">City teams only. Your opponent will choose a different team.</p><div class="team-grid">\${TEAMS.map(t=>\`<button class="team \${me.team===t?'selected':''}" data-team="\${h(t)}">\${h(t)}</button>\`).join('')}</div><div class="divider"></div>\${profile?\`<h2>\${h(me.team)}</h2><p class="hint">\${h(profile[0])}</p>\`:''}<h2>Pick two power cards</h2><p class="hint">\${profile?'Choose 2 of 3. A card is used once per half.':'Choose a city to see its power cards.'}</p><div class="powers">\${POWERS.filter(p=>profile?.slice(1).includes(p.id)).map(p=>\`<button class="power \${me.powers.includes(p.id)?'selected':''}" data-power="\${p.id}">\${powerTitle(p)}<small>\${p.detail}</small></button>\`).join('')}</div><button class="btn" id="ready" \${me.ready?'disabled':''}>\${me.ready?'You are ready ✓':'Lock in team & powers'}</button><div class="divider"></div>\${room.players.map((p,i)=>\`<div class="versus"><span>\${h(p.name||'Waiting for opponent')}</span><span class="vs">\${p.ready?\`READY · \${h(p.team)}\`:'CHOOSING…'}</span></div>\`).join('')}<p class="hint">\${room.players[1].name?'Both players lock in to continue.':'Share the code so your opponent can join.'}</p><button class="btn ghost" id="leave">Leave match</button></section>\`}
function setupTossSummary(){
  const toss=room.coinToss;
  if(!toss?.choice)return '';
  const first=room.quarterOpeners[0];
  return '<section class="panel"><h2>Coin toss result</h2><p class="hint">'+h(room.players[toss.caller].name)+' called '+h(toss.call)+
    '. The coin landed '+h(toss.face)+'. '+h(room.players[toss.winner].name)+
    (toss.choice==='receive'?' chose to receive in the first half.':' deferred to the second half.')+'</p><p class="hint">'+
    h(room.players[first].name)+' opens Q1 and Q2. '+h(room.players[1-first].name)+' opens Q3 and Q4.</p></section>';
}
function setup(){const joined=Boolean(room.players[1].name);app.innerHTML=shell(joined?\`<section class="hero" style="margin-top:23px"><div class="eyebrow">HEAD-TO-HEAD · INVITE ONLY</div><h1>Pick your<br><span>side.</span></h1><p>Choose your city and two power cards before kickoff.</p></section>\${setupTossSummary()}\${selectedSetup()}\`:'<section class="panel"><h2>Invite the away player</h2>'+inviteBox()+
    '<p class="hint">You’ll choose teams after they join.</p><button class="btn ghost" id="leave">Leave match</button></section>');document.querySelector('#share').onclick=async()=>{const url=location.href;try{if(navigator.share)await navigator.share({title:'Join my CyberBowl',text:\`Join my game with code \${room.code}\`,url});else{await navigator.clipboard.writeText(\`Join my CyberBowl: \${room.code} · \${url}\`);toast('Invite copied to clipboard')}}catch{}};document.querySelector('#leave').onclick=()=>exitMatch();if(!joined)return;document.querySelectorAll('[data-team]').forEach(b=>b.onclick=()=>{if(room.players[player].ready)return;if(room.players[player].team!==b.dataset.team)room.players[player].powers=[];room.players[player].team=b.dataset.team;render()});document.querySelectorAll('[data-power]').forEach(b=>b.onclick=()=>{if(room.players[player].ready)return;let a=room.players[player].powers||[],id=b.dataset.power;if(a.includes(id))a=a.filter(x=>x!==id);else if(a.length<2)a=[...a,id];else toast('Choose exactly two cards');room.players[player].powers=a;render()});document.querySelector('#ready').onclick=async()=>{try{if(!room.players[player].team||room.players[player].powers.length!==2)return toast('Choose a team and two power cards first');await api('setup',{team:room.players[player].team,powers:room.players[player].powers})}catch(e){toast(e.message)}}}
function scoreboard(){const a=room.players[0],b=room.players[1],off=room.players[room.offense],movingRight=room.offense===0,pct=Math.max(0,Math.min(100,movingRight?room.spot:100-room.spot));return \`<section class="scoreboard"><div class="scoretop"><span>QUARTER \${room.quarter}</span><span>POSSESSION \${room.possession+1} / 2</span></div><div class="scores"><div class="club \${room.offense===0?'off':''}">\${h(a.team||a.name)}<strong>\${room.score[0]}</strong></div><div class="dash">:</div><div class="club \${room.offense===1?'off':''}">\${h(b.team||b.name)}<strong>\${room.score[1]}</strong></div></div><div class="fieldbar"><div class="ball" style="left:\${pct}%"></div></div><div class="endlabels"><span>\${movingRight?'OWN GOAL':'GOAL LINE'}</span><span>50 YD</span><span>\${movingRight?'GOAL LINE':'OWN GOAL'}</span></div><div class="game-meta"><div class="metric"><small>DOWN</small><b>\${['','1ST','2ND','3RD','4TH'][room.down]||'1ST'}</b></div><div class="metric"><small>TO GO</small><b>\${Math.max(0,room.firstDown-room.spot)} YDS</b></div><div class="metric metric-spot"><small>AT THE</small><b>\${h(room.fieldPosition)}</b></div></div><div class="versus"><span>\${h(off.team)} has the ball</span><span class="vs">\${h(room.players[1-room.offense].team)} ON D</span></div>\${powerTracker()}</section>\`}
function dieIcon(die){
  const name=die==='white'?'Passing':die[0].toUpperCase()+die.slice(1);
  return '<span class="dice-icon dice-'+die+'" role="img" aria-label="'+name+' die" title="'+name+' die">'+(die==='white'?'W':name[0])+'</span>';
}
function outcomeChip(cell,compact=false){
  let label;
  if(cell==='choice')label=(compact?'15':'15 YDS')+' or '+dieIcon('yellow');
  else if(cell==='x')label=compact?'<abbr title="Incomplete">Inc.</abbr>':'Incomplete';
  else if(cell==='15'||cell==='5'||cell==='-5')label=(cell==='5'?'+5':cell==='-5'?'−5':cell)+(compact?'':' YDS');
  else label=(compact?'':'Roll ')+cell.split('+').map(dieIcon).join(' + ');
  return '<span class="outcome">'+label+'</span>';
}
function playCard(index,defense,interactive=false){
  const special={punt:['Punt','Kick deep downfield'],fieldGoal:['Field Goal','Kick through the posts']}[index];
  const descriptions=defense?['Cover the left edge','Cover the right edge','Close the short lanes','Protect the deep field']:
    ['Sweep outside left','Sweep outside right','Cut across underneath','Break deep upfield'];
  const title=special?special[0]:PLAYS[index];
  const stats=defense&&interactive?'<span class="card-matchups"><span class="card-side">VS OFFENSE</span>'+
    MATRIX[index].map((cell,i)=>'<span class="card-line"><span>'+PLAYS[i]+'</span>'+outcomeChip(cell,true)+'</span>').join('')+'</span>':'';
  const tag=interactive?'button':'article';
  const action=special?'data-special="'+index+'"':'data-play="'+title+'"';
  return '<'+tag+' class="play-card '+(special?'special':defense?'defense':'offense')+'"'+(interactive?' type="button" '+action:'')+'>'+
    '<span class="card-side">'+(special?'SPECIAL TEAMS':defense?'DEFENSE':'OFFENSE')+'</span><strong class="card-name">'+title+'</strong>'+
    '<canvas width="96" height="54" data-art="'+index+'" data-defense="'+defense+'" aria-hidden="true"></canvas>'+
    '<span class="card-description">'+(special?special[1]:descriptions[index])+'</span>'+stats+'</'+tag+'>';
}
function revealPanel(){
  if(!room.matchup)return '';
  const {offense,defense,cell,choice}=room.matchup;
  const chosen=choice?'<p class="matchup-choice">'+(choice==='15'?'Offense took 15 yards.':'Offense chose to roll '+dieIcon('yellow')+'.')+'</p>':'';
  return '<section class="panel matchup-panel"><h2>Matchup revealed</h2><div class="play-grid">'+
    playCard(offense,false)+playCard(defense,true)+'</div><div class="matchup-outcome"><span>Table outcome</span>'+
    outcomeChip(cell)+'</div>'+chosen+'</section>';
}
function currentPlayDraft(){
  if(playDraft?.code!==room.code||playDraft.player!==player||playDraft.start!==room.pickStartedAt){
    playDraft={code:room.code,player,start:room.pickStartedAt,tab:'offense',choices:{}};
  }
  return playDraft;
}
function selectedPlay(){
  const draft=currentPlayDraft();
  return draft.choices[draft.tab];
}
function playWindowClosed(){
  return Date.now()-room.pickStartedAt>=PICK_WINDOW_MS;
}
function updatePlayControls(){
  if(room?.phase!=='playing')return;
  const expired=playWindowClosed(),blocked=transitioning||expired;
  const selected=selectedPlay();
  document.querySelectorAll('[data-play]').forEach(button=>{
    button.disabled=blocked;
    button.setAttribute('aria-pressed',String(button.dataset.play===selected));
  });
  document.querySelectorAll('[data-special]').forEach(button=>{
    button.disabled=blocked;
    button.setAttribute('aria-pressed',String(button.dataset.special===selected));
  });
  document.querySelectorAll('[data-play-tab]').forEach(button=>button.disabled=blocked);
  const lock=document.querySelector('#lock-play');
  if(lock)lock.disabled=blocked||!selected;
  const status=document.querySelector('#pick-timeout');
  if(status)status.hidden=!expired;
}
async function playTransition(path,body){
  if(transitioning)return;
  transitioning=true;
  updatePlayControls();
  const next=document.querySelector('#next');
  if(next)next.disabled=true;
  try{await api(path,body);}
  catch(e){toast(e.message);}
  finally{
    transitioning=false;
    updatePlayControls();
    const nextButton=document.querySelector('#next');
    if(nextButton)nextButton.disabled=Boolean(room.nextReady?.[player]);
  }
}
function selectPlay(){
  const mine=room.picks?.[player],offense=player===room.offense;
  const secs=Math.max(0,Math.ceil((PICK_WINDOW_MS-(Date.now()-room.pickStartedAt))/1000));
  const header='<div class="phase-title"><h2>'+(offense?'Choose a play':'Choose a defense card')+
    '</h2><span class="clock">0:'+String(secs).padStart(2,'0')+'</span></div>';
  if(mine)return header+'<div class="wait"><b>PLAY LOCKED IN</b><p class="hint">Waiting for '+h(room.players[1-player].name)+
    ' to lock in.</p><div class="locked-card">'+playCard(PLAYS.indexOf(mine),!offense)+'</div></div>';
  const tab=currentPlayDraft().tab;
  const tabs=offense?'<div class="play-tabs" role="group" aria-label="Offensive play category">'+
    [['offense','OFFENSE'],['special','SPECIAL TEAMS']].map(([id,name])=>'<button type="button" data-play-tab="'+id+
      '" aria-pressed="'+(tab===id)+'">'+name+'</button>').join('')+'</div>':'';
  const choices=offense&&tab==='special'
    ? ['punt','fieldGoal'].map(id=>playCard(id,false,true)).join('')
    : PLAYS.map((_,i)=>playCard(i,!offense,true)).join('');
  return header+tabs+'<p class="hint">Highlight a '+(offense&&tab==='special'?'kick':'card')+
    ', then lock it in. Unlocked plays are chosen at random when the clock expires.</p>'+
    '<p class="hint" role="status" id="pick-timeout" hidden>Time expired. Waiting for the game to choose any unlocked plays.</p>'+
    '<div class="play-grid">'+choices+'</div><button type="button" class="btn" id="lock-play" disabled>Lock In Play</button>';
}
function powerPhase(){
  const secs=Math.max(0,POWER_WINDOW_MS/1000-Math.floor((Date.now()-room.powerStartedAt)/1000));
  const cards=POWERS.filter(card=>room.offeredPowers.includes(card.id));
  const options=cards.map(card=>card.id==='clutch'
    ? '<div class="power">'+powerTitle(card)+'<small>'+card.detail+'</small><div class="row">'+
      ['blue','red','yellow'].map(die=>'<button class="btn secondary" data-use="clutch" data-reroll="'+die+'" '+(secs?'':'disabled')+'>'+die+'</button>').join('')+'</div></div>'
    : '<button class="power" data-use="'+card.id+'" '+(secs?'':'disabled')+'>'+powerTitle(card)+'<small>'+card.detail+'</small></button>').join('');
  return '<div class="phase-title"><h2>Power play?</h2><span class="clock">0:'+String(secs).padStart(2,'0')+'</span></div>'+
    (cards.length?'<div class="powers">'+options+'</div><button class="btn ghost" id="passpower" '+(secs?'':'disabled')+'><span class="control-x" aria-hidden="true">×</span> Decline Power Cards</button>':
      '<div class="wait">Waiting for the power-up window to close…</div>');
}
function diceFaces(dice,rolls,rollers={}){
  const labels={blue:'BLUE',red:'RED',yellow:'YELLOW',white:'PASSING',yac:'YAC',breakBlue:'BREAK TACKLE',slipBlue:'SLIP THE TACKLE',extraRed:'STEEL TOE',returnYellow:'PUNT RETURN',fumbleWhite:'FUMBLE',blockWhite:'PUNT BLOCK',guaranteed:'GUARANTEED'};
  const passing={catch:'Catch','turn over':'Turnover',incomplete:'Incomplete'};
  return '<div class="rolls">'+dice.map(die=>{
    const face=rolls[die];
    const type=DIE_TYPES[die]??die;
    const label=die==='guaranteed'?labels[die]:dieIcon(type)+' '+labels[die]+' DIE';
    if(face===undefined){
      if(rollers[die]===player)return '<button class="die canroll" data-die="'+die+'"><span class="face">TAP TO ROLL</span><small>'+label+'</small></button>';
      return '<button class="die" disabled><span class="face">WAITING</span><small>'+label+'</small></button>';
    }
    const display=type==='white'?passing[face]:face+' YDS';
    return '<div class="die rolled"><span class="face">'+h(display)+'</span><small>'+label+'</small></div>';
  }).join('')+'</div>';
}
function diceRecap(){
  const {rolls,total,originalWhite}=room.diceReveal;
  return '<div role="status"><h2>Dice results</h2>'+diceFaces(Object.keys(rolls),rolls)+(originalWhite?'<p class="hint">Star Receiver changed '+(originalWhite==='turn over'?'Turnover':'Incomplete')+' to Catch.</p>':'')+
    '<div class="matchup-outcome"><span>Distance total</span><strong class="outcome">'+total+' YDS</strong></div></div>';
}
function originalPowerResult(play){
  const {originalRolls:rolls,special,spot}=play;
  const white=rolls.white,cell=room.matchup?.cell;
  const pending=(room.phase==='rolling'?room.pendingDice:[]).some(die=>!Object.hasOwn(play.bonusDice,die)&&rolls[die]===undefined);
  if(pending)return 'Waiting for the original play dice.';
  const total=Object.values(rolls).reduce((n,face)=>n+(typeof face==='number'?face:0),0);
  if(white==='turn over')return 'Turnover · '+total+'-yard pass distance';
  if(white==='incomplete'||cell==='x')return 'Incomplete pass';
  if(special==='fieldGoal'&&Object.keys(rolls).length)return (total>=100-spot?'Field goal good':'Field goal missed')+' · '+total+' yards';
  if(special==='punt'&&Object.keys(rolls).length)return total+'-yard punt'+(spot+total>=100?' · Touchback':'');
  if(Object.keys(rolls).length)return total+'-yard '+(white==='catch'?'catch':'play');
  if(cell==='5'||cell==='-5')return cell==='5'?'5-yard gain':'5-yard loss';
  if(cell==='choice')return '15 yards or yellow die · original pass not played';
  return special==='punt'?'Original punt replaced before rolling':'Original play replaced before rolling';
}
function powerPlayPanels(){
  const play=room.powerPlay;
  const card=POWERS.find(card=>card.id===play.card);
  const normalDice=[...new Set([...Object.keys(play.originalRolls),...(room.phase==='rolling'?room.pendingDice:[])])]
    .filter(die=>Object.hasOwn(play.originalRolls,die)||!Object.hasOwn(play.bonusDice,die));
  const bonus=Object.keys(play.bonusDice);
  const normal='<section class="panel"><h2>Original Play Result</h2><p class="hint">'+h(originalPowerResult(play))+'</p>'+
    (normalDice.length?diceFaces(normalDice,play.originalRolls,room.diceRollers):'')+'</section>';
  const bonusPanel=bonus.length?'<section class="panel power-roll-box"><h2>Power-Up Roll</h2>'+powerTitle(card)+
    '<p class="hint">'+h(room.players[play.bonusDice[bonus[0]]].name)+' rolls.</p>'+diceFaces(bonus,play.bonusRolls,room.diceRollers)+'</section>':'';
  return normal+bonusPanel+'<section class="panel"><h2>Power-Up Effect</h2>'+powerTitle(card)+'<p class="hint">'+
    h(room.result?.powerImpact||play.effect)+'</p></section>';
}
function rolling(){
  const canRoll=room.pendingDice.some(die=>room.rolls[die]===undefined&&room.diceRollers[die]===player);
  const hint=canRoll?'Tap each glowing die to roll.':'Waiting for your opponent to roll.';
  return '<div class="phase-title"><h2>Roll the dice</h2><span class="clock">SHARED ROLL</span></div>'+
    '<p class="hint">'+hint+'</p>'+diceFaces(room.pendingDice,room.rolls,room.diceRollers);
}
function exitMatch(message=''){
  localStorage.removeItem('cyberbowl-room');
  room=null;
  syncPowerNotice();
  syncReactions();
  pollFailures=0;
  landing(message);
}
async function forfeitMatch(){
  if(forfeiting||!room||room.phase==='over')return;
  const opponent=room.players[1-player];
  if(!window.confirm('Forfeit and exit? '+(opponent.team||opponent.name)+' will win this match.'))return;
  forfeiting=true;
  const button=document.querySelector('#forfeit');
  button.disabled=true;
  try{
    const {state}=await api('forfeit',{});
    exitMatch(state.forfeitedBy===undefined?'This match had already ended.':state.result.note);
  }catch(e){toast(e.message);}
  finally{
    forfeiting=false;
    const currentButton=document.querySelector('#forfeit');
    if(currentButton)currentButton.disabled=false;
  }
}
let readyClockKey=null,readyClockEnd=0;
function readySeconds(){
  const key=room.code+':'+(room.resultId??room.version);
  if(key!==readyClockKey){
    readyClockKey=key;
    readyClockEnd=Date.now()+room.readyRemainingMs;
  }
  return Math.max(0,Math.ceil((readyClockEnd-Date.now())/1000));
}
function nextPlayControls(){
  if(room.phase!=='result')return '';
  const statuses=room.players.map((team,index)=>room.nextReady?.[index]?h(team.name)+': Ready':'Waiting for '+h(team.name));
  const seconds=readySeconds();
  return '<section class="panel next-play-card"><div class="phase-title"><h2>Get ready</h2>'+
    '<span class="clock" aria-label="Ready timer">0:'+String(seconds).padStart(2,'0')+'</span></div>'+
    '<div class="versus" role="status">'+statuses.map(status=>'<span>'+status+'</span>').join('')+
    '</div><button class="btn" id="next" '+(room.nextReady?.[player]?'disabled':'')+'>Call Next Play</button></section>';
}
function quitControl(){
  return '<button type="button" id="forfeit" aria-label="Quit match" '+(forfeiting?'disabled':'')+
    '><span class="control-x" aria-hidden="true">×</span> QUIT</button>';
}
function resolutionDetails(){
  if(!['matchupReveal','power','choice','rolling','diceReveal'].includes(room.phase))return '';
  const dice=room.powerPlay?powerPlayPanels():room.diceReveal&&room.phase!=='diceReveal'
    ?'<section class="panel">'+diceRecap()+'</section>':'';
  return revealPanel()+dice;
}
function playAnimationPanel(){
  const {from,to,direction,flight,duration,elapsed}=room.playAnimation;
  const delay=room.powerEvent?.remainingMs??-Math.min(duration,elapsed);
  const style='--from:'+from+'%;--to:'+to+'%;--direction:'+direction+
    ';--duration:'+duration+'ms;--delay:'+delay+'ms';
  const motion=flight?' resolution-flight':from!==to?' resolution-moving':'';
  const sprite=flight?'<span class="pixel-ball"></span>':
    '<span class="pixel-runner"><span class="pixel-legs"></span><span class="pixel-ball"></span></span>';
  return '<h2>Play in motion</h2><div class="resolution-field'+motion+'" aria-hidden="true" style="'+style+'">'+
    '<div class="resolution-track"><span class="resolution-start"></span><div class="resolution-marker">'+
    '<div class="resolution-sprite">'+sprite+'</div></div></div></div>';
}
function resultPanel(){let r=room.result||{};return \`<div class="result"><div class="result-tag">\${room.powerPlay||room.phase==='over'?'Final Result':'PLAY RESULT'}</div><h1>\${h(r.headline||'PLAY COMPLETE')}</h1><p>\${h(r.note||\`\${r.yards>0?'Ball moves forward':r.yards<0?'Ball moves back':'Ball stays put'}\${r.yards?\` · \${Math.abs(r.yards)} yards\`:''}\`)}</p>\${r.powerImpact?\`<p>\${h(r.powerImpact)}</p>\`:''}</div>\`}
let reactionRoom=null;
const seenReactions=new Set();
function syncReactions(){
  const layer=document.querySelector('#reaction-layer');
  if(reactionRoom!==room?.code){
    reactionRoom=room?.code;
    seenReactions.clear();
    layer.replaceChildren();
  }
  for(const event of room?.reactions??[]){
    const key=event.player+':'+event.id;
    if(seenReactions.has(key)||!Object.hasOwn(REACTIONS,event.emoji))continue;
    seenReactions.add(key);
    const reaction=document.createElement('span');
    reaction.className='floating-reaction';
    reaction.textContent=event.emoji;
    const offset=8+(parseInt(event.id.slice(-2),16)%18);
    reaction.style[event.player===0?'left':'right']=offset+'%';
    layer.append(reaction);
    setTimeout(()=>reaction.remove(),2000);
  }
}
function reactionBar(){
  return '<div class="reaction-bar" role="group" aria-label="Match reactions">'+Object.entries(REACTIONS).map(([emoji,label])=>
    '<button type="button" data-reaction="'+emoji+'" aria-label="'+label+'">'+emoji+'</button>').join('')+'</div>';
}
function game(){syncPowerNotice();syncReactions();let inside='';if(room.phase==='playing')inside=selectPlay();else if(room.phase==='power')inside=powerPhase();else if(room.phase==='choice')inside=player===room.offense?\`<div class="phase-title"><h2>Take the points?</h2><span class="clock">YOUR CALL</span></div><p class="hint">This matchup gives offense a choice: bank 15 yards or risk the yellow die.</p><div class="row"><button class="btn" data-choice="15">Take 15 yards</button><button class="btn secondary" data-choice="yellow">\${dieIcon("yellow")} Roll yellow</button></div>\`:\`<div class="wait"><span class="spin">◌</span><b>OFFENSE HAS THE CHOICE</b><p class="hint">Take a guaranteed 15 yards or roll the yellow die.</p></div>\`;else if(room.phase==='rolling'&&!room.powerPlay)inside=rolling();else if(room.phase==='diceReveal'&&!room.powerPlay)inside=diceRecap();else if(room.phase==='animating')inside=playAnimationPanel();else if(room.phase==='result'||room.phase==='over')inside=resultPanel();
app.innerHTML=shell(\`<section class="hero" style="margin:18px 0 10px"><div class="eyebrow">\${h(room.code)} · \${room.phase==='over'?'FINAL':\`QUARTER \${room.quarter}\`}</div><h1 style="font-size:43px">Drive <span>on.</span></h1></section>\${scoreboard()}\${resolutionDetails()}\${inside?\`<section class="panel">\${inside}</section>\`:''}\${nextPlayControls()}\${room.phase==='over'?\`<div class="panel"><h2>\${room.winner==='TIE'?'IT’S A TIE':\`\${h(room.players[room.winner]?.team)} WINS!\`}</h2><button class="btn ghost" id="home">Exit match</button></div>\`:''}\${reactionBar()}<section class="panel"><div class="eyebrow">GAME FEED</div><div class="log">\${(room.log||[]).map(x=>\`<div>\${h(x.message)}</div>\`).join('')||'<div>Kickoff is almost here…</div>'}</div></section>\`,room.phase==='over'?'':quitControl());
document.querySelectorAll('[data-reaction]').forEach(button=>button.onclick=async()=>{
  try{await api('reaction',{emoji:button.dataset.reaction,id:crypto.randomUUID()});}
  catch(e){toast(e.message);}
});
document.querySelectorAll('[data-art]').forEach(canvas=>drawPlayArt(canvas,canvas.dataset.art,canvas.dataset.defense==='true'));
const selectionCode=room.code,selectionStart=room.pickStartedAt;
const activeSelection=()=>room?.phase==='playing'&&room.code===selectionCode&&room.pickStartedAt===selectionStart&&!transitioning&&!playWindowClosed();
const highlight=button=>{
  if(!activeSelection()||room.picks?.[player])return;
  const draft=currentPlayDraft();
  draft.choices[draft.tab]=button.dataset.play??button.dataset.special;
  updatePlayControls();
};
document.querySelectorAll('[data-play]').forEach(button=>button.onclick=()=>highlight(button));
document.querySelectorAll('[data-special]').forEach(button=>button.onclick=()=>highlight(button));
document.querySelectorAll('[data-play-tab]').forEach(button=>button.onclick=()=>{
  if(!activeSelection()||room.offense!==player||room.picks?.[player])return;
  const draft=currentPlayDraft(),tab=button.dataset.playTab;
  if(draft.tab===tab)return;
  draft.tab=tab;
  game();
  document.querySelector('[data-play-tab="'+tab+'"]').focus({preventScroll:true});
});
const lock=document.querySelector('#lock-play');
if(lock)lock.onclick=()=>{
  if(!activeSelection()||room.picks?.[player])return;
  const play=selectedPlay();
  if(!play)return;
  if(currentPlayDraft().tab==='special')return playTransition('special',{action:play,pickStartedAt:selectionStart});
  return playTransition('pick',{play,pickStartedAt:selectionStart});
};
updatePlayControls();
if(room.phase==='power'){
  const powerWindowId=room.powerWindowId,powerStartedAt=room.powerStartedAt;
  const submitPower=(id,die)=>{
    if(room?.phase==='power'&&room.powerWindowId===powerWindowId&&Date.now()-powerStartedAt<POWER_WINDOW_MS){
      return playTransition('power',{id,die,powerWindowId,powerStartedAt});
    }
  };
  document.querySelectorAll('[data-use]').forEach(button=>button.onclick=()=>submitPower(button.dataset.use,button.dataset.reroll));
  const decline=document.querySelector('#passpower');
  if(decline)decline.onclick=()=>submitPower(null);
}
document.querySelectorAll('[data-die]').forEach(b=>b.onclick=async()=>{try{await api('roll',{die:b.dataset.die})}catch(e){toast(e.message)}});document.querySelectorAll('[data-choice]').forEach(b=>b.onclick=async()=>{try{await api('choose',{choice:b.dataset.choice})}catch(e){toast(e.message)}});const nx=document.querySelector('#next');
const resultId=room.resultId??room.version;
if(nx){
  nx.disabled=transitioning||Boolean(room.nextReady?.[player]);
  nx.onclick=event=>{
    event.preventDefault();
    event.stopPropagation();
    if(room?.phase==='result'&&room.code===selectionCode&&(room.resultId??room.version)===resultId&&!room.nextReady?.[player]){
      return playTransition('next',{resultId});
    }
  };
}const home=document.querySelector('#home');if(home)home.onclick=()=>exitMatch();const forfeit=document.querySelector('#forfeit');if(forfeit)forfeit.onclick=forfeitMatch;}
function coinTossScreen(){
  const toss=room.coinToss;
  let content;
  if(!toss){
    content=player===1
      ? '<p class="hint">Call heads or tails. The winner chooses which half to open on offense.</p><div class="row"><button class="btn" data-toss="heads">Heads</button><button class="btn secondary" data-toss="tails">Tails</button></div>'
      : '<div class="wait">Waiting for '+h(room.players[1].name)+' to call heads or tails.</div>';
  }else if(!toss.face){
    content='<div class="result" role="status"><div class="result-tag">'+h(room.players[toss.caller].name)+
      ' called</div><h1>'+h(toss.call)+'</h1><p>The coin will flip in a moment.</p></div>';
  }else{
    const winner=room.players[toss.winner];
    content='<div class="result" role="status"><div class="result-tag">'+h(room.players[toss.caller].name)+' called '+h(toss.call)+'</div><h1>'+h(toss.face)+'</h1><p>'+h(winner.name)+' wins the toss.</p></div>';
    content+=toss.choice?setupTossSummary()+'<p class="hint" role="status">Kickoff is next.</p>':player===toss.winner
      ? '<p class="hint">Choose when your team opens on offense.</p><div class="row"><button class="btn" data-toss-choice="receive">Receive first</button><button class="btn secondary" data-toss-choice="defer">Defer to second half</button></div>'
      : '<div class="wait">Waiting for '+h(winner.name)+' to choose which half to open.</div>';
  }
  const matchup=room.players.map(p=>h(p.team||p.name)).join(' vs ');
  app.innerHTML=shell('<section class="panel"><h2>Coin toss</h2><p class="hint">'+matchup+'</p>'+content+'</section>',quitControl());
  const bind=(selector,path,key,dataset)=>document.querySelectorAll(selector).forEach(button=>button.onclick=async()=>{
    button.disabled=true;
    try{await playTransition(path,{[key]:button.dataset[dataset]});}
    finally{button.disabled=false;}
  });
  bind('[data-toss]','toss','call','toss');
  bind('[data-toss-choice]','toss-choice','choice','tossChoice');
  document.querySelector('#forfeit').onclick=forfeitMatch;
}
function matchRecovery(session,message){
  app.innerHTML=shell('<section class="panel"><h2>Couldn’t load match</h2><p class="hint" role="alert">'+h(message)+
    '</p><div class="row"><button class="btn" id="retry-match">Retry connection</button><button class="btn secondary" id="match-home">Back to home</button></div></section>');
  document.querySelector('#retry-match').onclick=()=>resumeMatch(session);
  document.querySelector('#match-home').onclick=()=>exitMatch();
}
function render(){
  if(!room)return landing();
  if(room.phase==='lobby')setup();
  else if(room.phase==='coinToss')coinTossScreen();
  else if(['playing','matchupReveal','power','choice','rolling','diceReveal','animating','result','over'].includes(room.phase))game();
  else matchRecovery({code:room.code,player},'The match returned an unrecognized phase. Retry, or go home and check the code.');
}
async function readMatch({code,player}){
  const r=await fetch('/api/state?code='+encodeURIComponent(code)+'&player='+player,{signal:AbortSignal.timeout(6000)});
  if(r.status===404)throw Error('This match code was not found. Check the code or start a new game.');
  if(!r.ok)throw Error('The game server couldn’t load this match. Check your connection and retry.');
  const {state}=await r.json();
  if(state?.code!==code||!state.players?.[player]?.name)throw Error('Your player slot could not be loaded. Check the game code and retry.');
  return state;
}
async function resumeMatch(session){
  if(polling)return;
  polling=true;
  app.innerHTML=shell('<section class="panel"><p role="status">Connecting to your match…</p></section>');
  try{
    const state=await readMatch(session);
    room=state;
    player=session.player;
    pollFailures=0;
    render();
  }catch(e){
    room=null;
    matchRecovery(session,e.name==='TimeoutError'?'The connection timed out. Check your connection and retry.':e.message);
  }finally{polling=false;}
}
async function poll(){
  if(polling||!room)return;
  polling=true;
  const session={code:room.code,player};
  try{
    const fresh=await readMatch(session);
    if(room?.code!==session.code||player!==session.player)return;
    const recovered=pollFailures>=3;
    pollFailures=0;
    if(fresh.version>room.version||recovered){
      const local=room.players[player];
      if(fresh.phase==='lobby'&&room.phase==='lobby'&&!local.ready&&!fresh.players[player].ready){
        fresh.players[player].team=local.team;fresh.players[player].powers=local.powers;
      }
      const sameGame=fresh.gameVersion===room.gameVersion;
      room=fresh;save();
      if(sameGame&&!recovered)syncReactions();else render();
    }
  }catch{
    if(room?.code===session.code&&++pollFailures===3){
      matchRecovery(session,'The connection to this match was lost. Check your connection and retry.');
    }
  }finally{polling=false;}
}
if(saved)resumeMatch(saved);else landing();
setInterval(poll,900);
setInterval(()=>{
  const clock=document.querySelector('.clock');
  if(!clock||!room)return;
  if(room.phase==='result'){
    clock.textContent='0:'+String(readySeconds()).padStart(2,'0');
    return;
  }
  if(!['playing','power'].includes(room.phase))return;
  const total=room.phase==='playing'?PICK_WINDOW_MS:POWER_WINDOW_MS;
  const start=room.phase==='playing'?room.pickStartedAt:room.powerStartedAt;
  const seconds=Math.max(0,Math.ceil((total-(Date.now()-start))/1000));
  clock.textContent='0:'+String(seconds).padStart(2,'0');
  if(room.phase==='playing'&&seconds===0)updatePlayControls();
  if(room.phase==='power'&&seconds===0){
    document.querySelectorAll('[data-use]').forEach(button=>button.disabled=true);
    const decline=document.querySelector('#passpower');
    if(decline)decline.disabled=true;
  }
},250);
if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
</script></body></html>`;

const MANIFEST={name:'CyberBowl',short_name:'CyberBowl',description:'A head-to-head retro football card battle',start_url:'/',display:'standalone',orientation:'portrait',background_color:'#07111f',theme_color:'#07111f',icons:[{src:'/icon.svg',sizes:'any',type:'image/svg+xml',purpose:'any maskable'}]};
const SW=`const CACHE='cyberbowl-v1';self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(['/','/manifest.webmanifest','/icon.svg']))));self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).pathname.startsWith('/api/'))return;e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(CACHE).then(x=>x.put(e.request,c));return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match('/'))))});`;
const ICON=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="26" fill="#c8f169"/><path d="M22 32h84v64H22z" fill="#0b1723"/><path d="M28 42h72M28 56h72M28 70h72M28 84h72" stroke="#6fe6e1" stroke-width="3"/><path d="M58 49l20 15-20 15z" fill="#ff875d"/><circle cx="59" cy="64" r="3" fill="#f5f6eb"/></svg>`;
export default {async fetch(request,env){const url=new URL(request.url);try{if(url.pathname.startsWith('/api/'))return await api(request,env,url);if(url.pathname==='/manifest.webmanifest')return new Response(JSON.stringify(MANIFEST),{headers:{'content-type':'application/manifest+json','cache-control':'public,max-age=3600'}});if(url.pathname==='/sw.js')return new Response(SW,{headers:{'content-type':'application/javascript','service-worker-allowed':'/','cache-control':'no-cache'}});if(url.pathname==='/icon.svg')return new Response(ICON,{headers:{'content-type':'image/svg+xml','cache-control':'public,max-age=86400'}});return new Response(HTML,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-cache'}})}catch(e){return json({error:'The game server had a hiccup. Please retry.'},500)}}};
