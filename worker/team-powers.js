export const TEAM_PROFILES = {
  'New York':['Aggressive Defense','stuffed','sack','clutch'],
  Indianapolis:['Power Run Game','break','slip','return'],
  Seattle:['Well Balanced','scramble','tipped','steel'],
  'Los Angeles':['Hard to Tackle','break','catch','return'],
  'San Francisco':['High-Powered Passing','catch','star','tipped'],
  Cleveland:['All-Around Playmakers','star','scramble','steel'],
  Miami:['Special Teams Edge','catch','punt','clutch'],
  Washington:['Dominant Defense','stuffed','coverage','block'],
  Chicago:['Strong Defense & Star Receivers','star','stuffed','block'],
  Denver:['Explosive Quarterback','catch','scramble','sack'],
  Dallas:['Elusive Run Game','break','slip','punch'],
  Minnesota:['Passing Attack & Run Defense','catch','stuffed','punt']
};

export const POWERS = [
  {id:'break',name:'Break Tackle',detail:'Roll blue and add it to the run.'},
  {id:'catch',name:'Yards After Catch',detail:'Roll red and add it to the completed pass.'},
  {id:'star',name:'Star Receiver',detail:'Change an Incomplete or Turnover on the white die to Catch.'},
  {id:'scramble',name:'QB Scramble',detail:'Replace the pass with a 5-yard run.'},
  {id:'slip',name:'Slip the Tackle',detail:'Replace a 5-yard run loss with a blue roll.'},
  {id:'stuffed',name:'Run Stuffed',detail:'Stop the run for no gain.'},
  {id:'coverage',name:'Double Coverage',detail:'Force an incomplete pass.'},
  {id:'sack',name:'QB Sack',detail:'Replace the pass with a 3-yard loss.'},
  {id:'punch',name:'Punch the Ball',detail:'Roll white. Turnover forces a fumble at the end of the run.'},
  {id:'tipped',name:'Ball Tipped',detail:'Defense forces a white-die pass check.'},
  {id:'steel',name:'Steel Toe',detail:'Add an extra red die to the field goal.'},
  {id:'clutch',name:'Clutch Kicker',detail:'Choose one distance die to reroll before the kick is settled.'},
  {id:'punt',name:'Punt Specialist',detail:'Make the receiving team start at its own 5.'},
  {id:'return',name:'Punt Return',detail:'Roll yellow for return yards on a punt that stays in play.'},
  {id:'block',name:'Punt Block',detail:'Roll white. Turnover gives the receiving team the ball at the line of scrimmage.'}
];

export const POWER_ICONS = {
  offense:{
    cards:['break','catch','star','scramble','slip'],
    pixels:[0,24,126,255,255,126,24,0],
    laces:[0,0,36,60,36,0,0,0]
  },
  defense:{cards:['stuffed','coverage','sack','punch','tipped'],pixels:[0,120,108,102,102,108,120,0]},
  special:{cards:['steel','clutch','punt','return','block'],pixels:[24,24,126,60,60,102,66,0]}
};
