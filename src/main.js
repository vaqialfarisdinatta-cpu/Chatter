import './style.css';
import { createClient } from '@supabase/supabase-js';
import { Capacitor, registerPlugin } from '@capacitor/core';

const WaBridge = registerPlugin('WaBridge');
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('chatter_' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { localStorage.setItem('chatter_' + k, JSON.stringify(v)); }
};
const COLORS = ['#0a84ff','#5e5ce6','#bf5af2','#ff375f','#ff9f0a','#30d158','#64d2ff','#ff6482'];
const colorFor = name => COLORS[[...String(name)].reduce((a,c)=>a+c.charCodeAt(0),0) % COLORS.length];
const initials = name => String(name||'?').trim().split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase() || '?';
const fmtTime = ts => new Date(ts).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'}).replace(':','.');
const fmtDay = ts => { const d=new Date(ts), n=new Date();
  if (d.toDateString()===n.toDateString()) return fmtTime(ts);
  const y=new Date(n-864e5); if (d.toDateString()===y.toDateString()) return 'Kemarin';
  return d.toLocaleDateString('id-ID',{day:'numeric',month:'short'}); };

const S = {
  sb: null, user: null, profile: null, demo: false,
  tab: 'chat', conversations: [], contacts: [], profiles: {},
  room: null, messages: [], online: new Set(), typing: {},
  theme: store.get('theme','system'), accent: store.get('accent','#0a84ff'),
  kbSize: store.get('kbSize',100), nicknames: store.get('nicknames',{}),
  channel: null, presence: null, sheet: null, kb: null, call: null,
  filter: 'semua', search: '',
  wa: null // {enabled, conversations, room, messages, draft} saat layar WhatsApp terbuka
};

function config() {
  const saved = store.get('server', null);
  if (saved?.url && saved?.anon) return saved;
  const url = import.meta.env.VITE_SUPABASE_URL, anon = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (url && anon && !url.includes('PROJECT-REF')) return { url, anon };
  return null;
}
function makeClient() {
  const c = config(); if (!c) return null;
  if (!S.sb) S.sb = createClient(c.url, c.anon, { auth: { persistSession: true, detectSessionInUrl: !Capacitor.isNativePlatform() } });
  return S.sb;
}
function applyTheme() {
  const dark = S.theme === 'dark' || (S.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.body.classList.toggle('dark', dark);
  document.documentElement.style.setProperty('--accent', S.accent);
  document.documentElement.style.setProperty('--bubble-out', S.accent);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

let toastTimer;
function toast(msg) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  $('#app').appendChild(t);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.remove(), 3200);
}
const avatarHTML = (p, cls='') => `<div class="avatar ${cls}" style="background:${colorFor(p?.display_name||p?.username||'?')}">
  ${p?.avatar_url ? `<img src="${esc(p.avatar_url)}" alt="">` : esc(initials(p?.display_name||p?.username))}
  ${p?.id && S.online.has(p.id) ? '<span class="dot"></span>' : ''}</div>`;
const displayName = p => (p && (S.nicknames[p.id] || p.display_name || p.username)) || 'Pengguna';
const ticksHTML = m => {
  if (m.pending) return '<span class="ticks">🕐</span>';
  const read = m.read, col = read ? '#7dd3fc' : 'rgba(255,255,255,.85)';
  return `<span class="ticks"><svg viewBox="0 0 18 11" fill="none" stroke="${col}" stroke-width="1.8" stroke-linecap="round"><path d="M1 6.5 4 9.5 9.5 1.5"/><path d="M7 6.5 10 9.5 15.5 1.5"/></svg></span>`;
};

/* ================= LOGIN ================= */
function renderLogin() {
  applyTheme();
  $('#app').innerHTML = `
  <div class="splash" id="splash"><span>Chatter</span></div>
  <div class="screen login">
    <div class="wave"><h1>Chatter</h1><p>Masuk untuk mulai mengobrol</p>
      <svg viewBox="0 0 400 70" preserveAspectRatio="none"><path d="M0 45 Q 100 5 200 38 T 400 30 V70 H0 Z" fill="var(--bg)"/></svg></div>
    <div class="login-card">
      <button class="btn btn-primary" id="btnGoogle"><span style="font-weight:800">G</span> Lanjut dengan Google</button>
      <button class="btn btn-soft" id="btnPhone">Lanjut dengan nomor HP</button>
      <p class="hint">Dengan melanjutkan, kamu menyetujui ketentuan layanan dan kebijakan privasi Chatter.</p>
      <div style="margin-top:auto;text-align:center">
        <button class="link" id="btnServer">Pengaturan server</button>
        <button class="link" id="btnDemo">Lihat tampilan</button>
        <button class="link" id="btnWa">WhatsApp</button>
      </div>
    </div>
  </div>`;
  setTimeout(() => { const s = $('#splash'); if (s) { s.style.opacity = 0; setTimeout(()=>s.remove(), 420); } }, 650);
  $('#btnGoogle').onclick = loginGoogle;
  $('#btnPhone').onclick = () => toast('Login nomor HP segera tersedia. Gunakan Google untuk masuk.');
  $('#btnServer').onclick = openServerSheet;
  $('#btnDemo').onclick = startDemo;
  $('#btnWa').onclick = () => openWa('login');
}

async function loginGoogle() {
  const sb = makeClient();
  if (!sb) { toast('Isi alamat server dan anon key terlebih dahulu.'); openServerSheet(); return; }
  const redirectTo = Capacitor.isNativePlatform() ? 'chatter://auth-callback' : location.origin + location.pathname;
  const { data, error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: Capacitor.isNativePlatform() }
  });
  if (error) { toast('Gagal masuk: ' + error.message); return; }
  if (Capacitor.isNativePlatform() && data?.url) await Browser.open({ url: data.url });
}

function openServerSheet() {
  const c = config() || { url: '', anon: '' };
  openSheet(`
    <h2>Pengaturan server</h2>
    <p class="hint" style="text-align:left">Isi Project URL dan anon key dari dashboard Supabase project kamu (Settings → API). Anon key aman disimpan di aplikasi selama Row Level Security aktif. Jangan pernah memasukkan service_role key.</p>
    <div class="label">PROJECT URL</div>
    <input class="field" id="srvUrl" placeholder="https://xxxx.supabase.co" value="${esc(c.url)}" autocomplete="off">
    <div class="label">ANON KEY</div>
    <input class="field" id="srvKey" placeholder="eyJ…" value="${esc(c.anon)}" autocomplete="off">
    <div style="height:20px"></div>
    <button class="btn btn-primary" id="srvSave">Simpan</button>
    <div style="height:10px"></div>
    <button class="btn btn-soft" data-close>Batal</button>`);
  $('#srvSave').onclick = () => {
    const url = $('#srvUrl').value.trim().replace(/\/$/, ''), anon = $('#srvKey').value.trim();
    if (!/^https:\/\/.+\.supabase\.co$/.test(url) || anon.length < 20) { toast('Periksa kembali Project URL dan anon key.'); return; }
    store.set('server', { url, anon }); S.sb = null; closeSheet();
    toast('Server tersimpan. Silakan masuk dengan Google.');
  };
}

async function handleAuthCallback(url) {
  const sb = makeClient(); if (!sb) return;
  try {
    const u = new URL(url);
    const code = u.searchParams.get('code');
    if (code) await sb.auth.exchangeCodeForSession(code);
    else if (u.hash.includes('access_token')) {
      const p = new URLSearchParams(u.hash.slice(1));
      await sb.auth.setSession({ access_token: p.get('access_token'), refresh_token: p.get('refresh_token') });
    }
    await Browser.close().catch(()=>{});
    await boot();
  } catch (e) { toast('Gagal menyelesaikan login.'); }
}
if (Capacitor.isNativePlatform()) CapApp.addListener('appUrlOpen', e => { if (e.url?.startsWith('chatter://')) handleAuthCallback(e.url); });

/* ================= PROFILE SETUP ================= */
function renderProfileSetup() {
  const meta = S.user?.user_metadata || {};
  $('#app').innerHTML = `<div class="screen login">
    <div class="wave"><h1>Buat profil</h1><p>Satu langkah lagi</p>
      <svg viewBox="0 0 400 70" preserveAspectRatio="none"><path d="M0 45 Q 100 5 200 38 T 400 30 V70 H0 Z" fill="var(--bg)"/></svg></div>
    <div class="login-card">
      <div class="label">NAMA</div>
      <input class="field" id="pfName" value="${esc(meta.full_name || meta.name || '')}" placeholder="Nama kamu">
      <div class="label">USERNAME</div>
      <input class="field" id="pfUser" placeholder="username" autocapitalize="none" autocomplete="off">
      <p class="hint" style="text-align:left">Username memakai huruf kecil, angka, atau garis bawah, 3–24 karakter. Orang lain menemukanmu lewat username ini.</p>
      <button class="btn btn-primary" id="pfGo">Mulai mengobrol</button>
    </div></div>`;
  $('#pfGo').onclick = async () => {
    const name = $('#pfName').value.trim(), username = $('#pfUser').value.trim().toLowerCase();
    if (!name) return toast('Isi nama terlebih dahulu.');
    if (!/^[a-z0-9_]{3,24}$/.test(username)) return toast('Username tidak valid.');
    const { data, error } = await S.sb.from('profiles')
      .upsert({ id: S.user.id, display_name: name, username, avatar_url: meta.avatar_url || null })
      .select().single();
    if (error) return toast(error.code === '23505' ? 'Username sudah dipakai. Coba yang lain.' : 'Gagal menyimpan: ' + error.message);
    S.profile = data; enterApp();
  };
}

/* ================= DATA ================= */
async function loadAll() {
  if (S.demo) return;
  const sb = S.sb;
  const { data: parts } = await sb.from('participants').select('conversation_id, role').eq('user_id', S.user.id);
  const convIds = (parts || []).map(p => p.conversation_id);
  S.conversations = [];
  if (convIds.length) {
    const { data: convs } = await sb.from('conversations').select('*').in('id', convIds).order('updated_at', { ascending: false });
    const { data: allParts } = await sb.from('participants').select('*').in('conversation_id', convIds);
    const { data: msgs } = await sb.from('messages').select('*').in('conversation_id', convIds)
      .order('created_at', { ascending: false }).limit(200);
    const userIds = [...new Set((allParts || []).map(p => p.user_id))];
    await loadProfiles(userIds);
    S.conversations = (convs || []).map(c => ({
      ...c,
      members: (allParts || []).filter(p => p.conversation_id === c.id),
      last: (msgs || []).find(m => m.conversation_id === c.id) || null,
      unread: (msgs || []).filter(m => m.conversation_id === c.id && m.sender_id !== S.user.id && !m._read).length
    }));
  }
  const { data: contacts } = await sb.from('contacts').select('contact_id').eq('owner_id', S.user.id);
  await loadProfiles((contacts || []).map(c => c.contact_id));
  S.contacts = (contacts || []).map(c => S.profiles[c.contact_id]).filter(Boolean);
}
async function loadProfiles(ids) {
  const missing = [...new Set(ids)].filter(id => id && !S.profiles[id]);
  if (!missing.length || S.demo) return;
  const { data } = await S.sb.from('profiles').select('*').in('id', missing);
  (data || []).forEach(p => S.profiles[p.id] = p);
}
const convTitle = c => c.kind === 'group' ? (c.title || 'Grup')
  : displayName(S.profiles[c.members?.find(m => m.user_id !== S.user?.id)?.user_id]);
const convAvatar = c => c.kind === 'group'
  ? { display_name: c.title || 'Grup', avatar_url: c.avatar_url }
  : S.profiles[c.members?.find(m => m.user_id !== S.user?.id)?.user_id];

function subscribeRealtime() {
  if (S.demo || !S.sb) return;
  S.channel?.unsubscribe(); S.presence?.unsubscribe();
  S.channel = S.sb.channel('chatter-msgs')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, async ({ new: m }) => {
      await loadProfiles([m.sender_id]);
      if (S.room?.id === m.conversation_id && !S.messages.some(x => x.id === m.id)) {
        S.messages.push(m); renderMessages(); markRead(m);
      }
      loadAll().then(() => { if (!S.room) renderMain(false); });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'receipts' }, ({ new: r }) => {
      const m = S.messages.find(x => x.id === r.message_id);
      if (m && r.read_at && r.user_id !== S.user.id) { m.read = true; renderMessages(false); }
    })
    .subscribe();
  S.presence = S.sb.channel('chatter-presence', { config: { presence: { key: S.user.id } } })
    .on('presence', { event: 'sync' }, () => {
      S.online = new Set(Object.keys(S.presence.presenceState()));
      if (!S.room && S.tab === 'chat') renderMain(false);
      updateRoomPresence();
    })
    .on('broadcast', { event: 'typing' }, ({ payload }) => {
      if (payload.user === S.user.id) return;
      S.typing[payload.conv] = payload.on ? payload.user : null;
      if (S.room?.id === payload.conv) renderMessages(false);
      updateRoomPresence();
    })
    .subscribe(async status => { if (status === 'SUBSCRIBED') await S.presence.track({ at: Date.now() }); });
}
async function markRead(m) {
  if (S.demo || m.sender_id === S.user.id) return;
  await S.sb.from('receipts').upsert(
    { message_id: m.id, user_id: S.user.id, delivered_at: new Date().toISOString(), read_at: new Date().toISOString() },
    { onConflict: 'message_id,user_id' });
}

/* ================= MAIN SHELL ================= */
const TABS = [['status','◷','Status'],['calls','📞','Panggilan'],['contacts','👥','Kontak'],['chat','💬','Chat'],['settings','⚙️','Pengaturan']];
function enterApp() { subscribeRealtime(); loadAll().then(() => renderMain()); renderMain(); }

function renderMain(animate = true) {
  applyTheme();
  if (S.room) return renderRoom();
  const unread = S.conversations.reduce((a,c)=>a+(c.unread||0),0);
  $('#app').innerHTML = `<div class="screen" ${animate?'':'style="animation:none"'}>
    <div id="tabPage" style="display:flex;flex-direction:column;flex:1;min-height:0"></div>
    <nav class="tabbar ${S.sheet||S.kb?'hide':''}" id="tabbar">
      <div class="lens" id="lens"></div>
      ${TABS.map(([id,ic,label])=>`<button class="tab ${S.tab===id?'on':''}" data-tab="${id}">
        <span class="ic">${ic}</span>${label}${id==='chat'&&unread?`<span class="badge">${unread}</span>`:''}</button>`).join('')}
    </nav></div>`;
  positionLens();
  setupTabbar();
  ({ chat: pageChat, contacts: pageContacts, status: pageStatus, calls: pageCalls, settings: pageSettings })[S.tab]();
}
function positionLens(idx = TABS.findIndex(t=>t[0]===S.tab)) {
  const bar = $('#tabbar'), lens = $('#lens'); if (!bar || !lens) return;
  const w = (bar.clientWidth - 14) / 5;
  lens.style.width = w + 'px'; lens.style.left = (7 + idx * w) + 'px';
}
function setupTabbar() {
  const bar = $('#tabbar'); let timer, scrubbing = false, startX = 0;
  const idxAt = x => { const r = bar.getBoundingClientRect();
    return Math.max(0, Math.min(4, Math.floor((x - r.left - 7) / ((r.width - 14) / 5)))); };
  bar.addEventListener('pointerdown', e => {
    startX = e.clientX;
    timer = setTimeout(() => { scrubbing = true; bar.classList.add('scrub');
      bar.setPointerCapture?.(e.pointerId); positionLens(idxAt(e.clientX)); navigator.vibrate?.(8); }, 320);
  });
  bar.addEventListener('pointermove', e => { if (scrubbing) positionLens(idxAt(e.clientX)); });
  const end = e => {
    clearTimeout(timer);
    if (scrubbing) { scrubbing = false; bar.classList.remove('scrub');
      S.tab = TABS[idxAt(e.clientX)][0]; renderMain(false); }
  };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', () => { clearTimeout(timer); scrubbing=false; bar.classList.remove('scrub'); positionLens(); });
  bar.querySelectorAll('.tab').forEach(b => b.onclick = () => {
    if (Math.abs(startX) && scrubbing) return;
    S.tab = b.dataset.tab; renderMain(false);
  });
}
const headHTML = (title, actions='') => `<div class="head"><h1>${title}</h1>${actions}</div>`;
const searchHTML = ph => `<div class="search" data-search>🔍 <span class="${S.search?'val':''}">${esc(S.search||ph)}</span></div>`;
function bindSearch(ph, rerender) {
  $('[data-search]')?.addEventListener('click', () =>
    openKeyboard({ value: S.search, placeholder: ph, action: 'Cari',
      onChange: v => { S.search = v; }, onDone: () => { closeKeyboard(); rerender(); } }));
}

function pageChat() {
  const list = S.conversations.filter(c =>
    (S.filter==='semua' || (S.filter==='grup' ? c.kind==='group' : c.unread>0)) &&
    convTitle(c).toLowerCase().includes(S.search.toLowerCase()));
  const people = [...new Map(S.conversations.flatMap(c=>c.members||[])
    .filter(m=>m.user_id!==S.user?.id).map(m=>[m.user_id, S.profiles[m.user_id]])).values()].filter(Boolean);
  $('#tabPage').innerHTML = `
    ${headHTML('Chat', '<button class="icon-btn" id="newChat">＋</button>')}
    ${searchHTML('Cari')}
    <button class="wa-entry" id="waEntry">
      <span class="wa-entry-ic">💬</span>
      <span class="row-main"><span class="row-name">WhatsApp</span>
      <span class="row-sub">Balas pesan WhatsApp dari tampilan Chatter</span></span>
      <span class="wa-entry-arrow">›</span>
    </button>
    ${people.length ? `<div class="stories">${people.map(p=>`
      <button class="story" data-profile="${p.id}">${avatarHTML(p)}${esc(displayName(p).split(' ')[0])}</button>`).join('')}</div>` : ''}
    <div class="chips">${[['semua','Semua'],['belum','Belum dibaca'],['grup','Grup']]
      .map(([id,l])=>`<button class="chip ${S.filter===id?'on':''}" data-filter="${id}">${l}</button>`).join('')}</div>
    <div class="scroll">${list.length ? list.map(c=>`
      <div class="row" data-conv="${c.id}">
        <button data-profile-conv="${c.id}" style="padding:0">${avatarHTML(convAvatar(c))}</button>
        <div class="row-main"><div class="row-top"><span class="row-name">${esc(convTitle(c))}</span>
          <span class="row-time">${c.last?fmtDay(c.last.created_at):''}</span></div>
          <div class="row-top"><span class="row-sub">${c.last ? esc(preview(c.last)) : 'Mulai percakapan'}</span>
          ${c.unread?`<span class="badge">${c.unread}</span>`:''}</div></div>
      </div>`).join('')
      : `<div class="empty">Belum ada percakapan.<br>Ketuk tombol ＋ atau buka tab Kontak untuk mulai mengobrol.</div>`}
    </div>`;
  bindSearch('Cari', () => renderMain(false));
  $('#waEntry').onclick = () => openWa('app');
  $('#newChat').onclick = openNewChat;
  document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{S.filter=b.dataset.filter;renderMain(false);});
  document.querySelectorAll('[data-conv]').forEach(r=>r.onclick=e=>{
    if (e.target.closest('[data-profile-conv]')) return;
    openRoom(S.conversations.find(c=>c.id===r.dataset.conv)); });
  document.querySelectorAll('[data-profile]').forEach(b=>b.onclick=()=>openProfile(S.profiles[b.dataset.profile]));
  document.querySelectorAll('[data-profile-conv]').forEach(b=>b.onclick=()=>{
    const c = S.conversations.find(x=>x.id===b.dataset.profileConv);
    c.kind==='group' ? openGroupProfile(c) : openProfile(convAvatar(c)); });
}
const preview = m => (m.sender_id===S.user?.id?'Kamu: ':'') +
  (m.kind==='photo'?'📷 Foto':m.kind==='voice'?'🎤 Pesan suara':m.kind==='sticker'?m.body:m.body);

function pageContacts() {
  const list = [...S.contacts].sort((a,b)=>displayName(a).localeCompare(displayName(b)))
    .filter(p=>displayName(p).toLowerCase().includes(S.search.toLowerCase()));
  let lastLetter = '';
  $('#tabPage').innerHTML = `
    ${headHTML('Kontak', '<button class="icon-btn" id="addContact" style="width:auto;padding:0 16px;border-radius:99px;font-size:15px;font-weight:700">＋ Tambah</button>')}
    ${searchHTML('Cari kontak')}
    <div class="scroll">${list.length ? list.map(p=>{
      const letter = displayName(p)[0].toUpperCase();
      const head = letter!==lastLetter ? `<div class="section">${letter}</div>` : ''; lastLetter = letter;
      return head + `<div class="row" data-contact="${p.id}">
        <button data-profile="${p.id}" style="padding:0">${avatarHTML(p)}</button>
        <div class="row-main"><div class="row-name">${esc(displayName(p))}</div>
        <div class="row-sub">@${esc(p.username||'')} · ${S.online.has(p.id)?'online':'terakhir dilihat '+(p.last_seen_at?fmtDay(p.last_seen_at):'')}</div></div>
        <button class="icon-btn" data-call="${p.id}">📞</button>
        <button class="icon-btn" data-video="${p.id}">📹</button></div>`;
    }).join('') + `<p class="hint" style="margin-top:18px">${list.length} kontak</p>`
    : `<div class="empty">Belum ada kontak.<br>Tambahkan lewat username temanmu.</div>`}
    </div>`;
  bindSearch('Cari kontak', () => renderMain(false));
  $('#addContact').onclick = openAddContact;
  document.querySelectorAll('[data-contact]').forEach(r=>r.onclick=async e=>{
    if (e.target.closest('button')) return;
    await startDirect(S.profiles[r.dataset.contact]); });
  document.querySelectorAll('[data-profile]').forEach(b=>b.onclick=()=>openProfile(S.profiles[b.dataset.profile]));
  document.querySelectorAll('[data-call]').forEach(b=>b.onclick=()=>startCall(S.profiles[b.dataset.call], false));
  document.querySelectorAll('[data-video]').forEach(b=>b.onclick=()=>startCall(S.profiles[b.dataset.video], true));
}

function pageStatus() {
  $('#tabPage').innerHTML = `${headHTML('Status')}
    <div class="scroll">
      <div class="row"><button style="padding:0" id="myStatus">${avatarHTML(S.profile)}</button>
        <div class="row-main"><div class="row-name">Status saya</div>
        <div class="row-sub">Ketuk untuk menambahkan pembaruan status</div></div>
        <span style="color:var(--accent);font-size:22px">＋</span></div>
      <div class="section">PEMBARUAN TERKINI</div>
      ${S.contacts.filter(p=>S.online.has(p.id)).map(p=>`
        <div class="row"><button data-profile="${p.id}" style="padding:0">${avatarHTML(p)}</button>
        <div class="row-main"><div class="row-name">${esc(displayName(p))}</div>
        <div class="row-sub">online sekarang</div></div></div>`).join('')
        || '<div class="empty">Belum ada pembaruan status.</div>'}
    </div>`;
  $('#myStatus').onclick = () => openKeyboard({ value:'', placeholder:'Tulis status…', action:'Posting',
    onDone: async v => { closeKeyboard(); if (!v.trim()) return;
      if (!S.demo) await S.sb.from('statuses').insert({ user_id: S.user.id, body: v.trim() });
      toast('Status diposting.'); } });
  document.querySelectorAll('[data-profile]').forEach(b=>b.onclick=()=>openProfile(S.profiles[b.dataset.profile]));
}

function pageCalls() {
  $('#tabPage').innerHTML = `${headHTML('Panggilan')}
    <div class="scroll"><div class="section">MULAI PANGGILAN</div>
    ${S.contacts.length ? S.contacts.map(p=>`
      <div class="row"><button data-profile="${p.id}" style="padding:0">${avatarHTML(p)}</button>
      <div class="row-main"><div class="row-name">${esc(displayName(p))}</div>
      <div class="row-sub">@${esc(p.username||'')}</div></div>
      <button class="icon-btn" data-call="${p.id}">📞</button>
      <button class="icon-btn" data-video="${p.id}">📹</button></div>`).join('')
      : '<div class="empty">Tambahkan kontak untuk memulai panggilan.</div>'}
    </div>`;
  document.querySelectorAll('[data-profile]').forEach(b=>b.onclick=()=>openProfile(S.profiles[b.dataset.profile]));
  document.querySelectorAll('[data-call]').forEach(b=>b.onclick=()=>startCall(S.profiles[b.dataset.call], false));
  document.querySelectorAll('[data-video]').forEach(b=>b.onclick=()=>startCall(S.profiles[b.dataset.video], true));
}

function pageSettings() {
  const p = S.profile || {};
  $('#tabPage').innerHTML = `${headHTML('Pengaturan')}
  <div class="scroll" style="padding-left:16px;padding-right:16px">
    <div class="list-card"><div class="row">${avatarHTML(p)}
      <div class="row-main"><div class="row-name">${esc(p.display_name||'')}</div>
      <div class="row-sub">@${esc(p.username||'')}</div></div></div></div>
    <div class="section">TAMPILAN</div>
    <div class="seg">${[['light','Terang'],['dark','Gelap'],['system','Sistem']]
      .map(([id,l])=>`<button data-theme="${id}" class="${S.theme===id?'on':''}">${l}</button>`).join('')}</div>
    <div class="label">WARNA TEMA</div>
    <div class="swatches">${COLORS.map(c=>`<button class="swatch ${S.accent===c?'on':''}" data-accent="${c}" style="background:${c};color:${c}"></button>`).join('')}</div>
    <div class="section">KEYBOARD</div>
    <div class="list-card"><div class="row"><div class="row-main">
      <div class="row-name">Ukuran keyboard</div><div class="row-sub" id="kbVal">${S.kbSize}%</div>
      <input type="range" id="kbRange" min="85" max="120" value="${S.kbSize}"></div></div></div>
    <div class="section">WHATSAPP</div>
    <div class="list-card">
      <div class="row" id="waRow"><span style="font-size:22px">💬</span><div class="row-main"><div class="row-name">WhatsApp di Chatter</div>
      <div class="row-sub">Balas pesan WhatsApp yang masuk dari tampilan Chatter</div></div><span>›</span></div>
    </div>
    <div class="section">SERVER</div>
    <div class="list-card">
      <div class="row" id="srvRow"><div class="row-main"><div class="row-name">Pengaturan server</div>
      <div class="row-sub">${config() ? esc(config().url) : 'Belum terhubung'}</div></div><span>›</span></div>
    </div>
    <div style="height:14px"></div>
    <button class="btn btn-soft" id="logout" style="color:#ff3b30">Keluar</button>
  </div>`;
  document.querySelectorAll('[data-theme]').forEach(b=>b.onclick=()=>{S.theme=b.dataset.theme;store.set('theme',S.theme);renderMain(false);});
  document.querySelectorAll('[data-accent]').forEach(b=>b.onclick=()=>{S.accent=b.dataset.accent;store.set('accent',S.accent);renderMain(false);});
  $('#kbRange').oninput = e => { S.kbSize = +e.target.value; store.set('kbSize',S.kbSize); $('#kbVal').textContent = S.kbSize+'%'; };
  $('#waRow').onclick = () => openWa('app');
  $('#srvRow').onclick = openServerSheet;
  $('#logout').onclick = async () => { await S.sb?.auth.signOut().catch(()=>{}); location.reload(); };
}

/* ================= ROOM ================= */
async function startDirect(p) {
  if (!p) return;
  if (S.demo) { const c = S.conversations.find(c=>c.kind==='direct' && c.members.some(m=>m.user_id===p.id));
    if (c) return openRoom(c); }
  const { data, error } = await S.sb.rpc('create_direct_conversation', { other_id: p.id });
  if (error) return toast('Gagal membuka percakapan: ' + error.message);
  await loadAll();
  openRoom(S.conversations.find(c=>c.id===data));
}
async function openRoom(conv) {
  if (!conv) return;
  S.room = conv; S.messages = [];
  renderRoom();
  if (S.demo) { S.messages = conv.demoMessages || []; renderMessages(); return; }
  const { data } = await S.sb.from('messages').select('*')
    .eq('conversation_id', conv.id).order('created_at').limit(200);
  S.messages = data || [];
  const mine = S.messages.filter(m=>m.sender_id===S.user.id).map(m=>m.id);
  if (mine.length) {
    const { data: rc } = await S.sb.from('receipts').select('*').in('message_id', mine).not('read_at','is',null);
    const readIds = new Set((rc||[]).filter(r=>r.user_id!==S.user.id).map(r=>r.message_id));
    S.messages.forEach(m=>{ if (readIds.has(m.id)) m.read = true; });
  }
  renderMessages();
  S.messages.filter(m=>m.sender_id!==S.user.id).slice(-20).forEach(markRead);
  conv.unread = 0;
}
function roomSubtitle() {
  const c = S.room; if (!c) return '';
  if (S.typing[c.id]) return 'mengetik…';
  if (c.kind === 'group') return (c.members||[]).map(m=>m.user_id===S.user?.id?'Kamu':displayName(S.profiles[m.user_id])).join(', ');
  const other = convAvatar(c);
  return other && S.online.has(other.id) ? 'online' : 'terakhir dilihat ' + (other?.last_seen_at ? fmtDay(other.last_seen_at) : '');
}
function updateRoomPresence() { const el = $('#roomSub'); if (el) el.textContent = roomSubtitle(); }

let draft = '';
function renderRoom() {
  const c = S.room;
  $('#app').innerHTML = `<div class="screen">
    <div class="room-head">
      <button class="icon-btn" id="back">‹</button>
      <button id="roomAvatar" style="padding:0">${avatarHTML(convAvatar(c))}</button>
      <button class="room-title" id="roomTitle"><b>${esc(convTitle(c))}</b><span id="roomSub">${esc(roomSubtitle())}</span></button>
      <button class="icon-btn" id="roomCall">📞</button>
      <button class="icon-btn" id="roomVideo">📹</button>
    </div>
    <div class="msgs" id="msgs"></div>
    <div class="composer">
      <button class="icon-btn" id="attach" style="width:42px;height:42px">＋</button>
      <div class="pill"><div class="text ${draft?'':'ph'}" id="composerText">${draft?esc(draft):'Pesan'}</div>
        <button class="icon-btn" id="emojiBtn" style="box-shadow:none;background:none">😊</button></div>
      <button class="send-btn" id="sendBtn">${draft?'➤':'🎤'}</button>
    </div>
    <div id="kbHost"></div>
  </div>`;
  renderMessages();
  $('#back').onclick = () => { S.room = null; draft=''; closeKeyboard(); loadAll().then(()=>renderMain(false)); renderMain(false); };
  const openProf = () => c.kind==='group' ? openGroupProfile(c) : openProfile(convAvatar(c));
  $('#roomAvatar').onclick = openProf; $('#roomTitle').onclick = openProf;
  $('#roomCall').onclick = () => startCall(convAvatar(c), false);
  $('#roomVideo').onclick = () => startCall(convAvatar(c), true);
  $('#composerText').onclick = () => openKeyboard({ value: draft, placeholder:'Pesan', host: $('#kbHost'),
    onChange: v => { draft = v; syncComposer(); sendTyping(); },
    onDone: () => sendText() });
  $('#emojiBtn').onclick = () => openKeyboard({ value: draft, placeholder:'Pesan', host: $('#kbHost'), emoji: true,
    onChange: v => { draft = v; syncComposer(); }, onDone: () => sendText() });
  $('#sendBtn').onclick = () => draft.trim() ? sendText() : recordVoice();
  $('#attach').onclick = openAttach;
}
function syncComposer() {
  const el = $('#composerText'); if (!el) return;
  el.className = 'text' + (draft ? '' : ' ph');
  el.innerHTML = draft ? esc(draft) + '<span class="caret"></span>' : 'Pesan';
  $('#sendBtn').textContent = draft.trim() ? '➤' : '🎤';
}
let typingTimer;
function sendTyping() {
  if (S.demo || !S.presence) return;
  S.presence.send({ type:'broadcast', event:'typing', payload:{ user:S.user.id, conv:S.room.id, on:true } });
  clearTimeout(typingTimer);
  typingTimer = setTimeout(()=>S.presence?.send({ type:'broadcast', event:'typing',
    payload:{ user:S.user.id, conv:S.room?.id, on:false } }), 1600);
}
function renderMessages(scroll = true) {
  const host = $('#msgs'); if (!host) return;
  const group = S.room?.kind === 'group';
  host.innerHTML = S.messages.map(m=>`
    <div class="msg ${m.sender_id===S.user?.id?'out':'in'}">
      ${group && m.sender_id!==S.user?.id ? `<span class="sender">${esc(displayName(S.profiles[m.sender_id]))}</span>` : ''}
      ${m.kind==='photo' && m.media_url ? `<img class="photo" src="${esc(m.media_url)}" alt="Foto">` : ''}
      ${m.kind==='voice' && m.media_url ? `<audio controls src="${esc(m.media_url)}"></audio>` : ''}
      ${m.body ? esc(m.body) : ''}
      <span class="meta">${fmtTime(m.created_at)}${m.sender_id===S.user?.id?ticksHTML(m):''}</span>
    </div>`).join('')
    + (S.typing[S.room?.id] ? '<div class="typing"><i></i><i></i><i></i></div>' : '');
  if (scroll) requestAnimationFrame(()=>{ host.scrollTop = host.scrollHeight; });
}
async function pushMessage(kind, body, mediaUrl = null) {
  const temp = { id:'tmp'+Date.now(), conversation_id:S.room.id, sender_id:S.user.id,
    kind, body, media_url:mediaUrl, created_at:new Date().toISOString(), pending:true };
  S.messages.push(temp); renderMessages();
  if (S.demo) {
    temp.pending = false; renderMessages(false);
    setTimeout(()=>{ temp.read = true; renderMessages(false); }, 900);
    setTimeout(()=>{ const other = convAvatar(S.room);
      S.messages.push({ id:'r'+Date.now(), conversation_id:S.room.id, sender_id:other?.id||'x',
        kind:'text', body:'Siap, aku standby di sini', created_at:new Date().toISOString() });
      renderMessages(); }, 1600);
    return;
  }
  const { data, error } = await S.sb.from('messages')
    .insert({ conversation_id:S.room.id, sender_id:S.user.id, kind, body, media_url:mediaUrl })
    .select().single();
  if (error) { toast('Pesan gagal terkirim.'); S.messages = S.messages.filter(m=>m!==temp); }
  else Object.assign(temp, data, { pending:false });
  renderMessages(false);
}
function sendText() {
  const v = draft.trim(); if (!v) return;
  draft = ''; syncComposer(); S.kb?.setValue('');
  pushMessage('text', v);
}
async function uploadMedia(file, ext) {
  const path = `${S.user.id}/${Date.now()}.${ext}`;
  const { error } = await S.sb.storage.from('media').upload(path, file, { contentType: file.type });
  if (error) throw error;
  return S.sb.storage.from('media').getPublicUrl(path).data.publicUrl;
}
function openAttach() {
  openSheet(`<h2>Lampiran</h2>
    <div class="list-card">
      <div class="row" id="attPhoto"><span style="font-size:22px">🖼️</span><div class="row-main"><div class="row-name">Foto</div></div></div>
      <div class="row" id="attSticker"><span style="font-size:22px">😀</span><div class="row-main"><div class="row-name">Stiker</div></div></div>
    </div>
    <button class="btn btn-soft" data-close>Batal</button>`);
  $('#attPhoto').onclick = () => {
    const input = document.createElement('input'); input.type='file'; input.accept='image/*';
    input.onchange = async () => { const f = input.files[0]; if (!f) return; closeSheet();
      try { const url = S.demo ? URL.createObjectURL(f) : await uploadMedia(f, (f.name.split('.').pop()||'jpg'));
        pushMessage('photo','',url); } catch { toast('Foto gagal diunggah.'); } };
    input.click();
  };
  $('#attSticker').onclick = () => { closeSheet();
    openSheet(`<h2>Stiker</h2><div class="emoji-grid" style="max-height:none">
      ${['🔥','👍','😂','❤️','🙏','🎉','😎','🥳','💯','🤝','👀','✨'].map(e=>
        `<button data-sticker="${e}" style="font-size:40px">${e}</button>`).join('')}</div>`);
    document.querySelectorAll('[data-sticker]').forEach(b=>b.onclick=()=>{ closeSheet(); pushMessage('sticker', b.dataset.sticker); });
  };
}
let recorder = null;
async function recordVoice() {
  if (recorder) { recorder.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio:true });
    const chunks = []; recorder = new MediaRecorder(stream);
    recorder.ondataavailable = e => chunks.push(e.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach(t=>t.stop()); recorder = null;
      $('#sendBtn').textContent = '🎤';
      const blob = new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' });
      try { const url = S.demo ? URL.createObjectURL(blob)
          : await uploadMedia(new File([blob],'voice.webm',{type:blob.type}), 'webm');
        pushMessage('voice','',url); } catch { toast('Pesan suara gagal diunggah.'); }
    };
    recorder.start(); $('#sendBtn').textContent = '⏹';
    toast('Merekam… ketuk lagi untuk mengirim.');
  } catch { toast('Izin mikrofon diperlukan untuk pesan suara.'); }
}

/* ================= SHEETS & PROFILES ================= */
function openSheet(html) {
  closeSheet(true);
  const app = $('#app');
  const scrim = document.createElement('div'); scrim.className = 'scrim';
  const sheet = document.createElement('div'); sheet.className = 'sheet';
  sheet.innerHTML = `<div class="grab"><i></i></div><div class="sheet-body">${html}</div>`;
  app.append(scrim, sheet); S.sheet = { scrim, sheet };
  $('#tabbar')?.classList.add('hide');
  scrim.onclick = closeSheet;
  sheet.querySelectorAll('[data-close]').forEach(b=>b.onclick=closeSheet);
  const grab = sheet.querySelector('.grab'), body = sheet.querySelector('.sheet-body');
  let startY = 0, dy = 0, dragging = false;
  const down = e => { dragging = true; startY = e.clientY; dy = 0;
    sheet.classList.add('dragging'); e.currentTarget.setPointerCapture?.(e.pointerId); };
  const move = e => { if (!dragging) return; dy = e.clientY - startY;
    const y = dy > 0 ? dy : dy * 0.35;
    sheet.style.transform = `translateY(${y}px)`;
    scrim.style.opacity = Math.max(0, 1 - Math.max(0, dy) / 420); };
  const up = () => { if (!dragging) return; dragging = false; sheet.classList.remove('dragging');
    if (dy > 110) closeSheet();
    else { sheet.style.transition = 'transform .45s var(--spring)'; sheet.style.transform = '';
      scrim.style.opacity = ''; setTimeout(()=>sheet.style.transition='', 460); } };
  grab.addEventListener('pointerdown', down);
  grab.addEventListener('pointermove', move);
  grab.addEventListener('pointerup', up);
  grab.addEventListener('pointercancel', up);
  body.addEventListener('pointerdown', e => { if (body.scrollTop <= 0) down(e); });
  body.addEventListener('pointermove', e => { if (dragging && (dy > 0 || body.scrollTop <= 0)) move(e); });
  body.addEventListener('pointerup', up);
}
function closeSheet(instant = false) {
  if (!S.sheet) return;
  const { scrim, sheet } = S.sheet; S.sheet = null;
  if (instant) { scrim.remove(); sheet.remove(); return; }
  sheet.style.transition = 'transform .38s var(--ease)';
  sheet.style.transform = 'translateY(105%)'; scrim.style.opacity = 0;
  setTimeout(()=>{ scrim.remove(); sheet.remove();
    if (!S.kb) $('#tabbar')?.classList.remove('hide'); }, 390);
}
function openViewer(p) {
  const v = document.createElement('div'); v.className = 'viewer';
  v.innerHTML = `<span class="vname">${esc(displayName(p))}</span>
    ${p.avatar_url ? `<img src="${esc(p.avatar_url)}" alt="">` : avatarHTML(p)}
    <button class="close">✕</button>`;
  $('#app').appendChild(v);
  v.querySelector('.close').onclick = () => v.remove();
  let y0 = null;
  v.addEventListener('pointerdown', e=>y0=e.clientY);
  v.addEventListener('pointerup', e=>{ if (y0!==null && e.clientY-y0>70) v.remove(); y0=null; });
}
function openProfile(p) {
  if (!p) return;
  openSheet(`
    <div class="profile-hero">
      <button id="pfPhoto" style="padding:0">${avatarHTML(p)}</button>
      <h2>${esc(displayName(p))}</h2>
      <p>${S.nicknames[p.id] ? esc(p.display_name||'') + ' · ' : ''}@${esc(p.username||'')}</p>
      <p>${S.online.has(p.id) ? 'online' : 'terakhir dilihat ' + (p.last_seen_at?fmtDay(p.last_seen_at):'')}</p>
    </div>
    <div class="actions">
      <button class="action" id="pfChat"><span class="ic">💬</span>Pesan</button>
      <button class="action" id="pfCall"><span class="ic">📞</span>Suara</button>
      <button class="action" id="pfVideo"><span class="ic">📹</span>Video</button>
      <button class="action" id="pfNick"><span class="ic">✏️</span>Nama panggilan</button>
    </div>
    ${p.about ? `<div class="list-card"><div class="row"><div class="row-main">
      <div class="row-sub">Tentang</div><div>${esc(p.about)}</div></div></div></div>` : ''}
    <div id="nickHost"></div>`);
  $('#pfPhoto').onclick = () => openViewer(p);
  $('#pfChat').onclick = () => { closeSheet(); startDirect(p); };
  $('#pfCall').onclick = () => { closeSheet(); startCall(p,false); };
  $('#pfVideo').onclick = () => { closeSheet(); startCall(p,true); };
  $('#pfNick').onclick = () => {
    $('#nickHost').innerHTML = `<div class="label">NAMA PANGGILAN</div>
      <div class="search" id="nickField"><span class="${S.nicknames[p.id]?'val':''}">${esc(S.nicknames[p.id]||'Nama panggilan')}</span></div>
      <p class="hint" style="text-align:left">Nama ini hanya terlihat olehmu. Kosongkan untuk kembali ke nama asli.</p>`;
    $('#nickField').onclick = () => openKeyboard({ value: S.nicknames[p.id]||'', placeholder:'Nama panggilan',
      action:'Simpan', onDone: v => { closeKeyboard();
        if (v.trim()) S.nicknames[p.id] = v.trim(); else delete S.nicknames[p.id];
        store.set('nicknames', S.nicknames); closeSheet();
        S.room ? renderRoom() : renderMain(false); toast('Nama panggilan disimpan.'); } });
  };
}
function openGroupProfile(c) {
  const members = (c.members||[]).map(m=>({ ...S.profiles[m.user_id], role:m.role })).filter(m=>m.id);
  openSheet(`
    <div class="profile-hero">
      <button id="pfPhoto" style="padding:0">${avatarHTML(convAvatar(c))}</button>
      <h2>${esc(c.title||'Grup')}</h2>
      <p>Grup · ${members.length} anggota</p>
      ${c.description?`<p>${esc(c.description)}</p>`:''}
    </div>
    <div class="actions" style="grid-template-columns:repeat(3,1fr)">
      <button class="action" id="gChat"><span class="ic">💬</span>Pesan</button>
      <button class="action" id="gCall"><span class="ic">📞</span>Suara</button>
      <button class="action" id="gVideo"><span class="ic">📹</span>Video</button>
    </div>
    <div class="section" style="padding-left:2px">ANGGOTA</div>
    <div class="list-card">${members.map(m=>`
      <div class="row" data-member="${m.id}">${avatarHTML(m)}
        <div class="row-main"><div class="row-name">${esc(displayName(m))}${m.id===S.user?.id?' (Kamu)':''}</div>
        <div class="row-sub">@${esc(m.username||'')} · ${S.online.has(m.id)?'online':'terakhir dilihat '+(m.last_seen_at?fmtDay(m.last_seen_at):'')}</div></div>
        ${m.role==='admin'?'<span class="chip on">Admin</span>':''}</div>`).join('')}
    </div>`);
  $('#pfPhoto').onclick = () => openViewer(convAvatar(c));
  $('#gChat').onclick = closeSheet;
  $('#gCall').onclick = () => { closeSheet(); startCall(convAvatar(c),false); };
  $('#gVideo').onclick = () => { closeSheet(); startCall(convAvatar(c),true); };
  document.querySelectorAll('[data-member]').forEach(r=>r.onclick=()=>openProfile(S.profiles[r.dataset.member]));
}
function openAddContact() {
  openSheet(`<h2>Tambah kontak</h2>
    <p class="hint" style="text-align:left">Masukkan username temanmu untuk menambahkan ke kontak dan mulai mengobrol.</p>
    <div class="label">USERNAME</div>
    <div class="search" id="addField"><span>@ username</span></div>
    <div style="height:18px"></div>
    <button class="btn btn-primary" id="addGo">Simpan kontak</button>
    <div style="height:10px"></div>
    <button class="btn btn-soft" data-close>Batal</button>`);
  let value = '';
  $('#addField').onclick = () => openKeyboard({ value, placeholder:'username', action:'Simpan',
    onChange: v => { value = v.replace(/^@/,'').toLowerCase();
      $('#addField').innerHTML = `<span class="val">@ ${esc(value)}</span>`; },
    onDone: () => { closeKeyboard(); $('#addGo').click(); } });
  $('#addGo').onclick = async () => {
    const username = value.trim().toLowerCase();
    if (!username) return toast('Isi username terlebih dahulu.');
    if (S.demo) return toast('Hubungkan server untuk menambah kontak.');
    const { data: p } = await S.sb.from('profiles').select('*').eq('username', username).maybeSingle();
    if (!p) return toast('Username tidak ditemukan.');
    if (p.id === S.user.id) return toast('Itu username kamu sendiri.');
    S.profiles[p.id] = p;
    await S.sb.from('contacts').upsert({ owner_id:S.user.id, contact_id:p.id });
    closeSheet(); await loadAll(); S.tab='contacts'; renderMain(false);
    toast('Kontak ditambahkan.');
  };
}
function openNewChat() {
  openSheet(`<h2>Chat baru</h2>
    <div class="list-card">
      <div class="row" id="ncGroup"><span style="font-size:22px">👥</span>
        <div class="row-main"><div class="row-name">Grup baru</div></div></div>
      <div class="row" id="ncContact"><span style="font-size:22px">➕</span>
        <div class="row-main"><div class="row-name">Tambah kontak</div></div></div>
    </div>
    <div class="section" style="padding-left:2px">KONTAK</div>
    <div class="list-card">${S.contacts.map(p=>`
      <div class="row" data-nc="${p.id}">${avatarHTML(p)}
      <div class="row-main"><div class="row-name">${esc(displayName(p))}</div>
      <div class="row-sub">@${esc(p.username||'')}</div></div></div>`).join('')
      || '<div class="row"><div class="row-sub">Belum ada kontak.</div></div>'}
    </div>`);
  $('#ncContact').onclick = openAddContact;
  $('#ncGroup').onclick = openNewGroup;
  document.querySelectorAll('[data-nc]').forEach(r=>r.onclick=()=>{ closeSheet(); startDirect(S.profiles[r.dataset.nc]); });
}
function openNewGroup() {
  const picked = new Set(); let title = '';
  openSheet(`<h2>Grup baru</h2>
    <div class="label">NAMA GRUP</div>
    <div class="search" id="grpField"><span>Nama grup</span></div>
    <div class="section" style="padding-left:2px">ANGGOTA</div>
    <div class="list-card">${S.contacts.map(p=>`
      <div class="row" data-pick="${p.id}">${avatarHTML(p)}
      <div class="row-main"><div class="row-name">${esc(displayName(p))}</div></div>
      <span data-check style="color:var(--accent);font-weight:800"></span></div>`).join('')
      || '<div class="row"><div class="row-sub">Tambahkan kontak terlebih dahulu.</div></div>'}
    </div>
    <button class="btn btn-primary" id="grpGo">Buat grup</button>`);
  $('#grpField').onclick = () => openKeyboard({ value:title, placeholder:'Nama grup', action:'Selesai',
    onChange:v=>{ title=v; $('#grpField').innerHTML=`<span class="val">${esc(v)||'Nama grup'}</span>`; },
    onDone:()=>closeKeyboard() });
  document.querySelectorAll('[data-pick]').forEach(r=>r.onclick=()=>{
    const id = r.dataset.pick;
    picked.has(id) ? picked.delete(id) : picked.add(id);
    r.querySelector('[data-check]').textContent = picked.has(id) ? '✓' : '';
  });
  $('#grpGo').onclick = async () => {
    if (!title.trim()) return toast('Isi nama grup terlebih dahulu.');
    if (S.demo) return toast('Hubungkan server untuk membuat grup.');
    const { data, error } = await S.sb.rpc('create_group_conversation',
      { group_title:title.trim(), member_ids:[...picked] });
    if (error) return toast('Gagal membuat grup: ' + error.message);
    closeSheet(); await loadAll();
    openRoom(S.conversations.find(c=>c.id===data));
  };
}
function startCall(p, video) {
  if (!p) return;
  const el = document.createElement('div'); el.className = 'call';
  el.innerHTML = `<p style="opacity:.85;margin:0">${video?'Panggilan video':'Panggilan suara'}</p>
    ${avatarHTML(p)}<h2 style="margin:0;font-size:28px">${esc(displayName(p))}</h2>
    <p id="callState" style="opacity:.85">Menghubungkan…</p>
    <div class="call-btns">
      <button class="call-btn" id="callMute">🎤</button>
      <button class="call-btn end" id="callEnd">📞</button>
      <button class="call-btn" id="callCam">${video?'📹':'🔊'}</button>
    </div>`;
  $('#app').appendChild(el);
  let sec = 0;
  const timer = setInterval(()=>{ sec++;
    const s = $('#callState'); if (s) s.textContent =
      `${String(Math.floor(sec/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`; }, 1000);
  el.querySelector('#callEnd').onclick = () => { clearInterval(timer); el.remove(); };
  el.querySelector('#callMute').onclick = e => e.currentTarget.style.opacity =
    e.currentTarget.style.opacity === '0.45' ? '1' : '0.45';
  el.querySelector('#callCam').onclick = e => e.currentTarget.style.opacity =
    e.currentTarget.style.opacity === '0.45' ? '1' : '0.45';
}

/* ================= KEYBOARD iPHONE IN-APP ================= */
const DICT = 'aku kamu iya oke siap nanti malam mabar jam berapa sudah belum bisa mau pergi pulang kerja makan minum tidur bangun pagi siang sore halo hai terima kasih makasih tolong jangan ayo gas standby jaringan bagus banget setuju file kirim masuk rumah jalan motor hujan panas dingin capek senang sedih rindu sayang cinta teman keluarga ibu bapak adik kakak sekolah kantor uang beli jual harga murah mahal cepat lambat tunggu sebentar sekarang besok kemarin lusa minggu bulan tahun hari ini itu ini dia mereka kita kalian semua orang anak main game menang kalah rank bintang heroik'.split(' ');
const EMOJIS = '😀 😂 🥰 😍 😎 🤔 😅 🙏 👍 👎 👏 🔥 ❤️ 💯 🎉 😴 🤣 😭 😡 🥳 🤝 👀 ✨ 💪 🙌 😇 🤗 😏 😐 😑 🙄 😬 🤐 🤫 🫡 🫠 🥹 😋 🤤 😜 🤪 😝 🤑 🤠 😈 👻 💀 🎃 😺 🙀 🐶 🐱 🦁 🐸 🐵 🙈 🙉 🙊 🍔 🍕 🍜 🍚 ☕ 🍵 🍺 ⚽ 🏀 🎮 🎧 🎵 🚗 ✈️ 🏠 🌙 ⭐ 🌈 ☀️ 🌧️ ⚡ ❄️ 💧 🌊 🌴 🌸 🍀 💎 🔑 📱 💻 📷 🎁 💰 📌 ✅ ❌ ⚠️ 💬 🔔'.split(' ');
function openKeyboard(opts) {
  closeKeyboard(true);
  const host = opts.host || (() => { const h = document.createElement('div');
    h.style.cssText = 'position:absolute;left:0;right:0;bottom:0;z-index:45';
    $('#app').appendChild(h); return h; })();
  let value = opts.value || '', mode = opts.emoji ? 'emoji' : 'abc', shift = false, caps = false, lastShift = 0;
  const kb = document.createElement('div'); kb.className = 'kb';
  kb.style.fontSize = (S.kbSize/100) + 'em';
  host.appendChild(kb);
  $('#tabbar')?.classList.add('hide');
  const emit = () => opts.onChange?.(value);
  const suggestions = () => {
    const word = (value.split(/\s+/).pop() || '').toLowerCase();
    if (!word) return ['aku','iya','oke'];
    const hits = DICT.filter(w=>w.startsWith(word) && w!==word).slice(0,2);
    return [word, ...hits, ...DICT.filter(w=>!hits.includes(w)&&w!==word)].slice(0,3);
  };
  function render() {
    const h = Math.round(46 * S.kbSize/100);
    const key = (label, act, cls='') => `<button class="key ${cls}" data-k="${esc(act)}" style="height:${h}px">${label}</button>`;
    let rows = '';
    if (mode === 'emoji') {
      rows = `<div class="emoji-grid">${EMOJIS.map(e=>`<button data-emoji="${e}">${e}</button>`).join('')}</div>
        <div class="kb-row">${key('ABC','abc','wide')}${key('␣',' ','space')}${key('⌫','back','wide')}${key(opts.action||'Kirim','done','wide')}</div>`;
    } else {
      const layout = mode === 'abc'
        ? ['qwertyuiop','asdfghjkl','zxcvbnm']
        : mode === '123' ? ['1234567890','-/:;()Rp&@"','.,?!\''] : ['[]{}#%^*+=','_\\|~<>$€£¥','.,?!\''];
      rows = layout.map((row,i)=>{
        const keys = [...row].map(ch => key(shift||caps ? ch.toUpperCase() : ch, ch)).join('');
        if (i < 2) return `<div class="kb-row">${keys}</div>`;
        const left = mode==='abc' ? key(caps?'⇪':'⇧','shift','wide') : key(mode==='123'?'#+=':'123','sym','wide');
        return `<div class="kb-row">${left}${keys}${key('⌫','back','wide')}</div>`;
      }).join('')
      + `<div class="kb-row">${key(mode==='abc'?'123':'ABC','mode','wide')}${key('😊','emoji','wide')}
         ${key('spasi',' ','space')}${key('🎤','dictate','wide')}${key(opts.action||'Kirim','done','wide')}</div>`;
    }
    kb.innerHTML = `<div class="kb-suggest">${suggestions().map(s=>`<button data-sug="${esc(s)}">${esc(s)}</button>`).join('')}
      <button data-k="close" style="flex:0 0 44px">⌄</button></div>${rows}`;
    kb.querySelectorAll('[data-sug]').forEach(b=>b.onclick=()=>{
      value = value.replace(/\S*$/, b.dataset.sug) + ' '; emit(); render(); });
    kb.querySelectorAll('[data-emoji]').forEach(b=>b.onclick=()=>{ value += b.dataset.emoji; emit(); });
    kb.querySelectorAll('[data-k]').forEach(b=>{
      b.addEventListener('pointerdown', e => {
        e.preventDefault();
        const k = b.dataset.k;
        if (k.length === 1 && mode === 'abc') {
          const pop = document.createElement('span'); pop.className='pop';
          pop.textContent = shift||caps ? k.toUpperCase() : k; b.appendChild(pop);
          setTimeout(()=>pop.remove(), 260);
        }
        press(k, b);
      });
    });
  }
  let backTimer;
  function press(k, btn) {
    if (k === 'back') {
      value = value.slice(0,-1); emit(); render();
      clearInterval(backTimer);
      backTimer = setInterval(()=>{ value = value.slice(0,-1); emit(); }, 90);
      const stop = () => { clearInterval(backTimer); render();
        removeEventListener('pointerup', stop); };
      addEventListener('pointerup', stop);
      return;
    }
    if (k === 'shift') { const now = Date.now();
      if (now - lastShift < 350) { caps = !caps; shift = false; } else shift = !shift;
      lastShift = now; return render(); }
    if (k === 'mode') { mode = mode==='abc' ? '123' : 'abc'; return render(); }
    if (k === 'sym') { mode = mode==='123' ? 'sym' : '123'; return render(); }
    if (k === 'emoji') { mode = 'emoji'; return render(); }
    if (k === 'abc') { mode = 'abc'; return render(); }
    if (k === 'close') return closeKeyboard();
    if (k === 'done') return opts.onDone ? opts.onDone(value) : closeKeyboard();
    if (k === 'dictate') return dictate(v=>{ value += (value && !value.endsWith(' ') ? ' ' : '') + v; emit(); render(); });
    value += (shift||caps) && mode==='abc' ? k.toUpperCase() : k;
    if (shift && !caps) shift = false;
    emit(); render();
  }
  // Slide / glide typing: seret menyambung antar huruf.
  let glide = null;
  kb.addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-k]');
    if (b && b.dataset.k.length === 1 && mode === 'abc') glide = [b.dataset.k];
  });
  kb.addEventListener('pointermove', e => {
    if (!glide) return;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-k]');
    const ch = el?.dataset.k;
    if (ch && ch.length === 1 && glide[glide.length-1] !== ch) { glide.push(ch); el.classList.add('hit');
      setTimeout(()=>el.classList.remove('hit'), 160); }
  });
  kb.addEventListener('pointerup', () => {
    if (glide && glide.length >= 3) {
      const seq = glide.join('');
      const word = DICT.find(w => w[0]===seq[0] && w[w.length-1]===seq[seq.length-1] &&
        [...w].every(ch=>seq.includes(ch))) || seq;
      value = value.slice(0, -(glide.length - 1)) + word + ' ';
      emit(); render();
    }
    glide = null;
  });
  // Geser turun dari bar saran untuk menutup.
  let sy = null;
  kb.addEventListener('pointerdown', e => { if (e.target.closest('.kb-suggest')) sy = e.clientY; });
  kb.addEventListener('pointermove', e => { if (sy !== null && e.clientY - sy > 56) { sy = null; closeKeyboard(); } });
  render();
  S.kb = { host, kb, setValue: v => { value = v; render(); }, getValue: () => value };
}
function closeKeyboard(instant = false) {
  if (!S.kb) return;
  S.kb.kb.remove();
  if (S.kb.host.id !== 'kbHost') S.kb.host.remove();
  S.kb = null;
  if (!S.sheet) $('#tabbar')?.classList.remove('hide');
}
function dictate(cb) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return toast('Dikte suara belum tersedia di perangkat ini.');
  const r = new SR(); r.lang = 'id-ID';
  r.onresult = e => cb(e.results[0][0].transcript);
  r.onerror = () => toast('Dikte suara gagal.');
  r.start(); toast('Mendengarkan…');
}

/* ================= WHATSAPP DI CHATTER (jembatan notifikasi) =================
   Membaca notifikasi WhatsApp yang masuk di HP ini dan membalas lewat aksi
   balas cepat notifikasinya. Tanpa barcode; hanya pesan yang muncul sebagai
   notifikasi, bukan riwayat lama atau media ukuran penuh. */
let waListenerBound = false;
async function openWa(from) {
  applyTheme();
  S.wa = { from, enabled: false, conversations: [], room: null, messages: [], draft: '',
    native: Capacitor.isNativePlatform(), view: 'chats',
    media: { granted: false, items: [], thumbs: {} } };
  if (!waListenerBound && S.wa.native) {
    waListenerBound = true;
    WaBridge.addListener('waMessage', () => { if (S.wa) refreshWa(); });
    CapApp.addListener('resume', () => { if (S.wa) refreshWa(); });
  }
  await refreshWa();
}
async function refreshWa() {
  if (!S.wa) return;
  if (S.wa.native) {
    try {
      const state = await WaBridge.getState();
      S.wa.enabled = !!state.enabled;
      S.wa.conversations = state.conversations || [];
      if (S.wa.room) {
        const fresh = S.wa.conversations.find(c => c.id === S.wa.room.id);
        if (fresh) S.wa.room = fresh;
        const data = await WaBridge.getMessages({ id: S.wa.room.id });
        S.wa.messages = data.messages || [];
        S.wa.room.canReply = !!data.canReply;
      }
      if (S.wa.view === 'media' || S.wa.room) {
        const media = await WaBridge.listMedia();
        S.wa.media.granted = !!media.granted;
        S.wa.media.items = media.items || [];
      }
    } catch { /* plugin belum tersedia di build lama */ }
  }
  if (S.wa) S.wa.room ? renderWaRoom() : renderWaList();
}
function closeWa() {
  const from = S.wa?.from;
  S.wa = null; closeKeyboard();
  if (from === 'app' && (S.user || S.demo)) renderMain(false);
  else renderLogin();
}
const waAvatar = title => `<div class="avatar" style="background:#25d366">${esc(initials(title))}</div>`;
function renderWaList() {
  const wa = S.wa;
  if (wa.view === 'media') return renderWaMedia();
  $('#app').innerHTML = `<div class="screen">
    <div class="head"><button class="icon-btn" id="waBack">‹</button><h1>WhatsApp</h1></div>
    <div class="seg" style="margin:0 16px 12px">
      <button class="on" data-wa-view="chats">Pesan</button>
      <button data-wa-view="media">Media</button>
    </div>
    <div class="scroll">
      ${!wa.native ? `<div class="empty">Fitur ini hanya tersedia di aplikasi Android Chatter.</div>`
      : !wa.enabled ? `
        <div class="wa-permit">
          <div class="wa-permit-ic">💬</div>
          <h2>Balas WhatsApp dari Chatter</h2>
          <p>Izinkan Chatter membaca notifikasi WhatsApp di HP ini. Pesan yang masuk akan muncul di sini dan bisa kamu balas langsung, terkirim dari nomor WhatsApp aslimu.</p>
          <p>Pesan hanya tersimpan di HP ini. Riwayat lama dan foto ukuran penuh tidak ikut terbawa.</p>
          <button class="btn btn-primary" id="waPermit">Buka pengaturan akses notifikasi</button>
          <p class="hint">Di pengaturan, aktifkan Chatter, lalu kembali ke sini.</p>
        </div>`
      : wa.conversations.length ? wa.conversations.map(c => `
        <div class="row" data-wa-conv="${esc(c.id)}">
          ${waAvatar(c.title)}
          <div class="row-main"><div class="row-top"><span class="row-name">${esc(c.title)}</span>
            <span class="row-time">${c.lastTime ? fmtDay(c.lastTime) : ''}</span></div>
            <div class="row-top"><span class="row-sub">${esc(c.lastText || '')}</span>
            ${c.unread ? `<span class="badge">${c.unread}</span>` : ''}</div></div>
        </div>`).join('')
      : `<div class="empty">Belum ada pesan WhatsApp yang masuk.<br>Pesan baru yang muncul sebagai notifikasi akan tampil di sini.</div>`}
    </div>
  </div>`;
  $('#waBack').onclick = closeWa;
  document.querySelectorAll('[data-wa-view]').forEach(b => b.onclick = () => {
    S.wa.view = b.dataset.waView; refreshWa();
  });
  $('#waPermit')?.addEventListener('click', async () => {
    try { await WaBridge.openSettings(); } catch { toast('Pengaturan akses notifikasi tidak bisa dibuka.'); }
  });
  document.querySelectorAll('[data-wa-conv]').forEach(r => r.onclick = async () => {
    S.wa.room = S.wa.conversations.find(c => c.id === r.dataset.waConv);
    S.wa.draft = '';
    try { await WaBridge.markRead({ id: S.wa.room.id }); } catch {}
    refreshWa();
  });
}
async function waThumb(item, size = 256) {
  const key = item.id + '_' + size;
  if (S.wa.media.thumbs[key]) return S.wa.media.thumbs[key];
  try {
    const { data } = await WaBridge.getMediaThumb({ uri: item.uri, size });
    S.wa.media.thumbs[key] = data;
    return data;
  } catch { return ''; }
}
function renderWaMedia() {
  const wa = S.wa, media = wa.media;
  $('#app').innerHTML = `<div class="screen">
    <div class="head"><button class="icon-btn" id="waBack">‹</button><h1>WhatsApp</h1></div>
    <div class="seg" style="margin:0 16px 12px">
      <button data-wa-view="chats">Pesan</button>
      <button class="on" data-wa-view="media">Media</button>
    </div>
    <div class="scroll">
      ${!wa.native ? `<div class="empty">Fitur ini hanya tersedia di aplikasi Android Chatter.</div>`
      : !media.granted ? `
        <div class="wa-permit">
          <div class="wa-permit-ic">🖼️</div>
          <h2>Foto & video WhatsApp</h2>
          <p>Izinkan Chatter membaca foto dan video yang tersimpan di HP ini agar media WhatsApp terbaru bisa ditampilkan di sini. Media hanya dibaca di HP ini, tidak dikirim ke server mana pun.</p>
          <p>Tanpa izin ini, pesan teks tetap bisa dibaca dan dibalas seperti biasa.</p>
          <button class="btn btn-primary" id="waMediaPermit">Izinkan foto & video</button>
        </div>`
      : media.items.length ? `
        <div class="wa-grid">${media.items.map(it => `
          <button class="wa-cell" data-wa-media="${esc(it.id)}">
            <span class="wa-cell-ph">${it.type === 'video' ? '▶' : '🖼️'}</span>
            ${it.type === 'video' ? '<span class="wa-cell-badge">▶ Video</span>' : ''}
          </button>`).join('')}
        </div>
        <p class="hint" style="padding:14px 24px">Menampilkan foto & video WhatsApp yang tersimpan di HP ini. Media yang belum terunduh di WhatsApp atau disembunyikan dari galeri mungkin tidak muncul.</p>`
      : `<div class="empty">Belum ada foto atau video WhatsApp yang tersimpan di HP ini.<br>Media yang belum terunduh di WhatsApp atau disembunyikan dari galeri mungkin tidak muncul.</div>`}
    </div>
  </div>`;
  $('#waBack').onclick = closeWa;
  document.querySelectorAll('[data-wa-view]').forEach(b => b.onclick = () => {
    S.wa.view = b.dataset.waView; refreshWa();
  });
  $('#waMediaPermit')?.addEventListener('click', async () => {
    try {
      const { granted } = await WaBridge.requestMediaPermission();
      if (!granted) toast('Izin foto & video belum diberikan.');
    } catch { toast('Izin foto & video tidak bisa diminta.'); }
    refreshWa();
  });
  // Muat thumbnail bertahap agar tetap ringan.
  media.items.slice(0, 45).forEach(async it => {
    const data = await waThumb(it);
    const cell = document.querySelector(`[data-wa-media="${CSS.escape(it.id)}"]`);
    if (cell && data) cell.insertAdjacentHTML('afterbegin', `<img src="${data}" alt="">`);
  });
  document.querySelectorAll('[data-wa-media]').forEach(cell => cell.onclick = () =>
    openWaMediaViewer(media.items.find(it => it.id === cell.dataset.waMedia)));
}
async function openWaMediaViewer(item) {
  if (!item) return;
  const v = document.createElement('div'); v.className = 'viewer';
  v.innerHTML = `<span class="vname">${esc(fmtDay(item.time))}</span>
    ${item.type === 'video' && item.path
      ? `<video controls autoplay playsinline style="max-width:100%;max-height:100%" src="${esc(Capacitor.convertFileSrc(item.path))}"></video>`
      : '<p style="color:#fff">Memuat…</p>'}
    <button class="close">✕</button>`;
  $('#app').appendChild(v);
  v.querySelector('.close').onclick = () => v.remove();
  if (item.type !== 'video' || !item.path) {
    const data = await waThumb(item, 1024);
    const p = v.querySelector('p');
    if (p && data) p.outerHTML = `<img src="${data}" alt="Foto">`;
    else if (p) p.textContent = 'Pratinjau tidak tersedia.';
  }
}
function renderWaRoom() {
  const wa = S.wa, c = wa.room;
  $('#app').innerHTML = `<div class="screen">
    <div class="room-head">
      <button class="icon-btn" id="waBack">‹</button>
      ${waAvatar(c.title)}
      <div class="room-title"><b>${esc(c.title)}</b><span>WhatsApp</span></div>
    </div>
    <div class="msgs" id="waMsgs"></div>
    ${c.canReply ? `
    <div class="composer">
      <div class="pill"><div class="text ${wa.draft ? '' : 'ph'}" id="waText">${wa.draft ? esc(wa.draft) : 'Pesan'}</div></div>
      <button class="send-btn" id="waSend">➤</button>
    </div>` : `
    <div class="wa-noreply">Pesan ini tidak menyediakan aksi balas, jadi belum bisa dibalas dari sini. Tunggu pesan WhatsApp baru masuk, lalu coba lagi.</div>`}
    <div id="kbHost"></div>
  </div>`;
  renderWaMessages();
  $('#waBack').onclick = () => { S.wa.room = null; closeKeyboard(); refreshWa(); };
  if (c.canReply) {
    const sync = () => {
      const el = $('#waText'); if (!el) return;
      el.className = 'text' + (wa.draft ? '' : ' ph');
      el.innerHTML = wa.draft ? esc(wa.draft) + '<span class="caret"></span>' : 'Pesan';
    };
    $('#waText').onclick = () => openKeyboard({ value: wa.draft, placeholder: 'Pesan', host: $('#kbHost'),
      onChange: v => { wa.draft = v; sync(); }, onDone: () => sendWaReply() });
    $('#waSend').onclick = sendWaReply;
  }
}
function renderWaMessages() {
  const host = $('#waMsgs'); if (!host) return;
  // Kaitkan bubble foto/video ke media tersimpan berdasarkan kedekatan waktu.
  // Ini perkiraan tampilan saja, bukan kepastian pengirimnya.
  const matchFor = m => {
    if (m.image || m.outgoing || !S.wa.media.granted) return null;
    const isPhoto = /foto|📷/i.test(m.text || ''), isVideo = /video|🎥/i.test(m.text || '');
    if (!isPhoto && !isVideo) return null;
    return S.wa.media.items.find(it => it.type === (isVideo ? 'video' : 'image')
      && Math.abs(it.time - m.time) < 3 * 60 * 1000) || null;
  };
  host.innerHTML = S.wa.messages.map(m => {
    const match = matchFor(m);
    return `
    <div class="msg ${m.outgoing ? 'out' : 'in'}">
      ${!m.outgoing && m.sender && m.sender !== S.wa.room.title ? `<span class="sender">${esc(m.sender)}</span>` : ''}
      ${m.image ? `<img class="photo" src="${esc(Capacitor.convertFileSrc(m.image))}" alt="Foto">` : ''}
      ${match ? `<img class="photo" data-wa-match="${esc(match.id)}" alt="${match.type === 'video' ? 'Video' : 'Foto'}">` : ''}
      ${m.text ? esc(m.text) : ''}
      <span class="meta">${fmtTime(m.time)}</span>
    </div>`;
  }).join('')
    || '<div class="empty">Belum ada pesan.</div>';
  host.querySelectorAll('[data-wa-match]').forEach(async img => {
    const item = S.wa.media.items.find(it => it.id === img.dataset.waMatch);
    if (!item) return;
    const data = await waThumb(item, 512);
    if (data) { img.src = data; img.onclick = () => openWaMediaViewer(item); }
    else img.remove();
  });
  requestAnimationFrame(() => { host.scrollTop = host.scrollHeight; });
}
async function sendWaReply() {
  const wa = S.wa, text = wa.draft.trim();
  if (!text) return;
  wa.draft = ''; S.kb?.setValue('');
  const el = $('#waText');
  if (el) { el.className = 'text ph'; el.textContent = 'Pesan'; }
  try {
    await WaBridge.reply({ id: wa.room.id, title: wa.room.title, text });
    await refreshWa();
  } catch (e) {
    wa.draft = text;
    toast(e?.message || 'Balasan gagal terkirim.');
    refreshWa();
  }
}

/* ================= DEMO (lihat tampilan) ================= */
function startDemo() {
  S.demo = true;
  S.user = { id:'me' };
  S.profile = { id:'me', display_name:'Kamu', username:'kamu' };
  const mk = (id,name,username,online) => ({ id, display_name:name, username,
    last_seen_at:new Date(Date.now()-36e5).toISOString(), _online:online });
  const altair = mk('a','Altair','altair',true), sinta = mk('s','Sinta','sinta',true),
        raka = mk('r','Raka','raka'), dimas = mk('d','Dimas','dimas');
  [altair,sinta,raka,dimas].forEach(p=>S.profiles[p.id]=p);
  S.online = new Set(['a','s']);
  S.contacts = [altair,dimas,raka,sinta];
  const now = Date.now();
  const dm = (id,p,msgs) => ({ id, kind:'direct', updated_at:new Date(now).toISOString(),
    members:[{user_id:'me',role:'member'},{user_id:p.id,role:'member'}],
    last:msgs[msgs.length-1], unread:0, demoMessages:msgs });
  const m = (sender,body,min) => ({ id:Math.random()+'', sender_id:sender, kind:'text', body,
    created_at:new Date(now-min*6e4).toISOString() });
  S.conversations = [
    { id:'g1', kind:'group', title:'Mabar Squad', description:'Ruang ngobrol Mabar Squad. Tetap santai dan saling menghargai.',
      updated_at:new Date(now).toISOString(), unread:0,
      members:[{user_id:'me',role:'member'},{user_id:'r',role:'admin'},{user_id:'d',role:'member'},{user_id:'s',role:'member'}],
      demoMessages:[m('r','Nanti malam mabar jam berapa?',40),m('s','Jam 8 aja, aku baru pulang kerja',38),
        m('me','Siap, aku standby',36),m('d','Gas, jangan telat ya 🔥',35)],
      last:m('d','Gas, jangan telat ya 🔥',35) },
    dm('c1',altair,[m('a','Hai, Chatter-nya udah jadi nih',50),m('me','Wah serius? Coba aku tes kirim pesan ya',48),
      m('a','Boleh dong. Coba juga foto, voice note, sama stikernya',44)]),
    dm('c2',sinta,[m('me','File-nya udah aku kirim ya',90),m('s','Udah masuk, makasih banyak!',65)]),
    dm('c3',raka,[m('me','Naik bintang 4, jaringan lagi bersahabat',180)]),
    dm('c4',dimas,[m('me','Jadi, pagi aja biar nggak antre',300)])
  ];
  renderMain();
}

/* ================= BOOT ================= */
async function boot() {
  applyTheme();
  const sb = makeClient();
  if (!sb) return renderLogin();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return renderLogin();
  S.user = session.user;
  const { data: profile } = await sb.from('profiles').select('*').eq('id', S.user.id).maybeSingle();
  if (!profile?.username) return renderProfileSetup();
  S.profile = profile; S.profiles[profile.id] = profile;
  enterApp();
}
boot();
