const $=id=>document.getElementById(id);
if(SUPABASE_URL.startsWith('PASTE')){$('msg').textContent='Add your Supabase details to config.js first.';throw new Error('Not configured')}
const db=supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
let factorId;
const ok=({data,error})=>{if(error)throw error;return data};
const run=fn=>async e=>{e?.preventDefault();$('msg').textContent=$('note').textContent='';try{await fn(e)}catch(x){$($('settings').open?'note':'msg').textContent=x.message}};
function show(view){for(const v of['auth','gate','app'])$(v).hidden=v!==view}

let me,people=[],shown='';
const url=path=>db.storage.from('images').getPublicUrl(path).data.publicUrl;
const active=p=>Date.parse(me.seen)-Date.parse(p.seen)<60000;
function el(tag,cls,text){const e=document.createElement(tag);e.className=cls||'';if(text)e.textContent=text;return e}
function avatar(p){const a=el('div','av',p.avatar?'':p.username[0].toUpperCase());a.style.backgroundColor=p.accent;if(p.avatar)a.style.backgroundImage=`url("${url(p.avatar)}")`;return a}
function row(p){
  const a=el('a','row '+(active(p)?'on':'off')),t=el('div');a.href=BASE+p.username;
  t.append(el('b','',p.display_name||p.username),el('small','',p.status));a.append(avatar(p),t);
  a.onclick=e=>{if(e.ctrlKey||e.metaKey)return;e.preventDefault();history.pushState(null,'',a.href);draw()};
  return a;
}
function list(){
  const q=$('search').value.toLowerCase();
  const found=people.filter(p=>(p.username+' '+p.display_name).toLowerCase().includes(q));
  $('people').replaceChildren(...[['Online',true],['Offline',false]].flatMap(([label,on])=>{
    const group=found.filter(p=>active(p)===on);
    return[el('h3','',label+': '+group.length),...group.map(row)];
  }));
  $('me').replaceChildren(row(me));
}
function draw(){
  list();
  const name=decodeURIComponent(location.pathname.slice(BASE.length)).replace(/\/$/,'').toLowerCase();
  const p=name?people.find(x=>x.username===name):me;
  const key=JSON.stringify(p&&[p.id,p.display_name,p.status,p.bio,p.accent,p.avatar,p.banner,active(p)]);
  if(key===shown)return;shown=key;
  document.title=(p?p.display_name||p.username:'Not found')+' | Synced';
  if(!p)return $('profile').replaceChildren(el('h2','','Nobody has that username.'));
  const card=el('div','card '+(active(p)?'on':'off')),banner=el('div','banner'),body=el('div','body');
  banner.style.backgroundColor=p.accent;if(p.banner)banner.style.backgroundImage=`url("${url(p.banner)}")`;
  const copy=el('button','','Copy profile link');
  copy.onclick=run(async()=>{await navigator.clipboard.writeText(location.origin+BASE+p.username);copy.textContent='Link copied'});
  body.append(avatar(p),el('h2','',p.display_name||p.username),el('p','dim','@'+p.username),el('p','',p.status),
    el('div','info',p.bio||'No bio yet.'),el('p','dim','Member since '+new Date(p.created).toLocaleDateString()),copy);
  card.append(banner,body);$('profile').replaceChildren(card);
}
async function refresh(uid){
  me=ok(await db.from('profiles').update({seen:new Date().toISOString()}).eq('id',uid).select().single());
  people=ok(await db.from('profiles').select().order('username').limit(500));
  draw();
}
async function route(){
  const {session}=ok(await db.auth.getSession());
  if(!session){shown='';$('settings').close();return show('auth')}
  const level=ok(await db.auth.mfa.getAuthenticatorAssuranceLevel());
  const factor=ok(await db.auth.mfa.listFactors()).totp.find(f=>f.status==='verified');
  if(level.nextLevel==='aal2'&&level.currentLevel!=='aal2'){factorId=factor.id;return show('gate')}
  $('disable').hidden=!factor;$('setup').hidden=!!factor;
  if(factor)factorId=factor.id;
  await refresh(session.user.id);show('app');
}
async function shrink(file,w,h){
  const img=await createImageBitmap(file),c=document.createElement('canvas');c.width=w;c.height=h;
  const k=Math.max(w/img.width,h/img.height);
  c.getContext('2d').drawImage(img,(w-img.width*k)/2,(h-img.height*k)/2,img.width*k,img.height*k);
  return new Promise(r=>c.toBlob(r,'image/webp',.85));
}
$('search').oninput=list;
window.onpopstate=()=>{if(me)draw()};
$('edit').onclick=()=>{
  for(const k of['display_name','status','bio','accent'])$('save').elements[k].value=me[k];
  $('note').textContent='';$('settings').showModal();
};
$('close').onclick=()=>$('settings').close();
$('save').onsubmit=async e=>{
  e.preventDefault();$('note').textContent='Saving…';
  try{
    const f=e.target.elements,change={},old=[];
    for(const k of['display_name','status','bio','accent'])change[k]=f[k].value;
    for(const[k,w,h]of[['avatar',256,256],['banner',900,300]]){
      if(!f[k].files[0])continue;
      const path=`${me.id}/${k}-${Date.now()}.webp`;
      ok(await db.storage.from('images').upload(path,await shrink(f[k].files[0],w,h),{contentType:'image/webp'}));
      change[k]=path;if(me[k])old.push(me[k]);
    }
    ok(await db.from('profiles').update(change).eq('id',me.id));
    if(old.length)await db.storage.from('images').remove(old);
    f.avatar.value=f.banner.value='';await route();$('note').textContent='Saved';
  }catch(x){$('note').textContent=x.message}
};
$('auth').onsubmit=run(async e=>{
  const {email,password,username}=Object.fromEntries(new FormData(e.target));
  if(e.submitter.value==='signup'){
    if(!username)throw new Error('Pick a username.');
    const res=await db.auth.signUp({email,password,options:{data:{username}}});
    if(res.error)throw new Error('Could not create the account. That username or email may be taken.');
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
$('logout').onclick=run(async()=>{ok(await db.auth.signOut());$('enroll').hidden=true;await route()});
run(route)();
setInterval(()=>{if(!$('app').hidden&&!document.hidden)run(route)()},20000);
