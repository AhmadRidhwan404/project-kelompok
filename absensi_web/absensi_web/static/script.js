const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const S={stream:null,mode:'absen',jalan:false,daftar:null,cw:640,ch:480,orang:[],rekap:[],terlatih:false,last:{}};
const video=$('#video'),ov=$('#overlay'),ctx=ov.getContext('2d'),grab=document.createElement('canvas');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(u,o={}){const r=await fetch(u,{headers:{'Content-Type':'application/json'},...o});let d={};try{d=await r.json()}catch{}if(!r.ok)throw new Error(d.error||'Error '+r.status);return d}
const post=(u,b)=>api(u,{method:'POST',body:JSON.stringify(b||{})});
function toast(m,t='info',ms=3500){const e=document.createElement('div');e.className='toast '+t;e.textContent=m;$('#toasts').append(e);setTimeout(()=>e.remove(),ms)}
function sekali(k,m,t,ms){const n=Date.now();if(n-(S.last[k]||0)>ms){S.last[k]=n;toast(m,t)}}
const today=()=>new Date().toLocaleDateString('sv-SE');

async function muatStatus(){
  const r=await api('/api/status');S.orang=r.orang;S.terlatih=r.terlatih;
  $('#pill').textContent=r.terlatih?`Model siap · ${r.orang.length} orang`:'Model belum dilatih';$('#pill').classList.toggle('ok',r.terlatih);
  $('#orang').innerHTML=r.orang.map(o=>`<li>${esc(o.nama)}<small>${o.foto} foto</small></li>`).join('')||'<li><small>Belum ada</small></li>';
}
function renderHadir(){const h=S.rekap.filter(r=>r.Tanggal===today());
  $('#hadir').innerHTML=h.map(r=>`<li>${esc(r.Nama)}<small>${esc(r.Jam)}</small></li>`).join('')||'<li><small>Belum ada yang absen</small></li>'}

async function nyalakan(){
  if(S.stream)return true;
  if(S.mode==='absen'&&!S.terlatih){toast('Model belum ada. Daftarkan wajah dulu di tab Daftar Wajah.','error');return false}
  try{S.stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:640},height:{ideal:480},facingMode:'user'},audio:false})}
  catch{toast('Kamera tidak bisa diakses. Izinkan akses kamera di browser.','error');return false}
  video.srcObject=S.stream;if(video.readyState<1)await new Promise(r=>video.onloadedmetadata=r);await video.play();
  const vw=video.videoWidth,vh=video.videoHeight;S.cw=Math.min(640,vw);S.ch=Math.round(S.cw*vh/vw);
  grab.width=ov.width=S.cw;grab.height=ov.height=S.ch;$('#stage').style.aspectRatio=vw+'/'+vh;$('#stage').classList.add('aktif');
  $('#btnKamera').textContent='Matikan Kamera';$('#btnKamera').classList.add('off');S.jalan=true;loop();return true}
function matikan(){S.jalan=false;S.daftar=null;S.stream?.getTracks().forEach(t=>t.stop());S.stream=null;video.srcObject=null;
  ctx.clearRect(0,0,ov.width,ov.height);$('#stage').classList.remove('aktif');$('#btnKamera').textContent='Nyalakan Kamera';$('#btnKamera').classList.remove('off')}
const frame=()=>{grab.getContext('2d').drawImage(video,0,0,S.cw,S.ch);return grab.toDataURL('image/jpeg',.8)};
function kotak([x,y,w,h],warna,label){const fx=S.cw-(x+w);ctx.lineWidth=3;ctx.strokeStyle=warna;ctx.strokeRect(fx,y,w,h);
  if(label){ctx.font='600 16px system-ui';const tw=ctx.measureText(label).width+14,ty=y>28?y-28:y+h;ctx.fillStyle=warna;ctx.fillRect(fx,ty,tw,26);ctx.fillStyle='#fff';ctx.fillText(label,fx+7,ty+18)}}

async function loop(){
  if(!S.jalan)return;const t0=performance.now();
  try{
    if(S.mode==='absen'){
      const r=await post('/api/absen/frame',{image:frame(),batas:+$('#batas').value});ctx.clearRect(0,0,ov.width,ov.height);
      r.wajah.forEach(f=>kotak(f.box,f.kenal?'#16a34a':'#dc2626',f.kenal?`${f.nama} (${f.conf})`:`Tidak dikenal (${f.conf})`));
      r.baru.forEach(b=>{toast(`${b.nama} berhasil absen · ${b.jam}`,'sukses',4500);S.rekap.unshift({Tanggal:today(),Jam:b.jam,Nama:b.nama});renderHadir()});
      r.sudah.forEach(n=>sekali('s'+n,`${n} sudah absen hari ini`,'info',6000));
    }else if(S.daftar){
      const r=await post('/api/daftar/frame',{nama:S.daftar.nama,image:frame()});ctx.clearRect(0,0,ov.width,ov.height);
      if(r.box)kotak(r.box,'#2563eb','');
      $('#bar').style.width=r.jumlah/r.target*100+'%';$('#progTxt').textContent=`${r.jumlah}/${r.target} foto`;
      if(r.selesai){const n=S.daftar.nama;S.daftar=null;const t=await post('/api/latih');
        toast(`${n} terdaftar. Model dilatih (${t.orang} orang, ${t.foto} foto).`,'sukses',5000);$('#progTxt').textContent='Selesai';await muatStatus()}
    }else ctx.clearRect(0,0,ov.width,ov.height);
  }catch(e){if(/Model belum/.test(e.message)){matikan();toast(e.message,'error')}else sekali('err',e.message,'error',5000)}
  if(S.jalan)setTimeout(loop,Math.max(30,(S.mode==='absen'?120:250)-(performance.now()-t0)));
}

$('#btnKamera').onclick=()=>S.stream?matikan():nyalakan();
$$('.seg button').forEach(b=>b.onclick=()=>{S.mode=b.dataset.mode;S.daftar=null;$$('.seg button').forEach(x=>x.classList.toggle('on',x===b));
  $('#pAbsen').hidden=S.mode!=='absen';$('#pDaftar').hidden=S.mode!=='daftar'});
$('#batas').oninput=e=>$('#batasVal').textContent=e.target.value;
$('#btnDaftar').onclick=async()=>{
  const nama=$('#inputNama').value.trim();if(!nama)return toast('Isi nama dulu.','error');
  if(S.orang.some(o=>o.nama.toLowerCase()===nama.toLowerCase())&&!confirm(`"${nama}" sudah terdaftar. Timpa foto lama?`))return;
  if(!await nyalakan())return;
  try{S.daftar=await post('/api/daftar/mulai',{nama});$('#bar').style.width='0';$('#progTxt').textContent='Hadapkan wajah, gerakkan kepala sedikit…'}catch(e){toast(e.message,'error')}};

async function muatRekap(){S.rekap=(await api('/api/rekap')).data;renderRekap();renderHadir()}
function renderRekap(){
  const q=$('#cari').value.toLowerCase(),r=S.rekap.filter(x=>(x.Nama+x.Tanggal+x.Jam).toLowerCase().includes(q));
  $('#tbody').innerHTML=r.map(x=>`<tr><td>${esc(x.Tanggal)}</td><td>${esc(x.Jam)}</td><td>${esc(x.Nama)}</td></tr>`).join('')||'<tr><td colspan="3">Belum ada data</td></tr>';
  $('#stTotal').textContent=S.rekap.length;$('#stHari').textContent=S.rekap.filter(x=>x.Tanggal===today()).length;$('#stOrang').textContent=new Set(S.rekap.map(x=>x.Nama)).size}
$('#cari').oninput=renderRekap;
$$('.tab').forEach(b=>b.onclick=()=>{const p=b.dataset.page;if(p!=='kamera')matikan();
  $$('.tab').forEach(x=>x.classList.toggle('on',x===b));$$('.page').forEach(x=>x.hidden=x.id!==p);if(p==='rekap')muatRekap()});
muatStatus();muatRekap();
