import './style.css';
import { createClient } from '@supabase/supabase-js';
import { Capacitor } from '@capacitor/core';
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
  sb: null, user: null, profile: null, local: false,
  tab: 'chat', conversations: [], contacts: [], profiles: {},
  room: null, messages: [], online: new Set(), typing: {},
  theme: store.get('theme','system'), accent: store.get('accent','#0a84ff'),
  kbSize: store.get('kbSize',100), nicknames: store.get('nicknames',{}),
  channel: null, presence: null, sheet: null, kb: null, call: null,
  filter: 'semua', search: ''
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

/* ===== Ikon SVG (tanpa emoji di UI) ===== */
const ICON_PATHS = {
  status:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  phone:'<path d="M5.2 3.8h3l1.5 4.2-2 1.6a12.6 12.6 0 0 0 5.7 5.7l1.6-2 4.2 1.5v3a2 2 0 0 1-2.1 2A16.8 16.8 0 0 1 3.2 5.9a2 2 0 0 1 2-2.1Z"/>',
  video:'<rect x="2.8" y="6.5" width="12.4" height="11" rx="3"/><path d="m15.2 10.6 5-2.9v8.6l-5-2.9"/>',
  users:'<circle cx="9" cy="8.2" r="3.4"/><path d="M3.2 19.4c.7-3 3-4.6 5.8-4.6s5.1 1.6 5.8 4.6"/><path d="M15.6 5.3a3.4 3.4 0 0 1 0 5.9M17.8 15c1.6.7 2.7 2.1 3.1 4.4"/>',
  chat:'<path d="M12 4.2c4.9 0 8.8 3.3 8.8 7.4s-3.9 7.4-8.8 7.4c-1 0-2-.14-2.9-.4L4.6 20l1.2-3.4C4.2 15.2 3.2 13.5 3.2 11.6 3.2 7.5 7.1 4.2 12 4.2Z"/>',
  settings:'<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>',
  search:'<circle cx="11" cy="11" r="6.5"/><path d="m15.8 15.8 4.4 4.4"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  chevL:'<path d="m14.5 5-7 7 7 7"/>',
  chevR:'<path d="m9.5 5 7 7-7 7"/>',
  chevD:'<path d="m5 9.5 7 7 7-7"/>',
  smile:'<circle cx="12" cy="12" r="8.8"/><path d="M8.4 14.2c1 1.4 2.2 2.1 3.6 2.1s2.6-.7 3.6-2.1"/><path d="M9 9.6h.01M15 9.6h.01" stroke-width="2.6"/>',
  mic:'<rect x="9.2" y="3" width="5.6" height="11" rx="2.8"/><path d="M5.8 11.4a6.2 6.2 0 0 0 12.4 0M12 17.6V21"/>',
  send:'<path d="M21 3.4 10.8 13.6M21 3.4 14.6 21l-3.8-7.4L3.4 9.8 21 3.4Z"/>',
  image:'<rect x="3" y="4.5" width="18" height="15" rx="3"/><circle cx="8.6" cy="9.6" r="1.7"/><path d="m4.6 17.6 4.8-4.8 3.4 3.4 2.8-2.8 3.8 3.8"/>',
  sticker:'<path d="M5 3.8h14a1.2 1.2 0 0 1 1.2 1.2v9.6L14.6 20.2H5A1.2 1.2 0 0 1 3.8 19V5A1.2 1.2 0 0 1 5 3.8Z"/><path d="M20.2 14.6h-4.4a1.2 1.2 0 0 0-1.2 1.2v4.4"/><path d="M8.6 13.4c.9 1.2 2 1.8 3.4 1.8s2.5-.6 3.4-1.8M9 9.4h.01M15 9.4h.01" stroke-width="2.4"/>',
  pencil:'<path d="M16.9 4.1a2.1 2.1 0 0 1 3 3L8.6 18.4 4 20l1.6-4.6L16.9 4.1Z"/><path d="m14.8 6.2 3 3"/>',
  speaker:'<path d="M4 9.6v4.8h3.4L12 18.6V5.4L7.4 9.6H4Z"/><path d="M15.4 9.4a3.8 3.8 0 0 1 0 5.2M18 6.8a7.4 7.4 0 0 1 0 10.4"/>',
  x:'<path d="m6 6 12 12M18 6 6 18"/>',
  check:'<path d="m4.5 12.5 5 5L19.5 6.5"/>',
  clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  stop:'<rect x="6.5" y="6.5" width="11" height="11" rx="2.5"/>',
  shift:'<path d="M12 4.5 5.8 11h3.7v8h5V11h3.7L12 4.5Z"/>',
  del:'<path d="M9.2 5.2h9.6a1.7 1.7 0 0 1 1.7 1.7v10.2a1.7 1.7 0 0 1-1.7 1.7H9.2L3.6 12l5.6-6.8Z"/><path d="m11.8 9.6 4.8 4.8M16.6 9.6l-4.8 4.8"/>',
  camera:'<path d="M4 8.2h2.6l1.8-2.7h7.2l1.8 2.7H20a1.4 1.4 0 0 1 1.4 1.4v8.6A1.4 1.4 0 0 1 20 19.6H4a1.4 1.4 0 0 1-1.4-1.4V9.6A1.4 1.4 0 0 1 4 8.2Z"/><circle cx="12" cy="13.6" r="3.4"/>'
};
const icon = (name, size = 22) => `<svg class="ic-svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ''}</svg>`;

const displayName = p => (p && (S.nicknames[p.id] || p.display_name || p.username)) || 'Pengguna';
const ticksHTML = m => {
  if (m.pending) return `<span class="ticks pending">${icon('clock',12)}</span>`;
  const read = m.read, col = read ? '#7dd3fc' : 'rgba(255,255,255,.85)';
  return `<span class="ticks${read?' read':''}"><svg viewBox="0 0 18 11" fill="none" stroke="${col}" stroke-width="1.8" stroke-linecap="round"><path d="M1 6.5 4 9.5 9.5 1.5"/><path d="M7 6.5 10 9.5 15.5 1.5"/></svg></span>`;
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
        <button class="link" id="btnChat">Buka CHAT</button>
      </div>
    </div>
  </div>`;
  setTimeout(() => { const s = $('#splash'); if (s) { s.style.opacity = 0; setTimeout(()=>s.remove(), 420); } }, 650);
  $('#btnGoogle').onclick = loginGoogle;
  $('#btnPhone').onclick = () => toast('Login nomor HP segera tersedia. Gunakan Google untuk masuk.');
  $('#btnServer').onclick = openServerSheet;
  $('#btnChat').onclick = startChat;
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
  if (S.local) return;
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
  if (!missing.length || S.local) return;
  const { data } = await S.sb.from('profiles').select('*').in('id', missing);
  (data || []).forEach(p => S.profiles[p.id] = p);
}
const convTitle = c => c.kind === 'group' ? (c.title || 'Grup')
  : displayName(S.profiles[c.members?.find(m => m.user_id !== S.user?.id)?.user_id]);
const convAvatar = c => c.kind === 'group'
  ? { display_name: c.title || 'Grup', avatar_url: c.avatar_url }
  : S.profiles[c.members?.find(m => m.user_id !== S.user?.id)?.user_id];

function subscribeRealtime() {
  if (S.local || !S.sb) return;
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
  if (S.local || m.sender_id === S.user.id) return;
  await S.sb.from('receipts').upsert(
    { message_id: m.id, user_id: S.user.id, delivered_at: new Date().toISOString(), read_at: new Date().toISOString() },
    { onConflict: 'message_id,user_id' });
}

/* ================= MAIN SHELL ================= */
const TABS = [['status','status','Status'],['calls','phone','Panggilan'],['contacts','users','Kontak'],['chat','chat','Chat'],['settings','settings','Pengaturan']];
function enterApp() { subscribeRealtime(); loadAll().then(() => renderMain()); renderMain(); }

function renderMain(animate = true) {
  applyTheme();
  if (S.room) return renderRoom();
  const unread = S.conversations.reduce((a,c)=>a+(c.unread||0),0);
  const idx = TABS.findIndex(t=>t[0]===S.tab);
  const prevIdx = S._tabIdx ?? idx;
  const tabChanged = prevIdx !== idx;
  S._tabIdx = idx;
  if (!$('#tabbar') || !$('#tabPage')) {
    $('#app').innerHTML = `<div class="screen" ${animate?'':'style="animation:none"'}>
      <div id="tabPage" class="tab-page"></div>
      <nav class="tabbar ${S.sheet||S.kb?'hide':''}" id="tabbar" aria-label="Navigasi utama">
        <div class="lens" id="lens"></div>
        ${TABS.map(([id,ic,label])=>`<button class="tab ${S.tab===id?'on':''}" data-tab="${id}" aria-label="${label}">
          <span class="ic">${icon(ic,23)}</span><span class="tab-label">${label}</span></button>`).join('')}
      </nav></div>`;
    setupTabbar();
    positionLens(idx, true);
  }
  // Perbarui tab aktif + badge tanpa membangun ulang bilah (lensa meluncur spring).
  document.querySelectorAll('#tabbar .tab').forEach(b => {
    b.classList.toggle('on', b.dataset.tab === S.tab);
    b.querySelector('.badge')?.remove();
    if (b.dataset.tab === 'chat' && unread)
      b.insertAdjacentHTML('beforeend', `<span class="badge">${unread}</span>`);
  });
  if (!S.sheet && !S.kb) $('#tabbar')?.classList.remove('hide');
  positionLens(idx);
  ({ chat: pageChat, contacts: pageContacts, status: pageStatus, calls: pageCalls, settings: pageSettings })[S.tab]();
  const page = $('#tabPage');
  if (page && (tabChanged || animate)) {
    page.classList.remove('page-in-l','page-in-r','page-in');
    void page.offsetWidth;
    page.classList.add(tabChanged ? (idx > prevIdx ? 'page-in-r' : 'page-in-l') : 'page-in');
  }
}
function positionLens(idx = TABS.findIndex(t=>t[0]===S.tab), instant = false) {
  const bar = $('#tabbar'), lens = $('#lens'); if (!bar || !lens) return;
  const w = (bar.clientWidth - 14) / 5;
  if (instant) lens.style.transition = 'none';
  lens.style.width = w + 'px'; lens.style.left = (7 + idx * w) + 'px';
  if (instant) requestAnimationFrame(()=>{ lens.style.transition = ''; });
}
function lensFollow(clientX) {
  const bar = $('#tabbar'), lens = $('#lens'); if (!bar || !lens) return;
  const r = bar.getBoundingClientRect(), w = (r.width - 14) / 5;
  const left = Math.max(7, Math.min(r.width - 7 - w, clientX - r.left - w / 2));
  lens.style.width = w + 'px'; lens.style.left = left + 'px';
}
function setupTabbar() {
  const bar = $('#tabbar'); let timer, scrubbing = false, scrubbedAt = 0;
  const idxAt = x => { const r = bar.getBoundingClientRect();
    return Math.max(0, Math.min(4, Math.floor((x - r.left - 7) / ((r.width - 14) / 5)))); };
  bar.addEventListener('pointerdown', e => {
    timer = setTimeout(() => { scrubbing = true; bar.classList.add('scrub');
      bar.setPointerCapture?.(e.pointerId); lensFollow(e.clientX); navigator.vibrate?.(8); }, 300);
  });
  bar.addEventListener('pointermove', e => { if (scrubbing) lensFollow(e.clientX); });
  const end = e => {
    clearTimeout(timer);
    if (scrubbing) { scrubbing = false; scrubbedAt = Date.now(); bar.classList.remove('scrub');
      S.tab = TABS[idxAt(e.clientX)][0]; renderMain(false); }
  };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', () => { clearTimeout(timer); scrubbing=false; bar.classList.remove('scrub'); positionLens(); });
  bar.querySelectorAll('.tab').forEach(b => b.onclick = () => {
    if (scrubbing || Date.now() - scrubbedAt < 350) return;
    if (S.tab === b.dataset.tab) return;
    S.tab = b.dataset.tab; renderMain(false);
  });
}
const headHTML = (title, actions='') => `<div class="head"><h1>${title}</h1>${actions}</div>`;
const searchHTML = ph => `<div class="search" data-search>${icon('search',17)} <span class="${S.search?'val':''}">${esc(S.search||ph)}</span></div>`;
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
    .filter(m=>m.user_id!==S.user?.id && m.user_id!=='chat').map(m=>[m.user_id, S.profiles[m.user_id]])).values()].filter(Boolean);
  $('#tabPage').innerHTML = `
    ${headHTML('Chat', `<button class="icon-btn" id="newChat" aria-label="Chat baru">${icon('plus',21)}</button>`)}
    ${searchHTML('Cari')}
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
      : `<div class="empty"><span class="empty-ic">${icon('chat',30)}</span>Belum ada percakapan.<br>Ketuk tombol tambah atau buka tab Kontak untuk mulai mengobrol.</div>`}
    </div>`;
  bindSearch('Cari', () => renderMain(false));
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
  (m.kind==='photo'?'Foto':m.kind==='voice'?'Pesan suara':m.kind==='sticker'?'Stiker':m.body);

function pageContacts() {
  const list = [...S.contacts].sort((a,b)=>displayName(a).localeCompare(displayName(b)))
    .filter(p=>displayName(p).toLowerCase().includes(S.search.toLowerCase()));
  let lastLetter = '';
  $('#tabPage').innerHTML = `
    ${headHTML('Kontak', `<button class="icon-btn pill-btn" id="addContact">${icon('plus',17)} Tambah</button>`)}
    ${searchHTML('Cari kontak')}
    <div class="scroll">${list.length ? list.map(p=>{
      const letter = displayName(p)[0].toUpperCase();
      const head = letter!==lastLetter ? `<div class="section">${letter}</div>` : ''; lastLetter = letter;
      return head + `<div class="row" data-contact="${p.id}">
        <button data-profile="${p.id}" style="padding:0">${avatarHTML(p)}</button>
        <div class="row-main"><div class="row-name">${esc(displayName(p))}</div>
        <div class="row-sub">@${esc(p.username||'')} · ${S.online.has(p.id)?'online':'terakhir dilihat '+(p.last_seen_at?fmtDay(p.last_seen_at):'')}</div></div>
        <button class="icon-btn" data-call="${p.id}" aria-label="Panggilan suara">${icon('phone',20)}</button>
        <button class="icon-btn" data-video="${p.id}" aria-label="Panggilan video">${icon('video',21)}</button></div>`;
    }).join('') + `<p class="hint" style="margin-top:18px">${list.length} kontak</p>`
    : `<div class="empty"><span class="empty-ic">${icon('users',30)}</span>Belum ada kontak.<br>Tambahkan lewat username temanmu.</div>`}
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
        <span class="plus-ic">${icon('plus',22)}</span></div>
      <div class="section">PEMBARUAN TERKINI</div>
      ${S.contacts.filter(p=>S.online.has(p.id)).map(p=>`
        <div class="row"><button data-profile="${p.id}" style="padding:0">${avatarHTML(p)}</button>
        <div class="row-main"><div class="row-name">${esc(displayName(p))}</div>
        <div class="row-sub">online sekarang</div></div></div>`).join('')
        || `<div class="empty"><span class="empty-ic">${icon('status',30)}</span>Belum ada pembaruan status.</div>`}
    </div>`;
  $('#myStatus').onclick = () => openKeyboard({ value:'', placeholder:'Tulis status…', action:'Posting',
    onDone: async v => { closeKeyboard(); if (!v.trim()) return;
      if (!S.local) await S.sb.from('statuses').insert({ user_id: S.user.id, body: v.trim() });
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
      <button class="icon-btn" data-call="${p.id}" aria-label="Panggilan suara">${icon('phone',20)}</button>
      <button class="icon-btn" data-video="${p.id}" aria-label="Panggilan video">${icon('video',21)}</button></div>`).join('')
      : `<div class="empty"><span class="empty-ic">${icon('phone',30)}</span>Tambahkan kontak untuk memulai panggilan.</div>`}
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
    <div class="section">SERVER</div>
    <div class="list-card">
      <div class="row" id="srvRow"><div class="row-main"><div class="row-name">Pengaturan server</div>
      <div class="row-sub">${config() ? esc(config().url) : 'Belum terhubung'}</div></div><span class="chev">${icon('chevR',18)}</span></div>
    </div>
    <div style="height:14px"></div>
    <button class="btn btn-soft" id="logout" style="color:#ff3b30">Keluar</button>
  </div>`;
  document.querySelectorAll('[data-theme]').forEach(b=>b.onclick=()=>{S.theme=b.dataset.theme;store.set('theme',S.theme);renderMain(false);});
  document.querySelectorAll('[data-accent]').forEach(b=>b.onclick=()=>{S.accent=b.dataset.accent;store.set('accent',S.accent);renderMain(false);});
  $('#kbRange').oninput = e => { S.kbSize = +e.target.value; store.set('kbSize',S.kbSize); $('#kbVal').textContent = S.kbSize+'%'; };
  $('#srvRow').onclick = openServerSheet;
  $('#logout').onclick = async () => { await S.sb?.auth.signOut().catch(()=>{}); location.reload(); };
}

/* ================= ROOM ================= */
async function startDirect(p) {
  if (!p) return;
  if (S.local) { const c = S.conversations.find(c=>c.kind==='direct' && c.members.some(m=>m.user_id===p.id));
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
  if (S.local) { S.messages = conv.localMessages || []; renderMessages(); return; }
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
  $('#app').innerHTML = `<div class="screen room-in">
    <div class="room-head">
      <button class="icon-btn" id="back" aria-label="Kembali">${icon('chevL',22)}</button>
      <button id="roomAvatar" style="padding:0">${avatarHTML(convAvatar(c))}</button>
      <button class="room-title" id="roomTitle"><b>${esc(convTitle(c))}</b><span id="roomSub">${esc(roomSubtitle())}</span></button>
      <button class="icon-btn" id="roomCall" aria-label="Panggilan suara">${icon('phone',20)}</button>
      <button class="icon-btn" id="roomVideo" aria-label="Panggilan video">${icon('video',21)}</button>
    </div>
    <div class="msgs" id="msgs"></div>
    <div class="composer">
      <button class="icon-btn attach-btn" id="attach" aria-label="Lampiran">${icon('plus',22)}</button>
      <div class="pill"><div class="text ${draft?'':'ph'}" id="composerText">${draft?esc(draft):'Pesan'}</div>
        <button class="icon-btn ghost-btn" id="emojiBtn" aria-label="Emoji">${icon('smile',24)}</button></div>
      <button class="send-btn" id="sendBtn" aria-label="Kirim">${icon(draft?'send':'mic',21)}</button>
    </div>
    <div id="kbHost"></div>
  </div>`;
  renderMessages();
  $('#back').onclick = () => { draft=''; closeKeyboard(true);
    const scr = $('#app .screen'); scr?.classList.add('room-out');
    setTimeout(()=>{ S.room = null; loadAll().then(()=>renderMain(false)); renderMain(false); }, 260); };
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
  const sb2 = $('#sendBtn');
  if (sb2) { const want = draft.trim() ? 'send' : 'mic';
    if (sb2.dataset.ic !== want) { sb2.dataset.ic = want; sb2.innerHTML = icon(want,21);
      sb2.classList.remove('pop'); void sb2.offsetWidth; sb2.classList.add('pop'); } }
}
let typingTimer;
function sendTyping() {
  if (S.local || !S.presence) return;
  S.presence.send({ type:'broadcast', event:'typing', payload:{ user:S.user.id, conv:S.room.id, on:true } });
  clearTimeout(typingTimer);
  typingTimer = setTimeout(()=>S.presence?.send({ type:'broadcast', event:'typing',
    payload:{ user:S.user.id, conv:S.room?.id, on:false } }), 1600);
}
function renderMessages(scroll = true) {
  const host = $('#msgs'); if (!host) return;
  const group = S.room?.kind === 'group';
  host.innerHTML = S.messages.map((m,i)=>`
    <div class="msg ${m.sender_id===S.user?.id?'out':'in'}${scroll && i===S.messages.length-1?' new':''}">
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
  S.messages.push(temp); if (S.room) { S.room.last = temp; S.room.updated_at = temp.created_at; } renderMessages();
  if (S.local) {
    temp.pending = false; renderMessages(false);
    setTimeout(()=>{ temp.read = true; renderMessages(false); }, 900);
    setTimeout(()=>{ const other = convAvatar(S.room);
      const reply = { id:'r'+Date.now(), conversation_id:S.room.id, sender_id:other?.id||'x',
        kind:'text', body:'Pesan diterima.', created_at:new Date().toISOString() };
      S.messages.push(reply); S.room.last = reply; S.room.updated_at = reply.created_at;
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
      <div class="row" id="attPhoto"><span class="row-ic">${icon('image',23)}</span><div class="row-main"><div class="row-name">Foto</div></div></div>
      <div class="row" id="attSticker"><span class="row-ic">${icon('sticker',23)}</span><div class="row-main"><div class="row-name">Stiker</div></div></div>
    </div>
    <button class="btn btn-soft" data-close>Batal</button>`);
  $('#attPhoto').onclick = () => {
    const input = document.createElement('input'); input.type='file'; input.accept='image/*';
    input.onchange = async () => { const f = input.files[0]; if (!f) return; closeSheet();
      try { const url = S.local ? URL.createObjectURL(f) : await uploadMedia(f, (f.name.split('.').pop()||'jpg'));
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
      const sb3=$('#sendBtn'); if(sb3){sb3.dataset.ic='mic';sb3.innerHTML=icon('mic',21);}
      const blob = new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' });
      try { const url = S.local ? URL.createObjectURL(blob)
          : await uploadMedia(new File([blob],'voice.webm',{type:blob.type}), 'webm');
        pushMessage('voice','',url); } catch { toast('Pesan suara gagal diunggah.'); }
    };
    recorder.start(); const sb4=$('#sendBtn'); if(sb4){sb4.dataset.ic='stop';sb4.innerHTML=icon('stop',19);}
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
    <button class="close" aria-label="Tutup">${icon('x',20)}</button>`;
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
      <button class="action" id="pfChat"><span class="ic">${icon('chat',23)}</span>Pesan</button>
      <button class="action" id="pfCall"><span class="ic">${icon('phone',22)}</span>Suara</button>
      <button class="action" id="pfVideo"><span class="ic">${icon('video',23)}</span>Video</button>
      <button class="action" id="pfNick"><span class="ic">${icon('pencil',22)}</span>Nama panggilan</button>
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
      <button class="action" id="gChat"><span class="ic">${icon('chat',23)}</span>Pesan</button>
      <button class="action" id="gCall"><span class="ic">${icon('phone',22)}</span>Suara</button>
      <button class="action" id="gVideo"><span class="ic">${icon('video',23)}</span>Video</button>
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
    if (S.local) return toast('Hubungkan server untuk menambah kontak.');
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
      <div class="row" id="ncGroup"><span class="row-ic">${icon('users',23)}</span>
        <div class="row-main"><div class="row-name">Grup baru</div></div></div>
      <div class="row" id="ncContact"><span class="row-ic">${icon('plus',23)}</span>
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
    r.querySelector('[data-check]').innerHTML = picked.has(id) ? icon('check',19) : '';
  });
  $('#grpGo').onclick = async () => {
    if (!title.trim()) return toast('Isi nama grup terlebih dahulu.');
    if (S.local) return toast('Hubungkan server untuk membuat grup.');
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
      <button class="call-btn" id="callMute" aria-label="Bisukan">${icon('mic',27)}</button>
      <button class="call-btn end" id="callEnd" aria-label="Akhiri panggilan">${icon('phone',27)}</button>
      <button class="call-btn" id="callCam" aria-label="Kamera atau speaker">${icon(video?'video':'speaker',27)}</button>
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
const DICT = 'aku kamu iya oke siap nanti malam jam berapa sudah belum bisa mau pergi pulang kerja makan minum tidur bangun pagi siang sore halo hai terima kasih makasih tolong jangan ayo gas standby jaringan bagus banget setuju file kirim masuk rumah jalan motor hujan panas dingin capek senang sedih rindu sayang cinta teman ibu bapak adik kakak sekolah kantor uang beli jual harga murah mahal cepat lambat tunggu sebentar sekarang besok kemarin lusa minggu bulan tahun hari ini itu ini dia mereka kita kalian semua orang anak main game menang kalah rank bintang heroik'.split(' ');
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
        <div class="kb-row">${key('ABC','abc','wide')}${key('␣',' ','space')}${key(icon('del',21),'back','wide')}${key(opts.action||'Kirim','done','wide')}</div>`;
    } else {
      const layout = mode === 'abc'
        ? ['qwertyuiop','asdfghjkl','zxcvbnm']
        : mode === '123' ? ['1234567890','-/:;()Rp&@"','.,?!\''] : ['[]{}#%^*+=','_\\|~<>$€£¥','.,?!\''];
      rows = layout.map((row,i)=>{
        const keys = [...row].map(ch => key(shift||caps ? ch.toUpperCase() : ch, ch)).join('');
        if (i < 2) return `<div class="kb-row">${keys}</div>`;
        const left = mode==='abc' ? key(icon('shift',20),'shift','wide'+(caps?' caps':'')) : key(mode==='123'?'#+=':'123','sym','wide');
        return `<div class="kb-row">${left}${keys}${key(icon('del',21),'back','wide')}</div>`;
      }).join('')
      + `<div class="kb-row">${key(mode==='abc'?'123':'ABC','mode','wide')}${key(icon('smile',22),'emoji','wide')}
         ${key('spasi',' ','space')}${key(icon('mic',20),'dictate','wide')}${key(opts.action||'Kirim','done','wide')}</div>`;
    }
    kb.innerHTML = `<div class="kb-suggest">${suggestions().map(s=>`<button data-sug="${esc(s)}">${esc(s)}</button>`).join('')}
      <button data-k="close" class="kb-close" aria-label="Tutup keyboard">${icon('chevD',20)}</button></div>${rows}`;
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
  const { host, kb } = S.kb; S.kb = null;
  const done = () => { kb.remove(); if (host.id !== 'kbHost') host.remove(); };
  if (instant) done();
  else { kb.classList.add('kb-out'); setTimeout(done, 300); }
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

/* ================= CHAT (uji lokal) ================= */
function startChat() {
  S.local = true;
  S.user = { id:'me' };
  S.profile = { id:'me', display_name:'Kamu', username:'kamu' };
  const chat = { id:'chat', display_name:'CHAT', username:'chat',
    last_seen_at:new Date().toISOString(), _online:true };
  S.profiles = { chat };
  S.online = new Set(['chat']);
  S.contacts = [];
  const msgs = [{ id:'chat-awal', sender_id:'chat', kind:'text',
    body:'Kirim pesan untuk menguji tampilan dan animasi Chatter.',
    created_at:new Date().toISOString() }];
  S.conversations = [{ id:'chat', kind:'direct', updated_at:new Date().toISOString(),
    members:[{user_id:'me',role:'member'},{user_id:'chat',role:'member'}],
    last:msgs[msgs.length-1], unread:0, localMessages:msgs }];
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
