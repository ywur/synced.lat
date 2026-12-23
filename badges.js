// Original Synced badges, drawn as SVG
const BADGES={
  early:['Early Supporter','#f0a6ff','#7b5cff','M24 11l4 9 9 4-9 4-4 9-4-9-9-4 9-4z'],
  staff:['Staff','#6ee7ff','#2563eb','M14 32l12-12a7 7 0 018-9l-4 4 1 4 4 1 4-4a7 7 0 01-9 8L18 36z'],
  verified:['Verified','#7dffb2','#0f9d68','M13 25l5-5 5 5 10-11 5 5-15 16z'],
  developer:['Developer','#ffd36e','#f97316','M20 15l-10 9 10 9 3-4-6-5 6-5zM28 15l10 9-10 9-3-4 6-5-6-5z'],
  bughunter:['Bug Hunter','#b6ff6e','#3f9d23','M19 19a5 6 0 0110 0zM17 22h14v7a7 8 0 01-14 0zM9 24h7v3H9zM32 24h7v3h-7z'],
  vip:['VIP','#fff1a8','#d4a017','M11 17l8 7 5-11 5 11 8-7-3 17H14z'],
  supporter:['Supporter','#ff9ab8','#e11d63','M24 36S11 28 11 20c0-8 10-9 13-3 3-6 13-5 13 3 0 8-13 16-13 16z'],
  artist:['Artist','#c4b5fd','#db2777','M30 11l7 7-15 15-7-7zM13 28l7 7-10 3z']
};
const esc=t=>t.replace(/[<>&"']/g,c=>'&#'+c.charCodeAt(0)+';');
function badgeIcon(id){
  let name,a,b,art;
  if(id.startsWith('c|')){
    const[,emoji,label,color]=id.split('|');
    name=label||'Badge';a='#ffffff';b=/^#[0-9a-f]{6}$/i.test(color)?color:'#6c5ce7';
    art=`<text x="24" y="31" font-size="20" text-anchor="middle">${esc(emoji||'⭐')}</text>`;
  }else{
    if(!Object.hasOwn(BADGES,id))return null;
    let d;[name,a,b,d]=BADGES[id];art=`<path fill="#fff" d="${d}"/>`;
  }
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><path fill="url(#g)" stroke="#fff6" d="M24 2l19 11v22L24 46 5 35V13z"/>${art}</svg>`;
  const wrap=document.createElement('span');wrap.className='medal';wrap.tabIndex=0;wrap.dataset.tip=name;
  const img=document.createElement('img');img.src='data:image/svg+xml,'+encodeURIComponent(svg);img.alt=name;
  wrap.append(img);return wrap;
}
