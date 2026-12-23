// Badge images come from the assests/ folder of this repository.
// New files show up in the admin panel automatically.
const BADGE_REPO='ywur/synced.lat', BADGE_DIR='assests';
const BADGES={early:['Early Supporter','earlysupporter','early'],staff:['Staff','staff'],verified:['Verified','verified','verify'],developer:['Developer','developer','dev'],bughunter:['Bug Hunter','bughunter','bug'],vip:['VIP','vip'],supporter:['Supporter','supporter'],artist:['Artist','artist']};
const IMAGE=/^[^\/\\|]+\.(png|jpe?g|gif|webp|svg|avif)$/i;
const stem=f=>f.replace(/\.\w+$/,'');
const norm=f=>stem(f).toLowerCase().replace(/[^a-z0-9]|badge/g,'');
let badgeFiles=[];
try{badgeFiles=JSON.parse(localStorage.getItem('badgeFiles'))||[]}catch{}
const badgesReady=fetch(`https://api.github.com/repos/${BADGE_REPO}/contents/${BADGE_DIR}`)
  .then(r=>r.ok?r.json():Promise.reject())
  .then(list=>{badgeFiles=list.filter(x=>x.type==='file'&&IMAGE.test(x.name)).map(x=>x.name);localStorage.setItem('badgeFiles',JSON.stringify(badgeFiles))})
  .catch(()=>{});
const fileFor=id=>IMAGE.test(id)?id:badgeFiles.find(f=>BADGES[id]?.slice(1).includes(norm(f)));
const badgeName=id=>BADGES[id]?.[0]||stem(id).replace(/[-_]+/g,' ');
function badgeChoices(){
  const ids=badgeFiles.map(f=>Object.keys(BADGES).find(k=>fileFor(k)===f)||f);
  return[...new Set([...ids,...Object.keys(BADGES)])].map(id=>[id,badgeName(id)+(fileFor(id)?'':' (no image yet)')]);
}
const esc=t=>t.replace(/[<>&"']/g,c=>'&#'+c.charCodeAt(0)+';');
function badgeIcon(id){
  const wrap=document.createElement('span');wrap.className='medal';wrap.tabIndex=0;
  const img=document.createElement('img');let name;
  if(id.startsWith('c|')){
    const[,emoji,label,color]=id.split('|');name=label||'Badge';
    const fill=/^#[0-9a-f]{6}$/i.test(color)?color:'#6c5ce7';
    img.src='data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><circle cx="24" cy="24" r="23" fill="${fill}"/><text x="24" y="32" font-size="22" text-anchor="middle">${esc(emoji||'⭐')}</text></svg>`);
  }else{
    const file=fileFor(id);name=badgeName(id);
    if(!file&&!BADGES[id])return null;
    const text=()=>{wrap.className='badge';wrap.textContent=name};
    if(!file){text();return wrap}
    img.src=BADGE_DIR+'/'+encodeURIComponent(file);img.onerror=text;
  }
  wrap.dataset.tip=name;img.alt=name;wrap.append(img);return wrap;
}
