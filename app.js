(function(){
// Google Apps Script web app URL (the data API in front of the Google Sheet).
const API = 'https://script.google.com/macros/s/AKfycbwISNLV-rWSqoPsJJw5xcMxPxbXF8bgToHw9ihYwATLWEWGe1nd66FxMOGN0i0ExHGuTQ/exec';

const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const MONL=['January','February','March','April','May','June','July','August','September','October','November','December'];
const DEFAULT={title:'Lads Golf Weekend',tagline:'Tick the weekends you can do. In or out. No nice-to-haves.',startMonth:'2027-01',months:3,locked:null,draw:null};
const GROUP_NAMES=['The Early Doors','The Back Nine','The Nineteenth','The Shank Redemption','The Sandbaggers','The Mulligans'];
const CONFIGURED=/^https:\/\/script\.google\.com\//.test(API);
let ev={...DEFAULT}, players=[], venues=[], loaded=false, unreachable=false;
let me=null; try{me=localStorage.getItem('golf-me')}catch(e){}
const $=id=>document.getElementById(id);

function h(tag,attrs,...kids){const el=document.createElement(tag);for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;if(k==='class')el.className=v;else if(k==='text')el.textContent=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);else el.setAttribute(k,v===true?'':v);}for(const c of kids.flat()){if(c==null||c===false)continue;el.append(c instanceof Node?c:document.createTextNode(String(c)));}return el;}

function weekends(start,months){const [y,m]=String(start||DEFAULT.startMonth).split('-').map(Number);const s=new Date(Date.UTC(y,m-1,1)),e=new Date(Date.UTC(y,m-1+Number(months||3),1));const d=new Date(s);while(d.getUTCDay()!==6)d.setUTCDate(d.getUTCDate()+1);const out=[];while(d<e){const sat=new Date(d),sun=new Date(d);sun.setUTCDate(sun.getUTCDate()+1);out.push({key:sat.toISOString().slice(0,10),sat,sun});d.setUTCDate(d.getUTCDate()+7);}return out;}
function wkLabel(w){const a=w.sat,b=w.sun;return a.getUTCMonth()===b.getUTCMonth()?`${a.getUTCDate()}–${b.getUTCDate()} ${MON[a.getUTCMonth()]}`:`${a.getUTCDate()} ${MON[a.getUTCMonth()]} – ${b.getUTCDate()} ${MON[b.getUTCMonth()]}`;}
function wkFromKey(k){const sat=new Date(k+'T00:00:00Z');const sun=new Date(sat);sun.setUTCDate(sun.getUTCDate()+1);return {key:k,sat,sun};}
function val(p,k){const v=p.avail&&p.avail[k];return v==='in'||v==='out'?v:'';}

let toastT;function toast(msg){const t=$('toast');t.textContent=msg;t.hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>t.hidden=true,2800);}
function arm(btn,label,fn){if(btn.dataset.armed){delete btn.dataset.armed;fn();return;}btn.dataset.armed='1';const old=btn.textContent;btn.textContent=label;btn.classList.add('armed');setTimeout(()=>{if(btn.isConnected&&btn.dataset.armed){delete btn.dataset.armed;btn.textContent=old;btn.classList.remove('armed');}},4000);}
function guard(){if(!CONFIGURED){toast('The planner is not connected to its sheet yet.');return false;}return true;}
function nameOf(id){const p=players.find(x=>x.id===id);return p?p.name:'Someone';}
function slug(s){return s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,20)||'x';}
function rid(){return Math.random().toString(36).slice(2,7);}

/* ---------- data: Google Sheet via Apps Script ---------- */
function applyState(j){
  ev={...DEFAULT,...(j.event||{})};
  players=(j.players||[]).map(p=>({...p,avail:{...(p.avail||{})}}));
  venues=(j.venues||[]).map(v=>({...v,votes:{...(v.votes||{})}}));
  loaded=true;unreachable=false;render();
}
// Changes queue up and go to the Sheet together: one request carries every tap made
// while the previous request was in flight, so a burst of ticks costs one round trip.
let queue=[],inflight=false,flushT=null,failed=false;
const sameCell=(a,b)=>a.op==='avail'&&b.op==='avail'&&a.player===b.player&&a.date===b.date;
function send(op){
  if(!guard())return;
  queue=queue.filter(q=>!sameCell(q,op));
  queue.push(op);
  setSync();
  clearTimeout(flushT);flushT=setTimeout(flush,350);
}
async function flush(leaving){
  clearTimeout(flushT);
  if(inflight||!queue.length)return;
  const ops=queue;queue=[];inflight=true;setSync();
  try{
    const r=await fetch(API,{method:'POST',body:JSON.stringify({ops}),keepalive:!!leaving});
    const j=await r.json();
    if(!j.ok)throw new Error(j.error||'save failed');
    failed=false;
    if(!queue.length)applyState(j);
  }catch(e){
    failed=true;
    queue=ops.filter(o=>!queue.some(q=>sameCell(q,o))).concat(queue);
    flushT=setTimeout(flush,4000);
  }finally{
    inflight=false;setSync();
    if(queue.length&&!failed)flush();
  }
}
function setSync(){
  const el=$('sync');if(!el)return;
  if(failed){el.className='sync err';el.textContent='Not saved yet, retrying…';}
  else if(inflight||queue.length){el.className='sync saving';el.textContent='Saving…';}
  else if(loaded&&CONFIGURED){el.className='sync';el.textContent='All saved ✓';}
  else el.textContent='';
}
window.addEventListener('beforeunload',e=>{if(inflight||queue.length){flush(true);e.preventDefault();e.returnValue='';}});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flush(true);});
window.addEventListener('pagehide',()=>flush(true));
async function refresh(){
  if(!CONFIGURED){loaded=true;render();return;}
  if(inflight||queue.length)return;
  try{const r=await fetch(API);const j=await r.json();if(inflight||queue.length)return;if(j.ok)applyState(j);else throw 0;}
  catch(e){unreachable=true;loaded=true;render();}
}

function stats(wks){return wks.map(w=>{let i=0,o=0;const waiting=[];for(const p of players){const v=val(p,w.key);if(v==='in')i++;else if(v==='out')o++;else waiting.push(p.name);}return {w,in:i,out:o,waiting};});}
function saveEvent(patch){ev={...ev,...patch};render();send({op:'event',patch});}

/* ---------- render ---------- */
function render(){
  const wks=weekends(ev.startMonth,ev.months);
  $('title').textContent=ev.title||DEFAULT.title;
  document.title=ev.title||DEFAULT.title;
  $('tagline').textContent=ev.tagline||'';
  const st=$('status');
  if(ev.locked){const w=wkFromKey(ev.locked);const days=Math.ceil((w.sat-Date.now())/86400000);st.className='status locked';st.textContent=`⚑ Locked in: Sat ${wkLabel(w)} ${w.sat.getUTCFullYear()}`+(days>0?` · ${days} days to go`:'');}
  else{st.className='status';st.textContent='Date TBC: fill in the card';}

  const n=$('notice');n.replaceChildren();
  if(!CONFIGURED)n.append(h('div',{class:'notice',text:'Not connected to the Google Sheet yet, so nothing will save.'}));
  else if(unreachable)n.append(h('div',{class:'notice',text:"Can't reach the planner right now. Check your signal; it'll retry by itself."}));

  const who=$('who');who.replaceChildren(h('span',{class:'lbl',text:"I'm"}));
  for(const p of players)who.append(h('button',{class:'chip',type:'button','aria-pressed':String(p.id===me),onclick:()=>{me=p.id===me?null:p.id;try{me?localStorage.setItem('golf-me',me):localStorage.removeItem('golf-me')}catch(e){}render();}},p.name));
  const addBtn=h('button',{class:'chip add',type:'button',onclick:()=>{addBtn.replaceWith(addForm);addForm.querySelector('input').focus();}},'+ Add a lad');
  const addForm=h('form',{class:'inline-form',onsubmit:e=>{e.preventDefault();const v=addForm.querySelector('input').value.trim();if(v)addPlayer(v);}},h('input',{type:'text',id:'newp',placeholder:'Name',maxlength:'24','aria-label':'New player name'}),h('button',{class:'btn small',type:'submit'},'Add'));
  who.append(addBtn);

  const card=$('card');card.replaceChildren();
  if(!players.length){card.append(h('tbody',{},h('tr',{},h('td',{class:'empty'},loaded?'No one on the card yet. Add the first lad above.':'Loading the card…'))));}
  else{
    const head=h('tr',{},h('th',{class:'wk',scope:'col'},'Weekend'),players.map(p=>h('th',{scope:'col',class:p.id===me?'me':null},p.name)),h('th',{scope:'col'},'In'));
    const tb=h('tbody');let lastM=-1;
    const S=stats(wks);const max=Math.max(0,...S.map(s=>s.in));
    S.forEach(({w,in:ins})=>{
      const m=w.sat.getUTCMonth();
      if(m!==lastM){lastM=m;tb.append(h('tr',{class:'month'},h('td',{colspan:String(players.length+2)},MONL[m]+' '+w.sat.getUTCFullYear())));}
      const locked=ev.locked===w.key;
      tb.append(h('tr',{class:locked?'locked':null},
        h('th',{class:'wk',scope:'row'},'Sat '+wkLabel(w),locked?h('span',{class:'flagmark','aria-label':'locked in'},'⚑'):null),
        players.map(p=>{const v=val(p,w.key);return h('td',{class:p.id===me?'mecol':null},h('button',{class:'cell '+v,type:'button','aria-label':`${p.name}, ${wkLabel(w)}: ${v==='in'?'in':v==='out'?'out':'not answered'}`,onclick:()=>cycle(p,w.key)},v==='in'?'✓':v==='out'?'✕':'·'));}),
        h('td',{class:'tot'+(ins&&ins===max?' hot':'')},`${ins}/${players.length}`)));
    });
    card.append(h('thead',{},head),tb);
  }

  const lb=$('lb');lb.replaceChildren();
  const S=stats(wks).filter(s=>s.in>0).sort((a,b)=>b.in-a.in||a.out-b.out||a.w.key.localeCompare(b.w.key)).slice(0,5);
  if(!S.length)lb.append(h('li',{style:'display:block'},h('p',{class:'hint',text:'No ticks yet. First lad to fill in the card sets the pace.'})));
  S.forEach((s,i)=>{
    const locked=ev.locked===s.w.key;
    lb.append(h('li',{},
      h('span',{class:'pos'},String(i+1)),
      h('div',{},h('div',{class:'lbw'},'Sat '+wkLabel(s.w),locked?h('span',{class:'flagmark'},'⚑'):null),
        h('div',{class:'dots','aria-hidden':'true'},players.map(p=>h('span',{class:'dot '+val(p,s.w.key),title:p.name}))),
        h('div',{class:'lbs'},`${s.in} in · ${s.out} out · ${s.waiting.length} to answer`)),
      locked?h('button',{class:'btn ghost small',type:'button',onclick:()=>{if(guard())saveEvent({locked:null});}},'Unlock')
            :h('button',{class:'btn small',type:'button',onclick:()=>{if(guard()){saveEvent({locked:s.w.key});toast('Locked in. Tell the lads.');}}},'Lock it in')));
  });
  const wait=$('waiting');wait.replaceChildren();
  const focus=ev.locked?stats([wkFromKey(ev.locked)])[0]:S[0];
  if(focus&&focus.waiting.length){wait.append('Still waiting on ',h('b',{},focus.waiting.join(', ')),` for ${wkLabel(focus.w)}.`);}

  const squad=ev.locked?players.filter(p=>val(p,ev.locked)==='in').length:players.length;
  const target=Math.max(8,Math.ceil(squad/4)*4);
  $('squadn').textContent=`${squad} ${ev.locked?'confirmed':'in the squad'}`;
  const tees=$('tees');tees.replaceChildren();
  for(let i=0;i<target;i++){const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('viewBox','0 0 26 34');s.setAttribute('class','tee'+(i<squad?' on':'')+(i>0&&i%4===0?' gap':''));s.setAttribute('aria-hidden','true');s.innerHTML='<circle class="ball" cx="13" cy="9" r="8" stroke-width="1.5"/><path class="peg" d="M7 17h12l-4 4v12h-4V21z"/>';tees.append(s);}
  const short=target-squad,groups=target/4;
  $('teemsg').textContent=short===0?`${groups} full fourballs. Sorted.`:`${short} more ${short===1?'lad':'lads'} makes ${groups} fourballs. Who else is keen?`;

  const vl=$('venues');vl.replaceChildren();
  const vs=[...venues].sort((a,b)=>votes(b).length-votes(a).length||(a.created||0)-(b.created||0));
  if(!vs.length)vl.append(h('li',{style:'display:block'},h('p',{class:'hint',text:'No courses on the shortlist yet. Throw one in below.'})));
  vs.forEach(v=>{
    const vv=votes(v),mine=me&&vv.includes(me);
    const link=typeof v.link==='string'&&/^https:\/\//i.test(v.link)?h('a',{href:v.link,target:'_blank',rel:'noopener'},'Have a look'):null;
    const del=h('button',{class:'x',type:'button','aria-label':'Remove '+v.name,onclick:()=>arm(del,'Remove?',()=>{venues=venues.filter(x=>x.id!==v.id);render();send({op:'removeVenue',id:v.id});})},'×');
    vl.append(h('li',{},
      h('button',{class:'vote',type:'button','aria-pressed':String(!!mine),'aria-label':`Vote for ${v.name}`,onclick:()=>vote(v)},h('span',{class:'n'},String(vv.length)),h('span',{class:'t'},mine?'Voted':'Vote')),
      h('div',{},h('div',{class:'vname'},v.name||'Unnamed'),
        (v.note||link)?h('div',{class:'vnote'},v.note||'',v.note&&link?' · ':'',link):null,
        vv.length?h('div',{class:'vnote'},'Keen: '+vv.map(nameOf).join(', ')):null),
      del));
  });

  const g=$('groups');g.replaceChildren();
  const d=ev.draw&&Array.isArray(ev.draw.groups)?ev.draw.groups:null;
  if(d)d.forEach((grp,i)=>g.append(h('div',{class:'group'},h('h3',{},GROUP_NAMES[i%GROUP_NAMES.length]),h('ol',{},grp.map(id=>h('li',{},nameOf(id)))))));
  $('draw').textContent=d?'Redraw':'Draw the fourballs';

  const pl=$('plist');pl.replaceChildren();
  players.forEach(p=>{const x=h('button',{class:'x',type:'button','aria-label':'Remove '+p.name,onclick:()=>arm(x,'Remove?',()=>{players=players.filter(y=>y.id!==p.id);render();send({op:'removePlayer',id:p.id});})},'×');pl.append(h('span',{},p.name,x));});
  setSync();
  if(!$('settings').open){$('s-title').value=ev.title||'';$('s-tag').value=ev.tagline||'';$('s-start').value=ev.startMonth||DEFAULT.startMonth;$('s-months').value=String(ev.months||3);}
}
function votes(v){return Object.entries(v.votes||{}).filter(([k,on])=>on&&players.some(p=>p.id===k)).map(([k])=>k);}

/* ---------- actions ---------- */
function cycle(p,k){if(!guard())return;const cur=val(p,k),next=cur===''?'in':cur==='in'?'out':'';p.avail={...(p.avail||{}),[k]:next};render();send({op:'avail',player:p.id,date:k,status:next});}
function addPlayer(name){if(!guard())return;const id=slug(name)+'-'+rid();players.push({id,name:name.slice(0,24),order:Date.now(),avail:{}});me=me||id;try{localStorage.setItem('golf-me',me)}catch(e){}render();send({op:'addPlayer',id,name});}
function vote(v){if(!guard())return;if(!me){toast('Tap your name next to "I\'m" first.');return;}const on=!(v.votes&&v.votes[me]);v.votes={...(v.votes||{}),[me]:on};render();send({op:'vote',id:v.id,player:me,on});}
$('vform').addEventListener('submit',e=>{e.preventDefault();if(!guard())return;const name=$('vname').value.trim();if(!name)return;let link=$('vlink').value.trim();if(link&&!/^https:\/\//i.test(link))link='https://'+link.replace(/^http:\/\//i,'');const id='v-'+Date.now().toString(36)+rid();const note=$('vnote').value.trim();venues.push({id,name,link,note,created:Date.now(),votes:me?{[me]:true}:{}});render();send({op:'addVenue',id,name,link,note,votes:me?[me]:[]});e.target.reset();});
$('draw').addEventListener('click',()=>{if(!guard())return;let pool=ev.locked?players.filter(p=>val(p,ev.locked)==='in'):players.slice();if(pool.length<2){toast('Need at least two lads to draw.');return;}pool=pool.map(p=>p.id);for(let i=pool.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];}const n=Math.ceil(pool.length/4),groups=Array.from({length:n},()=>[]);pool.forEach((id,i)=>groups[i%n].push(id));saveEvent({draw:{at:Date.now(),groups}});});
$('copy').addEventListener('click',async()=>{const wks=weekends(ev.startMonth,ev.months);const S=stats(wks).filter(s=>s.in>0).sort((a,b)=>b.in-a.in||a.out-b.out);let t=`⛳ ${ev.title}\n`;if(ev.locked){const s=stats([wkFromKey(ev.locked)])[0];t+=`LOCKED IN: ${wkLabel(s.w)}. ${s.in} confirmed.`+(s.waiting.length?` Still need answers from ${s.waiting.join(', ')}.`:'');}else if(S.length){t+='Leading weekends:\n'+S.slice(0,3).map((s,i)=>`${i+1}. ${wkLabel(s.w)}: ${s.in} in, ${s.out} out`).join('\n');if(S[0].waiting.length)t+=`\nWaiting on ${S[0].waiting.join(', ')}. Fill in the card!`;}else t+='Nobody has filled in the card yet. Get your weekends in.';
  t+=`\n${location.href.split('#')[0]}`;
  try{await navigator.clipboard.writeText(t);toast('Copied. Paste it in the group chat.');}catch(e){const ta=h('textarea',{style:'position:fixed;opacity:0'});ta.value=t;document.body.append(ta);ta.select();try{document.execCommand('copy');toast('Copied. Paste it in the group chat.');}catch(_){toast("Couldn't copy here.");}ta.remove();}});
$('sform').addEventListener('submit',e=>{e.preventDefault();if(!guard())return;saveEvent({title:$('s-title').value.trim()||DEFAULT.title,tagline:$('s-tag').value.trim(),startMonth:$('s-start').value||DEFAULT.startMonth,months:Number($('s-months').value)||3});toast('Event saved.');});
$('reset').addEventListener('click',e=>arm(e.currentTarget,'Tap again to wipe the card',()=>{if(!guard())return;players.forEach(p=>p.avail={});venues=[];ev={...ev,locked:null,draw:null};render();send({op:'reset'});toast('Card cleared. Fresh event.');}));

/* ---------- boot ---------- */
render();
refresh();
setInterval(()=>{if(document.visibilityState==='visible')refresh();},15000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refresh();});
})();
