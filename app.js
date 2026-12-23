const $=id=>document.getElementById(id);
if(SUPABASE_URL.startsWith('PASTE')){$('msg').textContent='Add your Supabase details to config.js first.';throw new Error('Not configured')}
const db=supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
let factorId;
const ok=({data,error})=>{if(error)throw error;return data};
const run=fn=>async e=>{e?.preventDefault();$('msg').textContent=$('note').textContent='';try{await fn(e)}catch(x){$($('settings').open?'note':'msg').textContent=x.message}};
function show(view){for(const v of['auth','gate','app'])$(v).hidden=v!==view}

let me,people=[],shown='';
const url=path=>db.storage.from('images').getPublicUrl(path).data.publicUrl;
let now=0;
const active=p=>p.id===me.id||now-Date.parse(p.seen)<60000;
const state=p=>!active(p)||p.presence==='invisible'?'offline':p.presence;
const LABEL={online:'Online',idle:'Idle',dnd:'Do not disturb',offline:'Offline'};
const OFFICIAL={early:'💎 Early Supporter',staff:'🛡️ Staff',verified:'✔️ Verified'};
const statusText=p=>[p.emoji,p.status].filter(Boolean).join(' ');
function extras(p){
  const box=el('div'),chips=el('div','chips');
  if(p.pronouns)box.append(el('p','dim',p.pronouns));
  for(const k of p.official||[]){const m=badgeIcon(k);if(m)chips.append(m)}
  for(const b of p.badges.split('\n').map(x=>x.trim()).filter(Boolean).slice(0,5))chips.append(el('span','badge',b.slice(0,24)));
  for(const line of p.links.split('\n').slice(0,3)){
    let u;try{u=new URL(line.trim())}catch{continue}
    if(u.protocol!=='https:')continue;
    const a=el('a','badge link',u.hostname.replace('www.','')+' ↗');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';chips.append(a);
  }
  box.append(chips);return box;
}
function el(tag,cls,text){const e=document.createElement(tag);e.className=cls||'';if(text)e.textContent=text;return e}
function avatar(p){const a=el('div','av',p.avatar?'':p.username[0].toUpperCase());a.style.backgroundColor=p.accent;const src=p.avatarSrc||(p.avatar&&url(p.avatar));if(src){a.textContent='';a.style.backgroundImage=`url("${src}")`};return a}
const pick=(v,list)=>list.includes(v)?v:list[0];
const hex=v=>/^#[0-9a-f]{6}$/i.test(v)?v:'#000000';
function row(p){
  const a=el('a','row '+state(p)+' plate-'+pick(p.style.nameplate,['none','aurora','ember','steel'])),t=el('div');a.href=BASE+p.username;
  t.append(el('b','',p.display_name||p.username),el('small','',statusText(p)));a.append(avatar(p),t);
  a.onclick=e=>{if(e.ctrlKey||e.metaKey)return;e.preventDefault();history.pushState(null,'',a.href);draw()};
  return a;
}
function list(){
  const q=$('search').value.toLowerCase();
  const found=people.filter(p=>(p.username+' '+p.display_name).toLowerCase().includes(q));
  $('people').replaceChildren(...[['Online',true],['Offline',false]].flatMap(([label,on])=>{
    const group=found.filter(p=>(state(p)!=='offline')===on);
    return[el('h3','',label+': '+group.length),...group.map(row)];
  }));
  $('me').replaceChildren(row(me));$('quick').value=me.presence;
}
let guest=false,wantLogin=false,tab='Board';
const wanted=()=>decodeURIComponent(location.pathname.slice(BASE.length)).replace(/\/$/,'').toLowerCase();
function view(p){
  const wrap=el('div','view'),c=card(p),side=el('div','side'),tabs=el('div','tabs'),pane=el('div','pane');
  const board=c.querySelector('.board'),act=el('div','board'),w=el('div','widget');
  w.append(el('h3','','Right now'),el('p','',LABEL[state(p)]),el('p','',statusText(p)||'No status set.'));act.append(w);
  if(!board.children.length)board.append(el('p','dim','No widgets yet.'));
  const open=name=>{tab=name;pane.replaceChildren(name==='Board'?board:act);for(const t of tabs.children)t.classList.toggle('sel',t.textContent===name)};
  for(const name of['Board','Activity']){const t=el('button','',name);t.type='button';t.onclick=()=>open(name);tabs.append(t)}
  side.append(tabs,pane);wrap.append(c,side);open(tab);return wrap;
}
async function visitor(name){
  guest=true;me={id:null};
  const p=ok(await db.from('profiles').select().eq('username',name).maybeSingle());
  now=Date.parse(ok(await db.rpc('server_now')));people=p?[p]:[];
  draw();show('app');document.body.classList.add('guest');$('join').hidden=false;
}
function draw(){
  if(!guest)list();
  const name=decodeURIComponent(location.pathname.slice(BASE.length)).replace(/\/$/,'').toLowerCase();
  const p=name?people.find(x=>x.username===name):me;
  const key=JSON.stringify(p&&[{...p,seen:0},state(p)]);
  if(key===shown)return;shown=key;
  document.title=(p?p.display_name||p.username:'Not found')+' | Synced';
  if(!p)return $('profile').replaceChildren(el('h2','','Nobody has that username.'));
  const swap=()=>$('profile').replaceChildren(view(p));
  if(document.startViewTransition)document.startViewTransition(swap);else swap();
}
function card(p){
  const c=el('div','card '+state(p)+' fx-'+p.effect),banner=el('div','banner'),body=el('div','body');
  const st=p.style,c2=hex(st.color2),n=parseInt(c2.slice(1),16);
  c.style.setProperty('--accent',p.accent);c.style.setProperty('--c2',c2);
  if((n>>16)*.3+(n>>8&255)*.59+(n&255)*.11>150)c.classList.add('light');
  const src=p.bannerSrc||(p.banner&&url(p.banner));if(src)banner.style.backgroundImage=`url("${src}")`;
  const copy=el('button','','Copy profile link');copy.type='button';
  copy.onclick=run(async()=>{await navigator.clipboard.writeText(location.origin+BASE+p.username);copy.textContent='Link copied'});
  const info=el('div','info');
  info.append(el('h3','','About me'),el('p','',p.bio||'No bio yet.'),el('h3','','Member since'),el('p','',new Date(p.created).toLocaleDateString(undefined,{dateStyle:'medium'})));
  body.append(avatar(p),el('h2','',p.display_name||p.username),el('p','dim','@'+p.username+' · '+LABEL[state(p)]),extras(p));
  if(statusText(p))body.append(el('div','bubble',statusText(p)));
  const board=el('div','board');
  for(const[title,value]of[['Favorite game',st.fav],['Games I like',st.like],['Want to play',st.want]]){
    if(!value)continue;const w=el('div','widget');w.append(el('h3','',title));
    for(const g of String(value).split(',').filter(x=>x.trim()))w.append(el('span','chip',g.trim()));
    board.append(w);
  }
  body.querySelector('.av').classList.add('deco-'+pick(st.deco,['none','halo','glow','orbit']));
  body.querySelector('h2').classList.add('font-'+pick(st.font,['sans','serif','mono','script','neon']));
  body.append(info,board);
  if(me.id&&p.id!==me.id){
    const note=el('textarea','mynote');note.placeholder='Note (only visible to you)';note.maxLength=300;
    db.from('notes').select('body').eq('target',p.id).maybeSingle().then(r=>{if(r.data&&!note.value)note.value=r.data.body});
    note.onchange=run(async()=>{ok(await db.from('notes').upsert({owner:me.id,target:p.id,body:note.value}))});
    body.append(note);
  }
  body.append(copy);c.append(banner,body);return c;
}
async function refresh(uid){
  me=ok(await db.from('profiles').update({seen:new Date().toISOString()}).eq('id',uid).select().single());
  now=Date.parse(ok(await db.rpc('server_now')));
  people=ok(await db.from('profiles').select().order('username').limit(500));
  draw();
}
async function route(){
  const {session}=ok(await db.auth.getSession());
  if(!session){
    $('settings').close();
    if(wanted()&&!wantLogin)return visitor(wanted());
    shown='';return show('auth');
  }
  if(guest){guest=false;shown=''}
  document.body.classList.remove('guest');$('join').hidden=true;
  const level=ok(await db.auth.mfa.getAuthenticatorAssuranceLevel());
  const factor=ok(await db.auth.mfa.listFactors()).totp.find(f=>f.status==='verified');
  if(level.nextLevel==='aal2'&&level.currentLevel!=='aal2'){factorId=factor.id;return show('gate')}
  $('disable').hidden=!factor;$('setup').hidden=!!factor;
  if(factor)factorId=factor.id;
  await refresh(session.user.id);$('openAdmin').hidden=!(me.official||[]).includes('staff');show('app');
}
async function shrink(file,w,h){
  const img=await createImageBitmap(file),c=document.createElement('canvas');c.width=w;c.height=h;
  const k=Math.max(w/img.width,h/img.height);
  c.getContext('2d').drawImage(img,(w-img.width*k)/2,(h-img.height*k)/2,img.width*k,img.height*k);
  return new Promise(r=>c.toBlob(r,'image/webp',.85));
}
$('search').oninput=list;
$('openAdmin').onclick=()=>{location.href=BASE+'admin.html'};
$('join').onclick=run(async()=>{wantLogin=true;await route()});
window.onpopstate=()=>{if(me)draw()};
const form=$('save'),TEXT=['display_name','status','bio','accent','presence','emoji','pronouns','links','badges','effect'];
let draft={},start='';
const STYLE={color2:'#000000',deco:'none',nameplate:'none',font:'sans',fav:'',like:'',want:''};
const readStyle=()=>Object.fromEntries(Object.keys(STYLE).map(k=>[k,form.elements[k].value]));
const dirty=()=>TEXT.some(k=>form.elements[k].value!==me[k])||JSON.stringify(readStyle())!==start||draft.avatarSrc||draft.bannerSrc;
function preview(){
  const p={...me,...draft};for(const k of TEXT)p[k]=form.elements[k].value;
  p.style=readStyle();
  const c=card(p);
  for(const[sel,name]of[['.banner','banner'],['.av','avatar']]){
    const t=c.querySelector(sel);t.classList.add('pick');t.title='Change '+name;t.onclick=()=>form.elements[name].click();
  }
  $('preview').replaceChildren(c);$('bar').classList.toggle('show',!!dirty());
}
function reset(){
  for(const k of TEXT)form.elements[k].value=me[k];
  for(const k in STYLE)form.elements[k].value=me.style[k]||STYLE[k];
  start=JSON.stringify(readStyle());
  form.elements.avatar.value=form.elements.banner.value='';
  Object.values(draft).forEach(u=>URL.revokeObjectURL(u));draft={};preview();
}
function nudge(){$('bar').animate([{translate:'0'},{translate:'-8px'},{translate:'8px'},{translate:'0'}],300)}
const close=()=>dirty()?nudge():$('settings').close();
$('edit').onclick=()=>{$('note').textContent='';reset();$('settings').showModal()};
$('close').onclick=close;
$('settings').oncancel=e=>{e.preventDefault();close()};
$('black').onclick=()=>{form.elements.accent.value=form.elements.color2.value='#000000';preview()};
form.oninput=e=>{
  const {name,files}=e.target;
  if(files?.[0])draft[name+'Src']=URL.createObjectURL(files[0]);
  preview();
};
form.onreset=e=>{e.preventDefault();reset()};
form.onsubmit=async e=>{
  e.preventDefault();$('note').textContent='Saving…';
  try{
    const change={},old=[];
    for(const k of TEXT)change[k]=form.elements[k].value;
    change.style=readStyle();
    for(const[k,w,h]of[['avatar',256,256],['banner',900,300]]){
      const file=form.elements[k].files[0];if(!file)continue;
      const path=`${me.id}/${k}-${Date.now()}.webp`;
      ok(await db.storage.from('images').upload(path,await shrink(file,w,h),{contentType:'image/webp'}));
      change[k]=path;if(me[k])old.push(me[k]);
    }
    ok(await db.from('profiles').update(change).eq('id',me.id));
    if(old.length)await db.storage.from('images').remove(old);
    await route();reset();$('note').textContent='Profile saved';
  }catch(x){$('note').textContent=x.message}
};
$('quick').onchange=run(async e=>{ok(await db.from('profiles').update({presence:e.target.value}).eq('id',me.id));await route()});
$('auth').onsubmit=run(async e=>{
  const {email,password,username}=Object.fromEntries(new FormData(e.target));
  if(e.submitter.value==='signup'){
    if(!username)throw new Error('Pick a username.');
    const res=await db.auth.signUp({email,password,options:{data:{username}}});
    if(res.error)throw new Error('Could not create the account: '+res.error.message);
    if(!res.data.session)throw new Error('Check your email to confirm, then log in.');
  }else ok(await db.auth.signInWithPassword({email,password}));
  e.target.reset();await route();
});
$('gate').onsubmit=run(async()=>{ok(await db.auth.mfa.challengeAndVerify({factorId,code:$('gateCode').value.replace(/\s/g,'')}));$('gateCode').value='';await route()});
$('setup').onclick=run(async()=>{
  for(const f of ok(await db.auth.mfa.listFactors()).all.filter(f=>f.status!=='verified'))ok(await db.auth.mfa.unenroll({factorId:f.id}));
  const d=ok(await db.auth.mfa.enroll({factorType:'totp',issuer:'Hangout'}));
  factorId=d.id;$('qr').src=d.totp.qr_code;$('secret').textContent='Or type this key: '+d.totp.secret;$('enroll').hidden=false;
});
$('confirm').onclick=run(async()=>{ok(await db.auth.mfa.challengeAndVerify({factorId,code:$('code').value.replace(/\s/g,'')}));$('code').value='';$('enroll').hidden=true;await route()});
$('disable').onclick=run(async()=>{ok(await db.auth.mfa.unenroll({factorId}));ok(await db.auth.refreshSession());await route()});
$('logout').onclick=run(async()=>{ok(await db.auth.signOut());wantLogin=true;$('enroll').hidden=true;await route()});
run(route)();
setInterval(()=>{if(!$('app').hidden)run(route)()},20000);
// Card tilt and light that follow the mouse
if(matchMedia('(pointer:fine) and (prefers-reduced-motion:no-preference)').matches){
  $('profile').addEventListener('pointermove',e=>{
    const c=$('profile').querySelector('.card');if(!c)return;
    const r=c.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
    c.style.setProperty('--x',x+'px');c.style.setProperty('--y',y+'px');
    c.style.setProperty('--ry',(x/r.width-.5)*4+'deg');c.style.setProperty('--rx',(.5-y/r.height)*4+'deg');
  });
  $('profile').addEventListener('pointerleave',()=>{const c=$('profile').querySelector('.card');c?.style.setProperty('--rx','0deg');c?.style.setProperty('--ry','0deg')});
}
