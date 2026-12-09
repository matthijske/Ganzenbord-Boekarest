'use strict';
/* =====================================================================
   GANZENBORD BOEKAREST — app.js (v11)
   Eén script voor drie rollen:
   - TV / tablet : de "host". Houdt de volledige spelstatus bij.
   - Scheids     : client. Stuurt beslissingen naar de TV.
   - Speler      : client. Gooit, loopt en beantwoordt vragen.
   De TV is altijd de baas: elk bericht wordt gecontroleerd tegen de
   huidige spelfase, zodat dubbele tikken niets kunnen verstoren.
   ===================================================================== */

// ---------------------------------------------------------------------
// 1. CONSTANTEN
// ---------------------------------------------------------------------
const PLAYER_COLORS = ['#ef4444', '#3b82f6', '#eab308', '#22c55e', '#ec4899', '#06b6d4', '#f97316', '#a3e635', '#f472b6', '#818cf8'];
const RO_FLAG_SVG = `<svg viewBox="0 0 3 2" style="width:1.15em;height:0.8em;vertical-align:-0.12em;border-radius:2px;display:inline-block;box-shadow:0 0 2px rgba(0,0,0,0.6);"><rect width="1" height="2" x="0" fill="#002B7F"/><rect width="1" height="2" x="1" fill="#FCD116"/><rect width="1" height="2" x="2" fill="#CE1126"/></svg>`;
const SILENT_WAV = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

const PEER_OPTS = { debug: 0 };
const HEARTBEAT_MS = 3000;          // TV stuurt elke 3s een PING
const OFFLINE_AFTER_MS = 10000;     // geen teken van leven na 10s = offline
const SAVE_MAX_AGE_MS = 12 * 3600 * 1000;

const STORAGE_TV = 'gzb_tv_state_v6';
const STORAGE_PLAYER = 'gzb_player_v6';
const STORAGE_REF = 'gzb_ref_v6';

const TV_DICE_SCALE = 0.8;          // grootte van de dobbelsteen in de rechterbalk van de TV

const RPS_OPTIONS = {
  steen:  { icon: '✊', label: 'Steen' },
  papier: { icon: '✋', label: 'Papier' },
  schaar: { icon: '✌️', label: 'Schaar' }
};
const RPS_BEATS = { steen: 'schaar', papier: 'steen', schaar: 'papier' };

const CARD_REASONS = [
  'Spelbederf',
  'Te kleine slokken',
  'Valsspelen',
  'Kritiek op de leiding'
];

const DICE_ROTATIONS = {
  1: { x: 0, y: 0 },
  6: { x: 0, y: 180 },
  2: { x: 0, y: 90 },
  5: { x: 0, y: -90 },
  3: { x: -90, y: 0 },
  4: { x: 90, y: 0 }
};

const CATEGORIES = [
  { id: 'roemenie',    name: `${RO_FLAG_SVG} Roemenië`, short: 'Roemenië', icon: RO_FLAG_SVG },
  { id: 'wk',          name: '🌍 Het WK',               short: 'Het WK',   icon: '🌍' },
  { id: 'video_audio', name: '🎬 Video & Audio',        short: 'Media',    icon: '🎬' },
  { id: 'foto',        name: '📸 Foto',                 short: 'Foto',     icon: '📸' },
  { id: 'algemeen',    name: '⚽ Algemeen',             short: 'Algemeen', icon: '⚽' },
  { id: 'paspoort',    name: '🪪 Spelerspaspoort',      short: 'Paspoort', icon: '🪪' },
  { id: 'waarde',      name: '💶 Marktwaarde',          short: 'Waarde',   icon: '💶' }
];
const CATEGORY_IDS = CATEGORIES.map(c => c.id);
const ALL_POOL_IDS = [...CATEGORY_IDS, 'kopduel'];

const SPECIAL_TILES = {
  1:  { type: 'start',   icon: '🛖', short: 'Dugout',        title: 'De dugout (start)', desc: 'Hier begint de wedstrijd!' },
  6:  { type: 'special', icon: '⚡', short: 'Counter -> 12', title: 'De snelle counter!', desc: 'Je snijdt door de defensie: vlieg direct door naar vak 12 én deel 3 slokken uit!', action: 'JUMP', target: 12, rule: 'Counter: door naar 12 + deel 3 slokken uit' },
  17: { type: 'special', icon: '💵', short: 'Omkoping',      title: 'Je hebt de scheids omgekocht!', desc: 'Een envelopje onder tafel: de scheids neemt verplicht 1 shotje en jij gaat 2 vakjes extra vooruit.', action: 'MOVE_REL', offset: 2, rule: 'Omkoping: scheids 1 shotje, jij 2 vakjes vooruit' },
  24: { type: 'special', icon: '🍺', short: 'Kater',         title: 'Kater van zaterdagnacht!', desc: 'Kies: 1 beurt overslaan óf direct 4 slokken drinken om door te spelen!', action: 'CHOICE_KATER', rule: 'Kater: 1 beurt overslaan óf 4 slokken' },
  31: { type: 'special', icon: '🩼', short: 'Kruisband',     title: 'Kruisbandblessure!', desc: 'Kermend op het gras: 2 wedstrijden (beurten) overslaan én trek een atje!', action: 'SKIP', turns: 2, rule: 'Kruisband: 2 beurten overslaan + atje' },
  33: { type: 'special', icon: '🫖', short: 'Lauwe thee',    title: 'Te veel thee in de rust!', desc: 'Te laat voor de 2e helft: 1 beurt overslaan én 3 slokken drinken!', action: 'SKIP', turns: 1, rule: 'Lauwe thee: 1 beurt overslaan + 3 slokken' },
  38: { type: 'special', icon: '🤬', short: 'Kritiek',       title: 'Kritiek op de leiding!', desc: 'Steen, papier, schaar tegen de scheids! De verliezer neemt direct een shotje.', action: 'RPS', rule: 'Kritiek: steen-papier-schaar tegen de scheids, verliezer een shotje' },
  41: { type: 'special', icon: '😴', short: 'Slapende VAR',  title: 'De VAR ligt te slapen!', desc: 'Je scoort een zuivere buitenspelgoal! Vlieg door naar vak 47 én deel 2 shotjes uit!', action: 'JUMP', target: 47, rule: 'Slapende VAR: door naar 47 + deel 2 shotjes uit' },
  46: { type: 'special', icon: '🔄', short: 'Wissel 80\'',   title: 'Tactische wissel!', desc: 'Je ruilt van plek met de speler die helemaal achteraan staat (die speler neemt 2 slokken)! Sta je zelf achteraan? Dan gebeurt er niks.', action: 'SWAP_LAST', rule: 'Wissel: ruil met de laatste (die neemt 2 slokken)' },
  52: { type: 'special', icon: '🟥', short: 'Rode kaart',    title: 'Directe rode kaart!', desc: 'Natrappen! 2 beurten schorsing én neem een shotje!', action: 'SKIP', turns: 2, rule: 'Rode kaart: 2 beurten schorsing + shotje' },
  58: { type: 'special', icon: '💀', short: 'Blunder 94\'',  title: 'Gigantische blunder in minuut 94!', desc: 'Eigen goal in blessuretijd: terug naar vak 18 én trek een atje!', action: 'JUMP', target: 18, rule: 'Blunder in minuut 94: terug naar 18 + atje' },
  63: { type: 'finish',  icon: '🍻', short: 'Kantine',       title: 'De kantine!', desc: 'Als allereerste in de kantine: Kampioen van het ganzenbord!', rule: 'Kantine: precies uitkomen = Kampioen! Te ver = terugkaatsen, 1 slok per vakje terug' }
};

const BOARD_TILES = [];
(function buildBoardTiles() {
  let normalCounter = 0;
  for (let i = 1; i <= 63; i++) {
    if (SPECIAL_TILES[i]) {
      BOARD_TILES.push({ num: i, ...SPECIAL_TILES[i] });
    } else {
      const catObj = CATEGORIES[normalCounter % CATEGORIES.length];
      normalCounter++;
      BOARD_TILES.push({ num: i, type: 'normal', cat: catObj.id, catName: catObj.name, icon: catObj.icon, short: catObj.short });
    }
  }
})();

function computeSpiralCoordinates(cols, rows) {
  const coords = [];
  let top = 0, bottom = rows - 1, left = 0, right = cols - 1;
  while (top <= bottom && left <= right) {
    for (let c = left; c <= right; c++) coords.push({ r: top, c, dir: c < right ? '→' : '↓' });
    top++;
    for (let r = top; r <= bottom; r++) coords.push({ r, c: right, dir: r < bottom ? '↓' : '←' });
    right--;
    if (top <= bottom) {
      for (let c = right; c >= left; c--) coords.push({ r: bottom, c, dir: c > left ? '←' : '↑' });
      bottom--;
    }
    if (left <= right) {
      for (let r = bottom; r >= top; r--) coords.push({ r, c: left, dir: r > top ? '↑' : '→' });
      left++;
    }
  }
  return coords;
}

// ---------------------------------------------------------------------
// 2. HULPFUNCTIES
// ---------------------------------------------------------------------
const $ = (id) => document.getElementById(id);

function esc(value) {
  return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function setDisplay(id, value) {
  const el = $(id);
  if (el) el.style.display = value;
}

function showToast(text, ms) {
  const t = $('toast');
  if (!t) return;
  t.innerText = text;
  t.style.display = 'block';
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => { t.style.display = 'none'; }, ms || 3500);
}

function lsGet(key) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : null; } catch (e) { return null; }
}
function lsSet(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
}
function lsDel(key) {
  try { localStorage.removeItem(key); } catch (e) {}
}

function randomId(prefix) {
  return prefix + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
}
function cleanId(id) {
  return String(id || '').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 24);
}
function cleanName(name) {
  return String(name || '').trim().slice(0, 12) || 'Speler';
}
function makeRoomCode() {
  return Math.floor(1000 + Math.random() * 9000).toString();
}
function catLabel(id) {
  const c = CATEGORIES.find(x => x.id === id);
  if (c) return c.name;
  return id === 'kopduel' ? '💥 Kopduel' : esc(id || 'Vraag');
}
function catLabelText(id) {
  const c = CATEGORIES.find(x => x.id === id);
  if (c) return c.short;
  return id === 'kopduel' ? 'Kopduel' : (id || 'Vraag');
}

// Eén gedeelde AudioContext (browsers stoppen met geluid als je er te veel maakt)
let sharedAudioCtx = null;
function getAudioCtx() {
  try {
    if (!sharedAudioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === 'suspended') sharedAudioCtx.resume();
    return sharedAudioCtx;
  } catch (e) { return null; }
}

function playAudioBeep(freq, duration) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.00001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration + 0.02);
  } catch (e) {}
}

// Scherm aan laten (minder verbroken verbindingen doordat telefoons in slaap vallen)
let wakeLock = null;
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
  } catch (e) {}
}
// Vangnet: waarschuw voordat de TV per ongeluk wordt gesloten of ververst tijdens een spel.
window.addEventListener('beforeunload', (e) => {
  if (myRole === 'tv' && gameStarted) {
    saveTVState();
    e.preventDefault();
    e.returnValue = '';
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (myRole) requestWakeLock();
  if (myRole === 'player' || myRole === 'ref') clientCheckConnection();
});

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
}

// Eigen meldingsvenster binnen de app.
// (Browsermeldingen zoals confirm/alert bevriezen de pagina, waardoor de
// verbinding met de TV kan wegvallen. Daarom gebruiken we die niet meer.)
let appDialogActions = [];
function appDialog(opts) {
  const o = opts || {};
  const ov = $('app-dialog');
  if (!ov) return;
  appDialogActions = (o.buttons || [{ label: 'OK', cls: 'btn-green' }]).map(b => b.action || null);
  $('app-dialog-title').innerText = o.title || '';
  $('app-dialog-title').style.display = o.title ? 'block' : 'none';
  if (o.html) $('app-dialog-text').innerHTML = o.html;
  else $('app-dialog-text').innerText = o.text || '';
  $('app-dialog-buttons').innerHTML = (o.buttons || [{ label: 'OK', cls: 'btn-green' }]).map((b, i) =>
    `<button class="btn ${b.cls || 'btn-ghost'}" style="width:100%;" onclick="appDialogClick(${i})">${esc(b.label)}</button>`
  ).join('');
  ov.style.display = 'flex';
}
function appDialogClick(i) {
  const action = appDialogActions[i];
  closeAppDialog();
  if (typeof action === 'function') action();
}
function closeAppDialog() {
  setDisplay('app-dialog', 'none');
  appDialogActions = [];
}
function appConfirm(text, onYes, opts) {
  const o = opts || {};
  appDialog({
    title: o.title || 'Weet je het zeker?',
    text,
    buttons: [
      { label: o.yes || '✅ Ja', cls: o.yesCls || 'btn-green', action: onYes },
      { label: o.no || '✖️ Annuleren', cls: 'btn-ghost' }
    ]
  });
}
function appAlert(text, title, onOk) {
  appDialog({ title: title || '', text, buttons: [{ label: 'OK', cls: 'btn-green', action: onOk }] });
}

// Avatar met initialen (voor spelers zonder selfie of zonder telefoon)
function makeAvatar(name, color) {
  const initials = String(name || '?').trim().split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase() || '?';
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' fill='${color || '#334155'}'/><text x='50' y='50' dy='.35em' text-anchor='middle' font-family='Arial,sans-serif' font-weight='bold' font-size='44' fill='#fff'>${esc(initials)}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
function avatarOf(p) {
  return (p && p.selfie) || makeAvatar(p ? p.name : '?', p ? p.color : '');
}

// ---------------------------------------------------------------------
// 3. VRAGEN (vragen.csv)
// ---------------------------------------------------------------------
function emptyPools() {
  const o = {};
  ALL_POOL_IDS.forEach(id => { o[id] = []; });
  return o;
}

let QUESTION_POOLS = emptyPools();
let askedQuestionKeys = new Set();
let csvReport = { loaded: false, ok: false, total: 0, counts: {}, warnings: [] };

const CAT_ALIASES = {
  roemenie: 'roemenie', romania: 'roemenie', roemeens: 'roemenie',
  wk: 'wk', het_wk: 'wk', wereldkampioenschap: 'wk',
  video_audio: 'video_audio', videoaudio: 'video_audio', video: 'video_audio', audio: 'video_audio', media: 'video_audio', video_en_audio: 'video_audio',
  foto: 'foto', fotos: 'foto', afbeelding: 'foto',
  algemeen: 'algemeen',
  paspoort: 'paspoort', spelerspaspoort: 'paspoort', spelers_paspoort: 'paspoort',
  waarde: 'waarde', marktwaarde: 'waarde',
  kopduel: 'kopduel', kop_duel: 'kopduel'
};

function normalizeCatId(raw) {
  const s = String(raw || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z_ ]/g, ' ')
    .trim()
    .replace(/[\s_]+/g, '_');
  return CAT_ALIASES[s] || null;
}

function normalizeType(raw, mediaPath) {
  const t = String(raw || '').toLowerCase().trim();
  if (['foto', 'video', 'audio', 'tekst'].includes(t)) {
    if (t === 'tekst' || mediaPath) return t;
  }
  if (['afbeelding', 'image', 'img', 'plaatje', 'photo'].includes(t) && mediaPath) return 'foto';
  if (['geluid', 'sound', 'muziek'].includes(t) && mediaPath) return 'audio';
  if (!mediaPath) return 'tekst';
  const ext = String(mediaPath).split('?')[0].split('.').pop().toLowerCase();
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'avif'].includes(ext)) return 'foto';
  if (['mp4', 'webm', 'mov', 'm4v', 'ogv'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'oga'].includes(ext)) return 'audio';
  return t || 'tekst';
}

// Echte CSV-parser: snapt aanhalingstekens, puntkomma's in tekst en enters in een cel.
function parseCSV(text) {
  text = String(text || '').replace(/^﻿/, '');
  const firstLine = (text.split(/\r?\n/).find(l => l.trim().length > 0) || '');
  const delim = (firstLine.split(';').length >= firstLine.split(',').length) ? ';' : ',';
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && field.trim() === '') {
      field = '';
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field); field = '';
    } else if (ch === '\n') {
      row.push(field); rows.push(row); row = []; field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

async function loadQuestionsFromCSV() {
  try {
    const res = await fetch('vragen.csv?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = await res.text();
    const rows = parseCSV(text);

    const fresh = emptyPools();
    const unknownCats = {};
    let noQuestion = 0;

    rows.forEach((cols, i) => {
      if (!cols || cols.every(c => !String(c).trim())) return;
      const rawCat = String(cols[0] || '').trim();
      const cat = normalizeCatId(rawCat);
      if (i === 0 && !cat) return; // kopregel
      if (!cat) { unknownCats[rawCat || '(leeg)'] = (unknownCats[rawCat || '(leeg)'] || 0) + 1; return; }
      const get = (n) => (cols[n] !== undefined ? String(cols[n]).trim() : '');
      const q = get(4);
      if (!q) { noQuestion++; return; }
      const media = get(3);
      const ansMedia = get(7);
      fresh[cat].push({
        idKey: `${cat}_${i}_${q.slice(0, 25)}`,
        cat,
        priority: parseInt(get(1), 10) || 2,
        type: normalizeType(get(2), media),
        media,
        q,
        a: get(5) || '-',
        ansType: normalizeType(get(6), ansMedia),
        ansMedia,
        good: get(8) || 'Deel 3 slokken uit',
        bad: get(9) || 'Neem 3 slokken',
        group: get(10).toUpperCase() === 'JA'
      });
    });

    QUESTION_POOLS = fresh;
    const counts = {};
    ALL_POOL_IDS.forEach(id => { counts[id] = fresh[id].length; });
    const total = Object.values(counts).reduce((s, n) => s + n, 0);
    const warnings = [];
    Object.keys(unknownCats).forEach(k => warnings.push(`${unknownCats[k]} regel(s) met onbekende categorie "${k}" overgeslagen`));
    if (noQuestion) warnings.push(`${noQuestion} regel(s) zonder vraagtekst overgeslagen`);
    ALL_POOL_IDS.forEach(id => { if (counts[id] === 0) warnings.push(`Geen vragen in categorie ${catLabelText(id)}`); });
    csvReport = { loaded: true, ok: total > 0, total, counts, warnings };
  } catch (err) {
    csvReport = { loaded: true, ok: false, total: 0, counts: {}, warnings: [`vragen.csv kon niet geladen worden (${err.message})`] };
  }
  renderCsvStatusTV();
  sendToRefs({ type: 'CSV_STATUS', report: csvReport });
}

function csvStatusHtml(report) {
  if (!report || !report.loaded) return '⏳ Vragenlijst inladen...';
  let html = report.ok
    ? `<div style="color:#10b981;font-weight:800;">✅ vragen.csv geladen: ${report.total} vragen</div>`
    : `<div style="color:#f87171;font-weight:800;">❌ Geen vragen geladen</div>`;
  if (report.ok) {
    html += `<div class="csv-counts">${ALL_POOL_IDS.map(id => `<span>${esc(catLabelText(id))}: <b>${report.counts[id] || 0}</b></span>`).join('')}</div>`;
  }
  if (report.warnings && report.warnings.length) {
    html += `<div class="csv-warnings">${report.warnings.map(w => `⚠️ ${esc(w)}`).join('<br>')}</div>`;
  }
  return html;
}

function renderCsvStatusTV() {
  const el = $('tv-csv-status');
  if (el) el.innerHTML = csvStatusHtml(csvReport);
}

function availablePool(catId) {
  return (QUESTION_POOLS[catId] || []).filter(item => !askedQuestionKeys.has(item.idKey));
}

function drawUniqueQuestion(catId) {
  const pool = availablePool(catId);
  if (pool.length === 0) return null;
  const prio1 = pool.filter(item => item.priority === 1);
  const candidates = prio1.length > 0 ? prio1 : pool;
  const picked = candidates[Math.floor(Math.random() * candidates.length)];
  askedQuestionKeys.add(picked.idKey);
  return picked;
}

function drawSpecificQuestion(catId, idKey) {
  const picked = availablePool(catId).find(item => item.idKey === idKey);
  if (!picked) return null;
  askedQuestionKeys.add(picked.idKey);
  return picked;
}

function getRemainingQuestionsCatalog() {
  const counts = {};
  const catalog = {};
  ALL_POOL_IDS.forEach(id => {
    const pool = availablePool(id).sort((a, b) => a.priority - b.priority);
    counts[id] = pool.length;
    catalog[id] = pool.map(item => ({ idKey: item.idKey, priority: item.priority, q: item.q, a: item.a, type: item.type }));
  });
  return { counts, catalog };
}

function fullQ(q) {
  return q ? { ...q } : null;
}
// Spelers krijgen het antwoord niet mee
function playerQ(q) {
  return q ? { cat: q.cat, q: q.q, type: q.type, group: q.group } : null;
}

// ---------------------------------------------------------------------
// 4. GEDEELDE STATUS
// ---------------------------------------------------------------------
let peer = null;
let connections = [];   // TV: alle verbindingen
let clientConn = null;  // scheids/speler: verbinding met de TV
let myRole = '';
let myPlayerId = '';
let myName = '';
let mySelfieData = '';
let cameraStream = null;
let myRoomCode = '';

// TV-status
let PLAYERS = [];
let gameStarted = false;
let freePlayMode = false;
let turnOrder = [];
let currentTurnIndex = 0;
let phase = 'lobby';
let round = null;              // { mode, q, targetIds, ... }
let receivedAnswers = {};
let roundVerdicts = {};
let tieBreakerIds = [];
let firstStarterId = '';
let pendingSpecialTile = null;
let turnRoll = null;
let rpsState = null;
let varState = null;
let varWindow = { open: false, eligible: [] };
let screenLog = [];
let connByPlayer = {};
let kickedIds = new Set();
let tvRoomCode = '';
let tvWinnerName = '';
let heartbeatTimer = null;
let resumePhase = '';
let activeCard = null;         // kaart die nu in beeld staat (tot de scheids hem weghaalt)
let activeBounce = null;       // terugkaats-melding die nu in beeld staat (tot de scheids hem weghaalt)
// Waar is de huidige beurt gebleven? Nodig om na een crash/refresh van de tablet goed verder te gaan.
//  'board'   = speler heeft nog niet gelopen
//  'landed'  = speler loopt/staat op zijn nieuwe vak (moveTarget), de opdracht van dat vak moet nog
//  'kopduel' = kopduel is beslist, de gooier moet nog 1 vak verschuiven (naar moveTarget)
//  'done'    = beurt is klaar, de volgende speler is aan de beurt
let turnStage = 'board';
let moveTarget = null;
let landNoKopduel = false;

// ---------------------------------------------------------------------
// 5. TV / TABLET (HOST)
// ---------------------------------------------------------------------
const tvAudioPlayer = new Audio();
tvAudioPlayer.preload = 'auto';
const tvVideoPlayer = document.createElement('video');
tvVideoPlayer.preload = 'auto';
tvVideoPlayer.playsInline = true;
tvVideoPlayer.controls = true;
tvVideoPlayer.className = 'tv-fit-media';
let activeTVMediaType = '';

tvVideoPlayer.addEventListener('error', () => {
  if (activeTVMediaType === 'video') reportMediaError(tvVideoPlayer.getAttribute('src'));
});
tvAudioPlayer.addEventListener('error', () => {
  if (activeTVMediaType === 'audio') {
    reportMediaError(tvAudioPlayer.getAttribute('src'));
    const btn = $('tv-audio-status-btn');
    if (btn) btn.innerText = '⚠️ Audio kon niet laden';
  }
});

function reportMediaError(path) {
  if (myRole !== 'tv') return;
  sendToRefs({ type: 'TOAST', text: `⚠️ Media laadt niet (${path || 'onbekend'}). Kies zo nodig via "Andere vraag" een nieuwe vraag.` });
}

function unlockTabletMedia() {
  getAudioCtx();
  try {
    tvAudioPlayer.src = SILENT_WAV;
    tvAudioPlayer.muted = true;
    const pa = tvAudioPlayer.play();
    if (pa && pa.then) pa.then(() => { tvAudioPlayer.pause(); tvAudioPlayer.muted = false; }).catch(() => { tvAudioPlayer.muted = false; });
    else tvAudioPlayer.muted = false;
  } catch (e) {}
  try {
    tvVideoPlayer.muted = true;
    const pv = tvVideoPlayer.play();
    if (pv && pv.then) pv.then(() => { tvVideoPlayer.pause(); tvVideoPlayer.muted = false; }).catch(() => { tvVideoPlayer.muted = false; });
    else tvVideoPlayer.muted = false;
  } catch (e) {}
}

function initTV(resume, force) {
  const saved = lsGet(STORAGE_TV);
  if (!resume && !force && saved && saved.gameStarted && Date.now() - (saved.savedAt || 0) < SAVE_MAX_AGE_MS) {
    appConfirm(
      `Er staat nog een spel opgeslagen (kamer ${saved.code}). Weet je zeker dat je een NIEUW spel start? Het oude spel is dan weg.`,
      () => initTV(false, true),
      { title: '📺 Nieuw spel starten?', yes: '🆕 Ja, nieuw spel', yesCls: 'btn-red' }
    );
    return;
  }

  unlockTabletMedia();
  requestWakeLock();
  myRole = 'tv';
  setDisplay('view-select', 'none');
  setDisplay('tv-view', 'block');
  setDisplay('fs-toggle', 'block');

  const legend = document.querySelector('.cat-legend');
  if (legend) legend.innerHTML = CATEGORIES.map(c => `<span>${c.name}</span>`).join('') + '<span>💥 Kopduel</span>';
  renderRulesBox();

  buildSpiralBoard();

  let code = '';
  if (resume && saved && saved.code) {
    restoreTVState(saved);
    code = saved.code;
  } else {
    lsDel(STORAGE_TV);
    code = makeRoomCode();
  }
  setRoomCode(code);

  renderLobbyTV();
  renderTokens();
  updateTVLeaderboard();
  startHost(code, !!resume);
  startHeartbeat();
  // Emoji's en lettertypes laden soms iets later: dan nog een keer passend maken.
  setTimeout(() => fitSidebar(true), 400);
  setTimeout(() => fitSidebar(true), 1500);

  loadQuestionsFromCSV().then(() => {
    if (resume) applyResumePhase();
  });
}

// Rechterbalk: alle speciale vakjes + de vaste regels
function renderRulesBox() {
  const box = $('tv-rules-box');
  if (!box) return;
  const tiles = Object.keys(SPECIAL_TILES).map(Number).sort((a, b) => a - b)
    .filter(n => SPECIAL_TILES[n].rule)
    .map(n => `<div class="rule-line"><b>${n}</b> ${SPECIAL_TILES[n].icon} ${esc(SPECIAL_TILES[n].rule)}</div>`).join('');
  box.innerHTML = `
    <div class="rules-head">⭐ Speciale vakjes</div>
    ${tiles}
    <div class="rules-head" style="margin-top:4px;">⚖️ Regels & kaarten</div>
    <div class="rule-line">🟨 <b>Geel:</b> 5 slokken | <b>2e geel:</b> 1 beurt + atje</div>
    <div class="rule-line">🟥 <b>Rood:</b> 2 beurten + atje</div>
    <div class="rule-line">💥 <b>Kopduel:</b> alleen de gooier verschuift (win +1, verlies -1) • verliezer: shotje</div>
    <div class="rule-line">📺 <b>VAR (1x per vraag, na de uitslag):</b> gelijk = scheids atje & VAR houden | ongelijk = shotje & VAR kwijt</div>
  `;
  fitSidebar(true);
}

// De rechterbalk scrollt nooit: past de inhoud niet, dan wordt alle tekst in de balk
// stapje voor stapje kleiner gemaakt tot alles precies past (ook met veel spelers).
function fitSidebar(force) {
  if (myRole !== 'tv') return;
  const sb = $('tv-sidebar');
  if (!sb || !sb.clientHeight) return;
  // Alleen opnieuw rekenen als er iets veranderd is (scheelt werk tijdens het lopen van een pion)
  const lb = $('tv-leaderboard');
  const rules = $('tv-rules-box');
  const key = [window.innerWidth, window.innerHeight, sb.clientHeight, lb ? lb.innerHTML.length : 0, rules ? rules.innerHTML.length : 0].join('|');
  if (!force && key === fitSidebar._lastKey) return;
  fitSidebar._lastKey = key;
  const overflows = () => sb.scrollHeight > sb.clientHeight + 1;
  let scale = 1;
  sb.style.setProperty('--sb-scale', scale);
  let guard = 0;
  while (overflows() && scale > 0.5 && guard++ < 30) {
    scale = Math.round((scale - 0.025) * 1000) / 1000;
    sb.style.setProperty('--sb-scale', scale);
  }
}

function setRoomCode(code) {
  tvRoomCode = code;
  if ($('tv-room-code')) $('tv-room-code').innerText = code;
  if ($('tv-room-code-badge')) $('tv-room-code-badge').innerText = code;
}

function setTVNetStatus(text) {
  if ($('tv-net-status')) $('tv-net-status').innerText = text;
  if ($('tv-lobby-net')) $('tv-lobby-net').innerText = text;
}

function startHost(code, isResume) {
  setTVNetStatus('⏳ Verbinden met server...');
  if (peer) { try { peer.destroy(); } catch (e) {} }
  peer = new Peer('gzb-' + code, PEER_OPTS);

  peer.on('open', () => setTVNetStatus('🟢 Online'));
  peer.on('connection', setupHostConnection);
  peer.on('disconnected', () => {
    setTVNetStatus('🟠 Server kwijt, opnieuw verbinden...');
    setTimeout(() => {
      try { if (peer && !peer.destroyed && peer.disconnected) peer.reconnect(); } catch (e) {}
    }, 1500);
  });
  peer.on('error', (err) => {
    const type = err && err.type;
    if (type === 'unavailable-id') {
      if (isResume || gameStarted) {
        // Na een refresh houdt de server de oude code nog even vast: blijf proberen.
        setTVNetStatus('⏳ Kamercode wordt vrijgegeven, even geduld...');
        setTimeout(() => startHost(code, true), 3000);
      } else {
        const nc = makeRoomCode();
        setRoomCode(nc);
        startHost(nc, false);
      }
    } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(type)) {
      setTVNetStatus('🔴 Geen verbinding met server, opnieuw proberen...');
      setTimeout(() => {
        try {
          if (peer && !peer.destroyed && peer.disconnected) peer.reconnect();
          else if (!peer || peer.destroyed) startHost(tvRoomCode, true);
        } catch (e) { startHost(tvRoomCode, true); }
      }, 3000);
    } else if (type === 'browser-incompatible') {
      setTVNetStatus('❌ Deze browser ondersteunt geen WebRTC');
    }
  });
}

function setupHostConnection(conn) {
  conn.gzbRole = '';
  conn.gzbPlayerId = '';
  conn.lastSeen = Date.now();
  connections.push(conn);

  conn.on('data', (data) => {
    if (!data || typeof data !== 'object') return;
    conn.lastSeen = Date.now();
    if (conn.gzbPlayerId && connByPlayer[conn.gzbPlayerId] === conn) {
      const p = getPlayer(conn.gzbPlayerId);
      if (p) {
        p.lastSeen = Date.now();
        if (!p.online) setPlayerOnline(p, true);
      }
    }
    if (data.type === 'PONG') return;
    if (data.type === 'PING') { sendTo(conn, { type: 'PONG' }); return; }
    try {
      handleTVIncomingData(data, conn);
    } catch (e) {
      console.error('Fout bij verwerken van', data.type, e);
    }
    saveTVState();
  });
  conn.on('close', () => onHostConnClosed(conn));
  conn.on('error', () => onHostConnClosed(conn));
}

function onHostConnClosed(conn) {
  connections = connections.filter(c => c !== conn);
  if (conn.gzbPlayerId && connByPlayer[conn.gzbPlayerId] === conn) {
    delete connByPlayer[conn.gzbPlayerId];
    const p = getPlayer(conn.gzbPlayerId);
    if (p) setPlayerOnline(p, false);
  }
}

function startHeartbeat() {
  clearInterval(heartbeatTimer);
  heartbeatTimer = setInterval(() => {
    const now = Date.now();
    connections.forEach(c => sendTo(c, { type: 'PING', t: now }));
    PLAYERS.forEach(p => {
      if (!p.manual && p.online && now - (p.lastSeen || 0) > OFFLINE_AFTER_MS) setPlayerOnline(p, false);
    });
    // Extra vangnet: sla de stand ook regelmatig op (niet alleen na een bericht).
    saveTVState();
  }, HEARTBEAT_MS);
}

function setPlayerOnline(p, online) {
  if (p.manual) return; // spelers zonder telefoon worden door de scheids bediend
  if (!!p.online === online) return;
  p.online = online;
  if (online) p.lastSeen = Date.now();
  renderLobbyTV();
  renderTokens();
  updateTVLeaderboard();
  syncPlayers();
  if (gameStarted) {
    sendToRefs({ type: 'TOAST', text: online ? `✅ ${p.name} is weer verbonden` : `📵 ${p.name} heeft geen verbinding meer` });
  }
}

// --- Versturen ---
function sendTo(conn, msg) {
  if (conn && conn.open) {
    try { conn.send(msg); } catch (e) {}
  }
}
function broadcastToAll(msg) {
  connections.forEach(c => { if (c.gzbRole) sendTo(c, msg); });
}
function sendToRefs(msg) {
  connections.forEach(c => { if (c.gzbRole === 'ref') sendTo(c, msg); });
}

// Het "schermlogboek": de berichten die het huidige scherm bepalen.
// Bij herverbinden krijgt een telefoon deze opnieuw, zodat hij precies
// terugkomt waar het spel is.
function logScreen(msg, to, reset) {
  if (reset) screenLog = [];
  screenLog = screenLog.filter(e => !(e.msg.type === msg.type && e.to === to));
  screenLog.push({ msg, to });
}
function removeFromLog(type) {
  screenLog = screenLog.filter(e => e.msg.type !== type);
}
function emit(msg, opts) {
  const o = opts || {};
  const to = o.to || 'all';
  if (o.log !== false) logScreen(msg, to, !!o.reset);
  connections.forEach(c => {
    if (!c.gzbRole) return;
    if (to === 'all' || c.gzbRole === to) sendTo(c, msg);
  });
}
function replayScreenTo(conn) {
  screenLog.forEach(e => {
    if (e.to === 'all' || e.to === conn.gzbRole) sendTo(conn, e.msg);
  });
  if (activeCard) sendTo(conn, { type: 'CARD_PENALTY_DISPLAY', ...activeCard });
  if (activeBounce) sendTo(conn, { type: 'BOUNCE_DISPLAY', replay: true, ...activeBounce });
}

function getPlayer(id) {
  return PLAYERS.find(p => p.id === id);
}
function currentPlayer() {
  return getPlayer(turnOrder[currentTurnIndex]);
}
function publicPlayers() {
  return PLAYERS.map(p => ({
    id: p.id, name: p.name, color: p.color, pos: p.pos, skipTurns: p.skipTurns,
    yellowCards: p.yellowCards, varLeft: p.varLeft, online: !!p.online, orderRoll: p.orderRoll,
    manual: !!p.manual
  }));
}
function syncPlayers() {
  broadcastToAll({ type: 'SYNC_PLAYERS', players: publicPlayers(), gameStarted, freePlayMode, currentPlayerId: gameStarted ? (turnOrder[currentTurnIndex] || '') : '' });
}
function sendSelfiesToRefs(conn, only) {
  const selfies = {};
  PLAYERS.forEach(p => { if (!only || only.includes(p.id)) selfies[p.id] = avatarOf(p); });
  const msg = { type: 'PLAYER_SELFIES', selfies };
  if (conn) sendTo(conn, msg); else sendToRefs(msg);
}
function nextColor() {
  const used = PLAYERS.map(p => p.color);
  return PLAYER_COLORS.find(c => !used.includes(c)) || PLAYER_COLORS[PLAYERS.length % PLAYER_COLORS.length];
}

// --- Opslaan / hervatten (voor als de tablet ververst of crasht) ---
function saveTVState() {
  if (myRole !== 'tv') return;
  const savePhase = freePlayMode ? 'free' : (phase === 'gameover' ? 'gameover' : ((gameStarted && turnOrder.length) ? 'game' : 'lobby'));
  lsSet(STORAGE_TV, {
    code: tvRoomCode,
    savedAt: Date.now(),
    players: PLAYERS.map(p => ({ id: p.id, name: p.name, selfie: p.selfie, color: p.color, pos: p.pos, skipTurns: p.skipTurns, yellowCards: p.yellowCards, varLeft: p.varLeft, orderRoll: p.orderRoll, manual: !!p.manual })),
    turnOrder,
    currentTurnIndex,
    gameStarted,
    freePlayMode,
    asked: [...askedQuestionKeys],
    phase: savePhase,
    winnerName: tvWinnerName,
    kicked: [...kickedIds],
    turnStage,
    moveTarget,
    landNoKopduel
  });
}

function restoreTVState(s) {
  PLAYERS = (s.players || []).map(p => ({ ...p, online: !!p.manual, lastSeen: 0 }));
  turnOrder = (s.turnOrder || []).filter(id => PLAYERS.some(p => p.id === id));
  currentTurnIndex = Math.min(s.currentTurnIndex || 0, Math.max(0, turnOrder.length - 1));
  gameStarted = !!s.gameStarted;
  freePlayMode = !!s.freePlayMode;
  askedQuestionKeys = new Set(s.asked || []);
  tvWinnerName = s.winnerName || '';
  kickedIds = new Set(s.kicked || []);
  resumePhase = s.phase || 'lobby';
  turnStage = s.turnStage || 'board';
  moveTarget = typeof s.moveTarget === 'number' ? s.moveTarget : null;
  landNoKopduel = !!s.landNoKopduel;
}

function applyResumePhase() {
  if (resumePhase === 'free') {
    freePlayMode = true;
    enterFreePick();
  } else if (resumePhase === 'gameover') {
    phase = 'gameover';
    hideAllTVOverlays();
    showWinOverlay(tvWinnerName);
    emit({ type: 'GAME_FINISHED_WIN', winnerName: tvWinnerName }, { reset: true });
  } else if (resumePhase === 'game' && turnOrder.length) {
    gameStarted = true;
    resumeTurn();
  } else {
    gameStarted = false;
    phase = 'lobby';
    PLAYERS.forEach(p => { p.orderRoll = 0; });
    setDisplay('tv-lobby-overlay', 'flex');
  }
  syncPlayers();
  saveTVState();
}

// Na een crash/refresh van de tablet: ga verder waar de beurt gebleven was.
// - Had de speler nog niet gelopen: hij mag (opnieuw) gooien.
// - Stond hij al op zijn nieuwe vak: hij krijgt de vraag/opdracht van dat vak (opnieuw).
// - Was de vraag al afgerond: de volgende speler is aan de beurt.
function resumeTurn() {
  const stage = turnStage;
  const target = moveTarget;
  const noKd = landNoKopduel;
  goToBoard(false);
  const p = currentPlayer();
  if (!p) return;
  if (stage === 'done') { goToBoard(true); return; }
  if (stage !== 'landed' && stage !== 'kopduel') return;
  if (typeof target === 'number' && target >= 1 && target <= 63) p.pos = target;
  turnStage = 'landed';
  moveTarget = p.pos;
  landNoKopduel = stage === 'landed' && noKd;
  phase = 'moving';
  renderTokens();
  updateTVLeaderboard();
  syncPlayers();
  evaluateTileArrival(p, { noKopduel: landNoKopduel });
  saveTVState();
}

// --- Inkomende berichten op de TV ---
function handleTVIncomingData(data, conn) {
  const handler = TV_HANDLERS[data.type];
  if (handler) handler(data, conn);
}

const TV_HANDLERS = {
  PLAYER_JOIN(data, conn) {
    const id = cleanId(data.playerId);
    if (!id) return;
    if (kickedIds.has(id)) { sendTo(conn, { type: 'PLAYER_KICKED', playerId: id }); return; }

    const old = connByPlayer[id];
    if (old && old !== conn) {
      old.gzbPlayerId = '';
      try { old.close(); } catch (e) {}
    }
    conn.gzbRole = 'player';
    conn.gzbPlayerId = id;
    connByPlayer[id] = conn;

    let p = getPlayer(id);
    const isNew = !p;
    if (!p) {
      p = {
        id, name: cleanName(data.name), selfie: data.selfie || '', color: nextColor(),
        pos: 1, orderRoll: 0, skipTurns: 0, yellowCards: 0, varLeft: true, online: true, lastSeen: Date.now()
      };
      PLAYERS.push(p);
      if (gameStarted && turnOrder.length > 0) turnOrder.push(id);
    } else {
      if (data.selfie) p.selfie = data.selfie;
      if (data.name) p.name = cleanName(data.name);
      if (p.manual) p.manual = false; // telefoon doet het weer: speler speelt weer zelf
    }
    p.online = true;
    p.lastSeen = Date.now();

    sendTo(conn, { type: 'WELCOME', playerId: id, roomCode: tvRoomCode, reconnect: !isNew, gameStarted });
    renderLobbyTV();
    renderTokens();
    updateTVLeaderboard();
    syncPlayers();
    sendSelfiesToRefs(null, [id]);
    if (gameStarted) {
      sendToRefs({ type: 'TOAST', text: isNew ? `➕ ${p.name} doet mee en sluit achteraan aan` : `✅ ${p.name} is weer verbonden` });
    }
    replayScreenTo(conn);
  },

  REF_JOIN(data, conn) {
    conn.gzbRole = 'ref';
    sendTo(conn, { type: 'REF_WELCOME', gameStarted, roomCode: tvRoomCode });
    sendTo(conn, { type: 'SYNC_PLAYERS', players: publicPlayers(), gameStarted, freePlayMode, currentPlayerId: gameStarted ? (turnOrder[currentTurnIndex] || '') : '' });
    sendSelfiesToRefs(conn);
    sendTo(conn, { type: 'CSV_STATUS', report: csvReport });
    replayScreenTo(conn);
  },

  REF_KICK_PLAYER(data) {
    kickPlayer(cleanId(data.playerId));
  },

  REF_START_GAME() {
    if (phase !== 'lobby' || PLAYERS.length === 0) return;
    gameStarted = true;
    startWiegeloot();
  },

  PLAYER_WIEGELOOT_ROLL(data) {
    if (phase !== 'wiegeloot') return;
    const p = getPlayer(data.playerId);
    if (!p || !tieBreakerIds.includes(p.id) || p.orderRoll > 0) return;
    p.orderRoll = clampDie(data.roll);
    renderTVRollOrder();
    checkWiegelootComplete();
  },

  REF_ROLL_MISSING() {
    if (phase !== 'wiegeloot') return;
    tieBreakerIds.forEach(id => {
      const p = getPlayer(id);
      if (p && p.orderRoll === 0) p.orderRoll = Math.floor(Math.random() * 6) + 1;
    });
    renderTVRollOrder();
    checkWiegelootComplete();
  },

  REF_SET_CUSTOM_ORDER(data) {
    if (phase !== 'order') return;
    const order = [];
    (data.order || []).forEach(id => { if (getPlayer(id) && !order.includes(id)) order.push(id); });
    PLAYERS.forEach(p => { if (!order.includes(p.id)) order.push(p.id); });
    turnOrder = order;
    currentTurnIndex = 0;
    goToBoard(false);
  },

  // Scheids slaat de beurt over (direct vanaf het bord, of namens een geschorste speler)
  REF_SKIP_TURN() {
    if (phase !== 'board' && phase !== 'skip') return;
    const p = currentPlayer();
    if (p && p.skipTurns > 0) p.skipTurns--;
    goToBoard(true);
  },

  // Scheids geeft de beurt: geschorste spelers mogen dan zelf hun beurt overslaan
  REF_ALLOW_ROLL() {
    if (phase !== 'board') return;
    const p = currentPlayer();
    if (!p) return;
    if (p.skipTurns > 0) beginSkipPhase(p);
    else beginRollPhase(p);
  },

  // Geschorste speler tikt zelf op "Sla mijn beurt over"
  PLAYER_SKIP_TURN(data) {
    if (phase !== 'skip') return;
    if (data.playerId !== turnOrder[currentTurnIndex]) return;
    const p = currentPlayer();
    if (p && p.skipTurns > 0) p.skipTurns--;
    goToBoard(true);
  },

  PLAYER_DICE_ROLL(data) {
    if (phase !== 'roll' || turnRoll !== null) return;
    if (data.playerId !== turnOrder[currentTurnIndex]) return;
    acceptRoll(clampDie(data.roll), false);
  },

  // Scheids gooit namens de speler: digitaal (willekeurig) of met de worp van een echte dobbelsteen.
  REF_ROLL_FOR_PLAYER(data, conn) {
    const v = parseInt(data && data.value, 10);
    const chosen = v >= 1 && v <= 6 ? v : 0;
    if (phase === 'board') {
      const p = currentPlayer();
      if (!p) return;
      if (p.skipTurns > 0) { sendTo(conn, { type: 'TOAST', text: `${p.name} is nog geschorst: sla eerst de beurt over.` }); return; }
      beginRollPhase(p);
    }
    if (phase !== 'roll') return;
    if (turnRoll === null) acceptRoll(chosen || Math.floor(Math.random() * 6) + 1, true);
    else startMoving();
  },

  PLAYER_EXECUTE_STEPS(data) {
    if (phase !== 'roll' || turnRoll === null) return;
    if (data.playerId !== turnOrder[currentTurnIndex]) return;
    startMoving();
  },

  REF_OPEN_SPECIAL_OVERLAY() {
    if (phase !== 'special_pending' || !pendingSpecialTile) return;
    const p = getPlayer(pendingSpecialTile.playerId);
    if (!p) return;
    const tile = BOARD_TILES[p.pos - 1];
    const swapTarget = tile.action === 'SWAP_LAST' ? findLastPlayer(p) : null;
    const swapWith = swapTarget ? { id: swapTarget.id, name: swapTarget.name, pos: swapTarget.pos } : null;
    phase = 'special_shown';
    showSpecialTileOverlayOnTV(p, tile, swapWith);
    emit({ type: 'SPECIAL_TILE_TRIGGERED', playerId: p.id, playerName: p.name, tile, swapWith });
    if (tile.action === 'RPS') startRps(p, true);
  },

  PLAYER_RPS_PICK(data) {
    if (phase !== 'special_shown' || !rpsState || rpsState.result) return;
    if (data.playerId !== rpsState.playerId || rpsState.playerPick || !RPS_OPTIONS[data.pick]) return;
    rpsState.playerPick = data.pick;
    afterRpsPick();
  },

  REF_RPS_PICK(data) {
    if (phase !== 'special_shown' || !rpsState || rpsState.result) return;
    if (rpsState.refPick || !RPS_OPTIONS[data.pick]) return;
    rpsState.refPick = data.pick;
    afterRpsPick();
  },

  REF_RPS_FORCE(data) {
    if (phase !== 'special_shown' || !rpsState) return;
    if (rpsState.result && rpsState.result !== 'tie') return;
    if (!['player', 'ref'].includes(data.winner)) return;
    finishRps(data.winner, true);
  },

  REF_RESOLVE_SPECIAL(data) {
    if (phase !== 'special_shown') return;
    resolveSpecialTileEffect(data);
  },

  REF_SHOW_QUESTION() {
    if (phase !== 'preview' || !round || !round.q) return;
    revealQuestionOnTV();
  },

  REF_SKIP_QUESTION() {
    if (!['preview', 'question'].includes(phase)) return;
    advanceAfterRound();
  },

  REF_MEDIA_CONTROL(data) {
    controlTVMedia(data.action);
  },

  PLAYER_SUBMIT_ANSWER(data) {
    if (phase !== 'question' || !round) return;
    const id = data.playerId;
    if (!round.targetIds.includes(id) || receivedAnswers[id] !== undefined) return;
    const p = getPlayer(id);
    const isSkip = !!data.autoWrong && round.mode !== 'kopduel';
    receivedAnswers[id] = isSkip ? '🏳️ Geskipt' : String(data.ans || '').slice(0, 140);
    if (isSkip) roundVerdicts[id] = { ans: '🏳️ Geskipt', correct: false, skipped: true };
    if ($('tv-q-status')) $('tv-q-status').innerText = `${p ? p.name : 'Speler'} heeft ${isSkip ? 'de vraag geskipt' : 'een antwoord ingediend'}! (${Object.keys(receivedAnswers).length}/${round.targetIds.length})`;
    sendAnswersUpdate();
  },

  REF_MARK_ANSWER(data) {
    if (phase !== 'question' || !round || round.mode === 'kopduel') return;
    const id = data.playerId;
    if (!round.targetIds.includes(id)) return;
    roundVerdicts[id] = {
      ans: receivedAnswers[id] !== undefined ? receivedAnswers[id] : '🗣️ (mondeling)',
      correct: !!data.correct,
      skipped: false
    };
    sendAnswersUpdate();
  },

  REF_SHOW_RESULT() {
    if (phase !== 'question' || !round || round.mode === 'kopduel') return;
    if (Object.keys(roundVerdicts).length === 0) return;
    phase = 'result';
    // Vraag van het eigen vak afgerond = beurt klaar (een tussendoor-vraag vanaf het bord niet)
    if (round.mode === 'normal' || (round.mode === 'manual' && !round.fromBoard)) turnStage = 'done';
    displayRegularResultsOnTV();
    openVarWindow();
  },

  PLAYER_REQUEST_VAR(data, conn) {
    const res = startVarCheck(data.playerId);
    if (res !== true) sendTo(conn, { type: 'VAR_REJECTED', reason: res });
  },

  // Speler zonder (werkende) telefoon: de scheids zet de VAR namens hem in.
  REF_VAR_FOR_PLAYER(data, conn) {
    const res = startVarCheck(cleanId(data.playerId));
    if (res !== true) sendTo(conn, { type: 'TOAST', text: `📺 ${res}` });
  },

  REF_VAR_DECISION(data) {
    if (phase !== 'var' || !varState || data.playerId !== varState.playerId) return;
    phase = 'var_shown';
    resolveVarDecisionOnTV(data);
  },

  // Het VAR-scherm blijft staan tot de scheids het weghaalt
  REF_DISMISS_VAR() {
    if (phase !== 'var_shown') return;
    closeVarScreenOnTV();
  },

  // --- Spelersbeheer door de scheids ---
  REF_ADD_PLAYER(data, conn) {
    const name = cleanName(data.name);
    if (!String(data.name || '').trim()) return;
    if (PLAYERS.some(p => p.name.toLowerCase() === name.toLowerCase())) {
      sendTo(conn, { type: 'TOAST', text: `Er is al een speler met de naam ${name}.` });
      return;
    }
    const color = nextColor();
    const p = {
      id: randomId('h_'), name, selfie: makeAvatar(name, color), color, manual: true,
      pos: 1, orderRoll: 0, skipTurns: 0, yellowCards: 0, varLeft: true, online: true, lastSeen: Date.now()
    };
    PLAYERS.push(p);
    if (gameStarted && turnOrder.length > 0) turnOrder.push(p.id);
    if (phase === 'wiegeloot') {
      tieBreakerIds.push(p.id);
      p.orderRoll = Math.floor(Math.random() * 6) + 1;
    }
    renderLobbyTV();
    renderTokens();
    updateTVLeaderboard();
    syncPlayers();
    sendSelfiesToRefs(null, [p.id]);
    sendToRefs({ type: 'TOAST', text: `🖐️ ${p.name} doet mee via de scheids${gameStarted ? ' en sluit achteraan aan' : ''}` });
    if (phase === 'wiegeloot') { renderTVRollOrder(); checkWiegelootComplete(); }
    else if (phase === 'order') startWiegeloot();
    else if (phase === 'board') goToBoard(false);
  },

  REF_SET_MANUAL(data) {
    const p = getPlayer(cleanId(data.playerId));
    if (!p) return;
    p.manual = !!data.manual;
    if (p.manual) {
      p.online = true;
    } else {
      const c = connByPlayer[p.id];
      p.online = !!(c && c.open);
    }
    renderLobbyTV();
    renderTokens();
    updateTVLeaderboard();
    syncPlayers();
    sendToRefs({ type: 'TOAST', text: p.manual ? `🖐️ De scheids speelt nu voor ${p.name}` : `📱 ${p.name} speelt weer zelf op de telefoon` });
    if (phase === 'wiegeloot' && p.manual && tieBreakerIds.includes(p.id) && !p.orderRoll) {
      p.orderRoll = Math.floor(Math.random() * 6) + 1;
      renderTVRollOrder();
      checkWiegelootComplete();
    }
    if (phase === 'board') goToBoard(false);
  },

  // Correctie: pion handmatig op een ander vak zetten (alleen als het bord rustig is)
  REF_SET_POSITION(data, conn) {
    if (phase !== 'board') { sendTo(conn, { type: 'TOAST', text: 'Een pion verzetten kan alleen als het bord open staat en niemand aan het gooien is.' }); return; }
    const p = getPlayer(cleanId(data.playerId));
    const pos = parseInt(data.pos, 10);
    if (!p || !(pos >= 1 && pos <= 62)) return;
    p.pos = pos;
    sendToRefs({ type: 'TOAST', text: `📍 ${p.name} staat nu op vak ${pos}` });
    goToBoard(false);
  },

  REF_RESET_SKIP(data) {
    const p = getPlayer(cleanId(data.playerId));
    if (!p) return;
    p.skipTurns = 0;
    updateTVLeaderboard();
    syncPlayers();
    if (phase === 'board') goToBoard(false);
  },

  REF_GIVE_VAR_BACK(data) {
    const p = getPlayer(cleanId(data.playerId));
    if (!p) return;
    p.varLeft = true;
    updateTVLeaderboard();
    syncPlayers();
    sendToRefs({ type: 'TOAST', text: `📺 ${p.name} heeft zijn VAR weer` });
  },

  REF_KOPDUEL_VERDICT(data) {
    if (phase !== 'question' || !round || round.mode !== 'kopduel') return;
    handleKopduelVerdictOnTV(data);
  },

  // Scheids tikt op "verder" na een kopduel: bij gelijkspel komt er een nieuwe kopduelvraag,
  // anders verschuift de gooier 1 vakje.
  REF_CONTINUE_AFTER_KOPDUEL() {
    if (phase === 'kopduel_tie') { nextKopduelAfterTieOnTV(); return; }
    if (phase !== 'kopduel_result') return;
    continueAfterKopduelMoveOnTV();
  },

  REF_ADVANCE_TURN_TO_BOARD() {
    if (phase !== 'result') return;
    advanceAfterRound();
  },

  REF_START_FREE_PLAY() {
    if (phase !== 'gameover') return;
    freePlayMode = true;
    enterFreePick();
  },

  REF_REQUEST_CATALOG(data, conn) {
    const rem = getRemainingQuestionsCatalog();
    sendTo(conn, { type: 'CATALOG', counts: rem.counts, catalog: rem.catalog });
  },

  REF_PICK_MANUAL_QUESTION(data, conn) {
    pickManualQuestion(data, conn);
  },

  REF_GIVE_CARD(data) {
    if (!gameStarted) return;
    const reason = String(data.reason || '').trim().slice(0, 80) || 'Geen reden opgegeven';
    applyCardPenaltyOnTV(data.playerId, data.cardType === 'rood' ? 'rood' : 'geel', reason);
  },

  REF_DISMISS_CARD() {
    dismissActiveCard();
  },

  REF_DISMISS_BOUNCE() {
    dismissActiveBounce();
  }
};

function clampDie(n) {
  const v = parseInt(n, 10);
  return v >= 1 && v <= 6 ? v : Math.floor(Math.random() * 6) + 1;
}

// --- Spelers verwijderen ---
function kickPlayer(id) {
  const p = getPlayer(id);
  if (!p) return;
  kickedIds.add(id);
  if (activeCard && activeCard.playerId === id) dismissActiveCard();
  if (activeBounce && activeBounce.playerId === id) dismissActiveBounce();
  const c = connByPlayer[id];
  if (c) {
    sendTo(c, { type: 'PLAYER_KICKED', playerId: id });
    delete connByPlayer[id];
    c.gzbPlayerId = '';
    setTimeout(() => { try { c.close(); } catch (e) {} }, 600);
  }

  const wasCurrent = gameStarted && turnOrder[currentTurnIndex] === id;
  const inKopduel = round && round.mode === 'kopduel' && round.kopduel && (round.kopduel.p1Id === id || round.kopduel.p2Id === id);

  PLAYERS = PLAYERS.filter(x => x.id !== id);
  const idx = turnOrder.indexOf(id);
  if (idx > -1) {
    turnOrder.splice(idx, 1);
    if (idx < currentTurnIndex) currentTurnIndex--;
    if (currentTurnIndex >= turnOrder.length) currentTurnIndex = 0;
  }
  tieBreakerIds = tieBreakerIds.filter(x => x !== id);
  if (round) {
    round.targetIds = round.targetIds.filter(x => x !== id);
    delete receivedAnswers[id];
    delete roundVerdicts[id];
  }

  renderLobbyTV();
  renderTokens();
  updateTVLeaderboard();
  syncPlayers();

  if (gameStarted && PLAYERS.length === 0) { backToLobby(); return; }

  if (phase === 'wiegeloot') checkWiegelootComplete();
  else if (phase === 'order') startWiegeloot();
  else if (wasCurrent && !['lobby', 'gameover', 'free_pick'].includes(phase)) goToBoard(false);
  else if (inKopduel && ['preview', 'question', 'kopduel_result', 'kopduel_tie'].includes(phase)) goToBoard(true);
  else if (phase === 'board') goToBoard(false);
  else if (round && phase === 'question') sendAnswersUpdate();
}

function backToLobby() {
  gameStarted = false;
  freePlayMode = false;
  phase = 'lobby';
  turnOrder = [];
  currentTurnIndex = 0;
  round = null;
  stopTVMedia();
  hideAllTVOverlays();
  setDisplay('tv-lobby-overlay', 'flex');
  emit({ type: 'BACK_TO_LOBBY' }, { reset: true });
  syncPlayers();
}

// --- Aftrap (wie mag beginnen) ---
function startWiegeloot() {
  phase = 'wiegeloot';
  tieBreakerIds = PLAYERS.map(p => p.id);
  PLAYERS.forEach(p => { p.orderRoll = 0; });
  autoRollManualPlayers();
  hideAllTVOverlays();
  setDisplay('tv-roll-order-overlay', 'flex');
  if ($('tv-roll-order-sub')) $('tv-roll-order-sub').innerText = 'Iedereen gooit op zijn eigen telefoon. Hoogste worp begint!';
  renderTVRollOrder();
  syncPlayers();
  emit({ type: 'START_WIEGELOOT', players: publicPlayers(), activeRollers: tieBreakerIds, isTieBreak: false }, { reset: true });
  if (tieBreakerIds.length && tieBreakerIds.every(id => (getPlayer(id) || {}).orderRoll > 0)) checkWiegelootComplete();
}

// Spelers zonder telefoon gooien automatisch voor de aftrap
function autoRollManualPlayers() {
  tieBreakerIds.forEach(id => {
    const p = getPlayer(id);
    if (p && p.manual && !p.orderRoll) p.orderRoll = Math.floor(Math.random() * 6) + 1;
  });
}

function checkWiegelootComplete() {
  const active = tieBreakerIds.map(getPlayer).filter(Boolean);
  if (active.length === 0) { startWiegeloot(); return; }
  if (!active.every(p => p.orderRoll > 0)) {
    emit({ type: 'WIEGELOOT_UPDATE', players: publicPlayers(), activeRollers: tieBreakerIds });
    return;
  }
  const maxRoll = Math.max(...active.map(p => p.orderRoll));
  const top = active.filter(p => p.orderRoll === maxRoll);

  if (top.length > 1) {
    phase = 'wiegeloot_tie';
    $('tv-roll-order-sub').innerText = `⚡ GELIJKSPEL (${maxRoll}) tussen ${top.map(p => p.name).join(' & ')}! Zij gooien opnieuw!`;
    emit({ type: 'WIEGELOOT_UPDATE', players: publicPlayers(), activeRollers: tieBreakerIds, tieNames: top.map(p => p.name), tieRoll: maxRoll });
    setTimeout(() => {
      if (phase !== 'wiegeloot_tie') return;
      tieBreakerIds = top.map(p => p.id).filter(id => getPlayer(id));
      tieBreakerIds.forEach(id => { getPlayer(id).orderRoll = 0; });
      autoRollManualPlayers();
      phase = 'wiegeloot';
      renderTVRollOrder();
      emit({ type: 'START_WIEGELOOT', players: publicPlayers(), activeRollers: tieBreakerIds, isTieBreak: true }, { reset: true });
      if (tieBreakerIds.length && tieBreakerIds.every(id => (getPlayer(id) || {}).orderRoll > 0)) checkWiegelootComplete();
    }, 2200);
    return;
  }

  const winner = top[0];
  firstStarterId = winner.id;
  phase = 'order';
  $('tv-roll-order-sub').innerText = `🏆 ${winner.name} heeft gewonnen met ${maxRoll}! De Scheids stelt nu de tafelvolgorde in...`;
  emit({ type: 'WIEGELOOT_WINNER_DECIDED', players: publicPlayers(), winnerId: winner.id, winnerName: winner.name }, { reset: true });
}

// --- Bord & beurten ---
function goToBoard(advance) {
  stopTVMedia();
  hideAllTVOverlays();
  round = null;
  receivedAnswers = {};
  roundVerdicts = {};
  rpsState = null;
  varState = null;
  varWindow = { open: false, eligible: [] };
  pendingSpecialTile = null;
  turnRoll = null;
  turnStage = 'board';
  moveTarget = null;
  landNoKopduel = false;

  if (turnOrder.length === 0) { backToLobby(); return; }
  if (advance) currentTurnIndex = (currentTurnIndex + 1) % turnOrder.length;
  if (currentTurnIndex >= turnOrder.length) currentTurnIndex = 0;

  phase = 'board';
  renderTokens();
  updateTVLeaderboard();
  syncPlayers();

  const np = currentPlayer();
  emit({
    type: 'BOARD_ACTIVE_WAIT',
    nextPlayerId: np ? np.id : '',
    nextPlayerName: np ? np.name : '',
    nextPlayerSkip: np ? np.skipTurns : 0,
    nextPlayerOnline: np ? !!np.online : false,
    players: publicPlayers()
  }, { reset: true });
  emitVarWindow();
  saveTVState();
}

// De dobbelsteen schuift tijdelijk over de categorieën en regels in de rechterbalk
function showTVDiceBox(p, mode, statusText) {
  const box = $('tv-sidebar-dice-box');
  if (!box) return;
  box.classList.toggle('skip-mode', mode === 'skip');
  box.style.borderColor = p.color;
  box.style.display = 'flex';
  const nameEl = $('tv-dice-turn-player');
  if (nameEl) {
    nameEl.innerText = mode === 'skip' ? `${p.name} is geschorst` : `${p.name} gooit...`;
    nameEl.style.color = p.color;
  }
  if ($('tv-dice-status')) $('tv-dice-status').innerText = statusText || '';
}

function beginRollPhase(p) {
  phase = 'roll';
  turnRoll = null;
  renderTokens();
  updateTVLeaderboard();
  showTVDiceBox(p, 'roll', 'Wachten op worp...');
  resetDice('tv-dice-cube', TV_DICE_SCALE);
  emit({ type: 'TURN_STARTED', activePlayerId: p.id, activePlayerName: p.name, activePlayerOnline: !!p.online, activePlayerManual: !!p.manual }, { reset: true });
}

// Geschorste speler heeft de beurt gekregen: hij slaat hem zelf over op zijn telefoon
function beginSkipPhase(p) {
  phase = 'skip';
  turnRoll = null;
  renderTokens();
  updateTVLeaderboard();
  showTVDiceBox(p, 'skip', `Slaat deze beurt over (nog ${plural(p.skipTurns, 'beurt', 'beurten')} geschorst)`);
  emit({
    type: 'TURN_STARTED',
    activePlayerId: p.id,
    activePlayerName: p.name,
    activePlayerOnline: !!p.online,
    activePlayerManual: !!p.manual,
    mustSkip: true,
    skipTurns: p.skipTurns
  }, { reset: true });
}

function acceptRoll(roll, autoMove) {
  turnRoll = roll;
  const st = $('tv-dice-status');
  if (st) st.innerText = 'De dobbelsteen rolt...';
  emit({ type: 'DICE_ROLLED', playerId: turnOrder[currentTurnIndex], roll });
  animateDiceCube('tv-dice-cube', roll, TV_DICE_SCALE, () => {
    if (st) st.innerText = `Gegooid: ${roll}!`;
    if (autoMove) setTimeout(startMoving, 500);
  });
}

function startMoving() {
  if (phase !== 'roll' || turnRoll === null) return;
  const p = currentPlayer();
  if (!p) return;
  phase = 'moving';
  // Eindvak alvast onthouden (met terugkaatsen vanaf 63), voor als de tablet halverwege uitvalt
  const raw = p.pos + turnRoll;
  turnStage = 'landed';
  moveTarget = raw > 63 ? 126 - raw : raw;
  landNoKopduel = false;
  saveTVState();
  emit({ type: 'PLAYER_MOVING', playerId: p.id, playerName: p.name, steps: turnRoll });
  executePlayerStepsWithBounce(p, turnRoll);
}

function executePlayerStepsWithBounce(player, steps) {
  setDisplay('tv-sidebar-dice-box', 'none');
  let remaining = steps;
  let direction = 1;
  let bounced = 0;
  const stepInterval = setInterval(() => {
    if (!PLAYERS.includes(player) || phase !== 'moving') { clearInterval(stepInterval); return; }
    if (remaining <= 0) {
      clearInterval(stepInterval);
      syncPlayers();
      if (bounced > 0) announceBounce(player, bounced);
      setTimeout(() => evaluateTileArrival(player), 850);
      return;
    }
    if (player.pos === 63 && direction === 1) direction = -1;
    player.pos += direction;
    if (direction === -1) bounced++;
    remaining--;
    renderTokens();
    updateTVLeaderboard();
    playAudioBeep(direction === 1 ? 420 : 280, 0.09);
  }, 700);
}

// Teruggekaatst van de kantine: per vakje terug één slok.
// Staat groot in beeld tot de scheids hem weghaalt (net als de kaarten).
function announceBounce(player, steps) {
  activeBounce = { playerId: player.id, playerName: player.name, steps };
  const ov = $('tv-bounce-overlay');
  if (ov) {
    $('tv-bounce-title').innerText = `${player.name.toUpperCase()} KAATST TERUG!`;
    $('tv-bounce-sub').innerText = `Te ver voor de kantine: ${plural(steps, 'vakje', 'vakjes')} terug`;
    $('tv-bounce-drink').innerText = `${plural(steps, 'SLOK', 'SLOKKEN')} DRINKEN 🍺`;
    ov.style.display = 'flex';
  }
  playAudioBeep(300, 0.3);
  emit({ type: 'BOUNCE_DISPLAY', ...activeBounce }, { log: false });
}

function dismissActiveBounce() {
  activeBounce = null;
  setDisplay('tv-bounce-overlay', 'none');
  emit({ type: 'BOUNCE_DISMISSED' }, { log: false });
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

function animatePlayerJumpToTarget(player, targetPos, onComplete) {
  const stepDir = targetPos > player.pos ? 1 : -1;
  const interval = setInterval(() => {
    if (!PLAYERS.includes(player) || phase !== 'moving') { clearInterval(interval); return; }
    if (player.pos === targetPos) {
      clearInterval(interval);
      renderTokens();
      updateTVLeaderboard();
      syncPlayers();
      if (onComplete) setTimeout(onComplete, 550);
      return;
    }
    player.pos += stepDir;
    renderTokens();
    updateTVLeaderboard();
    playAudioBeep(stepDir === 1 ? 460 : 300, 0.07);
  }, 320);
}

function evaluateTileArrival(player, opts) {
  if (!PLAYERS.includes(player) || phase !== 'moving') return;
  const o = opts || {};

  if (player.pos === 63) {
    phase = 'gameover';
    tvWinnerName = player.name;
    try { confetti({ particleCount: 250, spread: 100, origin: { y: 0.6 } }); } catch (e) {}
    hideAllTVOverlays();
    showWinOverlay(player.name);
    emit({ type: 'GAME_FINISHED_WIN', winnerName: player.name }, { reset: true });
    saveTVState();
    return;
  }

  const others = PLAYERS.filter(p => p.id !== player.id && p.pos === player.pos && p.pos > 1);
  if (others.length > 0 && !o.noKopduel) {
    prepareKopduelPreviewOnTV(player, others[0]);
    return;
  }

  const tileObj = BOARD_TILES[player.pos - 1];
  if (tileObj.type === 'start') { goToBoard(true); return; }
  if (tileObj.type === 'special') {
    phase = 'special_pending';
    pendingSpecialTile = { playerId: player.id, tileNum: tileObj.num };
    emit({ type: 'SPECIAL_TILE_PENDING', playerId: player.id, playerName: player.name, tile: tileObj }, { reset: true });
    return;
  }
  prepareCategoryPreviewOnTV(player, tileObj);
}

// --- Speciale vakjes ---
function showSpecialTileOverlayOnTV(player, tileObj, swapWith) {
  setDisplay('tv-special-overlay', 'flex');
  $('tv-spec-icon').innerText = tileObj.icon;
  $('tv-spec-title').innerText = `Vak ${tileObj.num}: ${tileObj.title}`;
  $('tv-spec-desc').innerText = tileObj.desc;
  $('tv-spec-sub').innerText = `${player.name} staat op dit vakje. Wachten op de Scheids...`;
  $('tv-spec-extra').innerHTML = '';
  if (tileObj.action === 'SWAP_LAST') {
    $('tv-spec-extra').innerHTML = swapWith
      ? `<div class="tv-rps-verdict">🔄 ${esc(player.name)} wisselt met ${esc(swapWith.name)} (vak ${swapWith.pos})</div>`
      : `<div class="tv-rps-verdict">${esc(player.name)} staat zelf achteraan: er gebeurt niks</div>`;
  }
}

// De speler die helemaal achteraan staat (null als de speler zelf achteraan staat)
function findLastPlayer(player) {
  const others = PLAYERS.filter(p => p.id !== player.id);
  if (others.length === 0) return null;
  const minPos = Math.min(...others.map(p => p.pos));
  if (minPos >= player.pos) return null;
  const byTurn = (id) => { const i = turnOrder.indexOf(id); return i === -1 ? 999 : i; };
  return others.filter(p => p.pos === minPos).sort((a, b) => byTurn(a.id) - byTurn(b.id))[0];
}

function resolveSpecialTileEffect(data) {
  const player = getPlayer(data.playerId) || (pendingSpecialTile && getPlayer(pendingSpecialTile.playerId));
  setDisplay('tv-special-overlay', 'none');
  $('tv-spec-extra').innerHTML = '';
  pendingSpecialTile = null;
  rpsState = null;
  if (!player) { goToBoard(false); return; }

  const tile = BOARD_TILES[player.pos - 1];

  if (data.choice === 'KATER_SKIP') {
    player.skipTurns += 1;
    goToBoard(true);
  } else if (data.choice === 'KATER_DRINK') {
    goToBoard(true);
  } else if (tile.action === 'JUMP') {
    phase = 'moving';
    turnStage = 'landed';
    moveTarget = tile.target;
    landNoKopduel = false;
    animatePlayerJumpToTarget(player, tile.target, () => evaluateTileArrival(player));
  } else if (tile.action === 'MOVE_REL') {
    phase = 'moving';
    const target = Math.max(1, Math.min(63, player.pos + tile.offset));
    turnStage = 'landed';
    moveTarget = target;
    landNoKopduel = false;
    animatePlayerJumpToTarget(player, target, () => evaluateTileArrival(player));
  } else if (tile.action === 'SKIP') {
    player.skipTurns += tile.turns;
    goToBoard(true);
  } else if (tile.action === 'SWAP_LAST') {
    const targetP = findLastPlayer(player);
    if (targetP) {
      const targetOldPos = targetP.pos;
      targetP.pos = player.pos;
      phase = 'moving';
      turnStage = 'landed';
      moveTarget = targetOldPos;
      landNoKopduel = true;
      // Alleen de wisselaar krijgt daarna de vraag van zijn nieuwe vakje (geen kopduel).
      animatePlayerJumpToTarget(player, targetOldPos, () => evaluateTileArrival(player, { noKopduel: true }));
    } else {
      goToBoard(true);
    }
  } else {
    goToBoard(true);
  }
}

// --- Steen, papier, schaar (vak 38) ---
function startRps(player, first) {
  rpsState = {
    playerId: player.id,
    playerName: player.name,
    playerPick: null,
    refPick: null,
    result: null,
    round: first || !rpsState ? 1 : rpsState.round + 1
  };
  removeFromLog('RPS_RESULT');
  renderTVRps(false);
  emit({ type: 'RPS_START', playerId: player.id, playerName: player.name, round: rpsState.round });
  emit({ type: 'RPS_STATUS', playerPicked: false, refPicked: false });
}

function afterRpsPick() {
  renderTVRps(false);
  emit({ type: 'RPS_STATUS', playerPicked: !!rpsState.playerPick, refPicked: !!rpsState.refPick });
  playAudioBeep(500, 0.08);
  if (rpsState.playerPick && rpsState.refPick) {
    const pp = rpsState.playerPick;
    const rp = rpsState.refPick;
    const result = pp === rp ? 'tie' : (RPS_BEATS[pp] === rp ? 'player' : 'ref');
    finishRps(result, false);
  }
}

function finishRps(result, forced) {
  rpsState.result = result;
  rpsState.forced = forced;
  renderTVRps(true);
  emit({
    type: 'RPS_RESULT',
    result,
    forced,
    playerPick: rpsState.playerPick,
    refPick: rpsState.refPick,
    playerId: rpsState.playerId,
    playerName: rpsState.playerName
  });
  if (result === 'tie') {
    playAudioBeep(400, 0.25);
    setTimeout(() => {
      if (phase === 'special_shown' && rpsState && rpsState.result === 'tie') {
        const p = getPlayer(rpsState.playerId);
        if (p) startRps(p, false);
      }
    }, 2600);
  } else {
    turnStage = 'done';
    playAudioBeep(result === 'player' ? 780 : 240, 0.35);
    if (result === 'player') { try { confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } }); } catch (e) {} }
  }
}

function renderTVRps(reveal) {
  const box = $('tv-spec-extra');
  if (!box || !rpsState) return;
  const hand = (pick, picked) => {
    if (reveal) return pick ? RPS_OPTIONS[pick].icon : '❔';
    return picked ? '✅' : '🤔';
  };
  let verdict = `Ronde ${rpsState.round}: beide kiezen in het geheim op hun telefoon...`;
  if (reveal) {
    if (rpsState.result === 'tie') verdict = '🤝 GELIJKSPEL! Nog een keer...';
    else if (rpsState.result === 'player') verdict = `🏆 ${rpsState.playerName.toUpperCase()} WINT! De Scheids neemt een shotje! 🥃`;
    else verdict = `⚖️ DE SCHEIDS WINT! ${rpsState.playerName.toUpperCase()} neemt een shotje! 🥃`;
  }
  box.innerHTML = `
    <div class="tv-rps-board">
      <div class="tv-rps-side"><div class="tv-rps-hand">${hand(rpsState.playerPick, !!rpsState.playerPick)}</div><div>${esc(rpsState.playerName)}</div></div>
      <div class="tv-rps-vs">VS</div>
      <div class="tv-rps-side"><div class="tv-rps-hand">${hand(rpsState.refPick, !!rpsState.refPick)}</div><div>⚖️ Scheids</div></div>
    </div>
    <div class="tv-rps-verdict">${esc(verdict)}</div>
  `;
  $('tv-spec-sub').innerText = reveal && rpsState.result !== 'tie' ? 'De Scheids gaat zo verder...' : '';
}

// --- Vragen ---
function prepareCategoryPreviewOnTV(player, tileObj) {
  stopTVMedia();
  const q = drawUniqueQuestion(tileObj.cat);
  round = {
    mode: 'normal',
    q,
    catId: tileObj.cat,
    playerId: player.id,
    tileNum: player.pos,
    targetIds: q && q.group ? PLAYERS.map(p => p.id) : [player.id]
  };
  receivedAnswers = {};
  roundVerdicts = {};
  phase = 'preview';
  emitPreview(false);
}

function prepareKopduelPreviewOnTV(roller, defender) {
  stopTVMedia();
  const q = drawUniqueQuestion('kopduel');
  round = {
    mode: 'kopduel',
    q,
    catId: 'kopduel',
    playerId: roller.id,
    tileNum: roller.pos,
    targetIds: [roller.id, defender.id],
    kopduel: { p1Id: roller.id, p2Id: defender.id, p1Name: roller.name, p2Name: defender.name, rollerId: roller.id }
  };
  receivedAnswers = {};
  roundVerdicts = {};
  phase = 'preview';
  emitPreview(false);
}

function emitPreview(autoReveal) {
  const p = getPlayer(round.playerId);
  let playerName = p ? p.name : '';
  if (round.mode === 'kopduel') playerName = `${round.kopduel.p1Name} (gooier) vs ${round.kopduel.p2Name}`;
  if (round.mode === 'free') playerName = 'Iedereen';
  const categoryName = catLabel(round.q ? round.q.cat : round.catId);
  const targetNames = round.targetIds.map(id => (getPlayer(id) || {}).name).filter(Boolean);

  emit({
    type: 'PLAYER_LANDED_PREVIEW',
    mode: round.mode,
    playerId: round.playerId || '',
    playerName,
    tileNum: round.tileNum || '-',
    catId: round.catId,
    categoryName,
    question: fullQ(round.q),
    noQuestion: !round.q,
    targetIds: round.targetIds,
    targetNames,
    kopduel: round.kopduel || null,
    autoReveal: !!autoReveal,
    fromBoard: !!round.fromBoard,
    freePlayMode
  }, { to: 'ref', reset: true });

  emit({
    type: 'PLAYER_LANDED_PREVIEW',
    mode: round.mode,
    playerName,
    categoryName,
    autoReveal: !!autoReveal
  }, { to: 'player' });
}

function revealQuestionOnTV() {
  if (!round || !round.q) return;
  phase = 'question';
  receivedAnswers = {};
  roundVerdicts = {};
  const q = round.q;

  hideAllTVOverlays();
  const ov = $('tv-question-overlay');
  ov.style.display = 'flex';
  ov.classList.remove('has-results');
  setDisplay('tv-result-box', 'none');
  setDisplay('tv-answer-media-box', 'none');

  const targetNames = round.targetIds.map(id => (getPlayer(id) || {}).name).filter(Boolean);
  const everyone = round.targetIds.length > 1 && round.targetIds.length === PLAYERS.length;

  if (round.mode === 'kopduel') {
    const kd = round.kopduel;
    setDisplay('tv-stakes-row', 'flex');
    $('tv-q-cat').innerHTML = `💥 KOPDUEL: ${esc(kd.p1Name)} vs ${esc(kd.p2Name)} • verliezer neemt een shotje 🥃`;
    $('tv-stake-good').innerText = `🏆 ${kd.p1Name} wint: ${kd.p1Name} 1 vak vooruit`;
    $('tv-stake-bad').innerText = `🛡️ ${kd.p2Name} wint: ${kd.p1Name} 1 vak terug`;
  } else if (round.mode === 'free') {
    setDisplay('tv-stakes-row', 'none');
    $('tv-q-cat').innerHTML = `${catLabel(q.cat)} • 👥 GROEPSVRAAG`;
  } else if (round.mode === 'manual') {
    setDisplay('tv-stakes-row', 'flex');
    $('tv-q-cat').innerHTML = `${catLabel(q.cat)} • 🎯 ${everyone ? 'VOOR IEDEREEN' : 'VOOR ' + esc(targetNames.join(' & ').toUpperCase())}`;
    $('tv-stake-good').innerText = `✅ Goed: ${q.good}`;
    $('tv-stake-bad').innerText = `❌ Fout: ${q.bad}`;
  } else {
    const tileObj = BOARD_TILES[(round.tileNum || 1) - 1] || {};
    setDisplay('tv-stakes-row', 'flex');
    $('tv-q-cat').innerHTML = `${tileObj.catName || catLabel(q.cat)} (Vak ${round.tileNum})${q.group ? ' • 👥 GROEPSVRAAG' : ''}`;
    $('tv-stake-good').innerText = `✅ Goed: ${q.good}`;
    $('tv-stake-bad').innerText = `❌ Fout: ${q.bad}`;
  }

  $('tv-q-text').style.display = 'block';
  $('tv-q-text').innerText = q.q;
  mountTVMedia(q.type, q.media, $('tv-media-box'));

  let status;
  if (round.mode === 'kopduel') status = `${round.kopduel.p1Name} & ${round.kopduel.p2Name} vullen nu hun inschatting in...`;
  else if (everyone) status = 'Groepsvraag! Iedereen typt nu een antwoord op zijn telefoon!';
  else status = `${targetNames.join(' & ') || 'Speler'} denkt na en typt een antwoord...`;
  $('tv-q-status').innerText = status;

  emit({ type: 'QUESTION_REVEALED', mode: round.mode, question: fullQ(q), targetIds: round.targetIds, kopduel: round.kopduel || null, freePlayMode, fromBoard: !!round.fromBoard }, { to: 'ref' });
  emit({ type: 'QUESTION_REVEALED', mode: round.mode, question: playerQ(q), targetIds: round.targetIds, kopduel: round.kopduel || null, freePlayMode }, { to: 'player' });
  varWindow = { open: false, eligible: [] };
  emitVarWindow();
  sendAnswersUpdate();
}

function sendAnswersUpdate() {
  if (!round) return;
  emit({
    type: 'ANSWERS_UPDATE',
    answers: receivedAnswers,
    verdicts: roundVerdicts,
    targetIds: round.targetIds,
    mode: round.mode,
    kopduel: round.kopduel || null
  }, { to: 'ref' });
  emit({ type: 'ANSWERED_LIST', ids: Object.keys(receivedAnswers) }, { to: 'player' });
}

function pickManualQuestion(data, conn) {
  const allowed = ['board', 'preview', 'question', 'free_pick'];
  if (!allowed.includes(phase)) {
    sendTo(conn, { type: 'TOAST', text: 'Op dit moment kan er geen vraag gekozen worden.' });
    return;
  }
  const q = drawSpecificQuestion(data.catId, data.idKey);
  if (!q) {
    sendTo(conn, { type: 'TOAST', text: 'Die vraag is niet meer beschikbaar. Kies een andere.' });
    const rem = getRemainingQuestionsCatalog();
    sendTo(conn, { type: 'CATALOG', counts: rem.counts, catalog: rem.catalog });
    return;
  }

  stopTVMedia();
  hideAllTVOverlays();

  if (phase === 'free_pick' || freePlayMode) {
    round = { mode: 'free', q, catId: q.cat, targetIds: PLAYERS.map(p => p.id) };
  } else if (round && round.mode === 'kopduel' && (phase === 'preview' || phase === 'question')) {
    round.q = q; // kopduel blijft een kopduel, alleen met een andere vraag
  } else {
    let targets = (data.targetIds || []).filter(id => getPlayer(id));
    if (!targets.length && turnOrder[currentTurnIndex]) targets = [turnOrder[currentTurnIndex]];
    const cp = currentPlayer();
    round = {
      mode: 'manual',
      q,
      catId: q.cat,
      targetIds: targets,
      fromBoard: phase === 'board',
      playerId: cp ? cp.id : '',
      tileNum: cp ? cp.pos : '-'
    };
  }
  receivedAnswers = {};
  roundVerdicts = {};
  phase = 'preview';
  emitPreview(true);
  revealQuestionOnTV();
}

function advanceAfterRound() {
  if (freePlayMode) { enterFreePick(); return; }
  if (round && round.mode === 'manual' && round.fromBoard) { goToBoard(false); return; }
  goToBoard(true);
}

function enterFreePick() {
  phase = 'free_pick';
  round = null;
  receivedAnswers = {};
  roundVerdicts = {};
  stopTVMedia();
  hideAllTVOverlays();
  renderTokens();
  updateTVLeaderboard();
  const rem = getRemainingQuestionsCatalog();
  renderTVFreePlayOverlay(rem.counts);
  syncPlayers();
  emit({ type: 'FREE_PLAY_CATEGORIES', counts: rem.counts }, { reset: true });
  emit({ type: 'CATALOG', counts: rem.counts, catalog: rem.catalog }, { to: 'ref' });
  varWindow = { open: false, eligible: [] };
  emitVarWindow();
  saveTVState();
}

// --- Resultaten ---
function orderedVerdictIds() {
  const ids = Object.keys(roundVerdicts);
  const order = round ? round.targetIds : [];
  return ids.sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  });
}

function displayRegularResultsOnTV() {
  if (!round || !round.q) return;
  const q = round.q;
  const ov = $('tv-question-overlay');
  ov.style.display = 'flex';
  ov.classList.add('has-results');
  stopTVMedia();

  const resBox = $('tv-result-box');
  resBox.style.display = 'flex';
  resBox.innerHTML = orderedVerdictIds().map(pId => {
    const p = getPlayer(pId);
    const v = roundVerdicts[pId];
    if (!p) return '';
    const bg = v.correct ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)';
    const border = v.correct ? '#10b981' : '#ef4444';
    const varTag = v.varFlipped ? ' 📺 VAR' : '';
    const label = (round.mode === 'free'
      ? (v.correct ? '✅ GOED!' : '❌ FOUT!')
      : (v.correct ? `✅ GOED! (${q.good})` : `❌ FOUT! (${q.bad})`)) + varTag;
    return `
      <div class="res-row-card" style="background:${bg}; border-color:${border};">
        <div><strong>${esc(p.name)}</strong>: "${esc(v.ans)}"</div>
        <div style="font-weight:900; color:${border};">${esc(label)}</div>
      </div>
    `;
  }).join('');

  setResultStatus();
  mountTVMedia(q.ansType, q.ansMedia, $('tv-answer-media-box'));

  emit({
    type: 'SHOW_PLAYER_RESULT',
    verdicts: roundVerdicts,
    goodText: round.mode === 'free' ? '' : q.good,
    badText: round.mode === 'free' ? '' : q.bad,
    names: verdictNames(roundVerdicts),
    isKopduel: false,
    freePlayMode: round.mode === 'free'
  });
}

function verdictNames(verdicts) {
  const names = {};
  Object.keys(verdicts || {}).forEach(id => { const p = getPlayer(id); if (p) names[id] = p.name; });
  return names;
}

function correctAnswerText() {
  if (!round || !round.q) return '-';
  return round.varAnswer ? `${round.varAnswer} (na VAR • in de lijst stond: ${round.q.a})` : round.q.a;
}

function setResultStatus() {
  if (!round || !round.q) return;
  $('tv-q-status').innerText = `Juiste antwoord: ${correctAnswerText()}`;
}

// --- VAR ---
// Na de uitslag mag iedere speler die zijn VAR nog heeft het juiste antwoord (uit vragen.csv)
// laten checken. Dat staat los van wat er is ingevuld: ook als je het goed had mag je twijfelen.
// Per vraag kan de VAR één keer worden ingezet (het antwoord is daarna immers gecheckt).
function varAllowedNow() {
  if (!round || !round.q || freePlayMode || round.varChecked) return false;
  if (phase === 'result') return ['normal', 'manual'].includes(round.mode);
  if (phase === 'kopduel_result') return round.mode === 'kopduel';
  return false;
}

function openVarWindow() {
  const eligible = varAllowedNow() ? PLAYERS.filter(p => p.varLeft).map(p => p.id) : [];
  varWindow = { open: eligible.length > 0, eligible };
  emitVarWindow();
}

function emitVarWindow() {
  emit({
    type: 'VAR_WINDOW',
    open: varWindow.open,
    eligible: varWindow.eligible,
    answer: varWindow.open && round && round.q ? round.q.a : ''
  });
}

// Geeft true terug, of een tekst met de reden waarom het (nu) niet kan.
function startVarCheck(playerId) {
  const p = getPlayer(playerId);
  if (!p) return 'Speler niet gevonden.';
  if (!varWindow.open || !varAllowedNow()) return 'De VAR kan alleen als de uitslag op het grote scherm staat en de scheids nog niet verder is gegaan. Per vraag kan de VAR maar één keer.';
  if (!p.varLeft) return `${p.name} is de VAR al kwijt.`;

  round.varChecked = true;
  varState = { playerId: p.id, returnPhase: phase };
  phase = 'var';
  varWindow = { open: false, eligible: [] };
  emitVarWindow();
  triggerVarCheckOnTV(p);

  const kd = round.mode === 'kopduel' ? round.kopduel : null;
  emit({
    type: 'REF_VAR_CHECK_PROMPT',
    playerId: p.id,
    playerName: p.name,
    mode: round.mode,
    question: fullQ(round.q),
    verdicts: kd ? {} : roundVerdicts,
    names: kd ? { [kd.p1Id]: kd.p1Name, [kd.p2Id]: kd.p2Name } : verdictNames(roundVerdicts),
    kopduel: kd,
    kdWinnerId: kd ? round.kdWinnerId : '',
    kdAnswers: kd ? { [kd.p1Id]: receivedAnswers[kd.p1Id], [kd.p2Id]: receivedAnswers[kd.p2Id] } : null
  }, { to: 'ref' });
  saveTVState();
  return true;
}

function triggerVarCheckOnTV(player) {
  const varOv = $('tv-var-overlay');
  if (!varOv) return;
  varOv.style.display = 'flex';
  varOv.className = 'var-tv-banner var-state-checking';
  $('tv-var-status').innerText = 'CHECK';
  $('tv-var-title').innerText = 'DOELPUNT';
  $('tv-var-sub').innerText = `${player.name.toUpperCase()} BETWIJFELT HET JUISTE ANTWOORD`;
  playAudioBeep(520, 0.3);
}

function resolveVarDecisionOnTV(data) {
  const c = getPlayer(varState.playerId);
  const cName = c ? c.name.toUpperCase() : 'SPELER';
  const varOv = $('tv-var-overlay');
  let changed = 0;

  if (data.decision === 'GOAL') {
    // Gelijk: het antwoord in de lijst klopte niet. De scheids past de uitslag zo nodig aan.
    const newAns = String(data.newAnswer || '').trim().slice(0, 140);
    if (newAns) round.varAnswer = newAns;
    if (round.mode === 'kopduel') {
      const kd = round.kopduel;
      if ([kd.p1Id, kd.p2Id].includes(data.kdWinnerId) && data.kdWinnerId !== round.kdWinnerId) {
        round.kdWinnerId = data.kdWinnerId;
        round.rollerWon = data.kdWinnerId === kd.rollerId;
        round.kdVarFlipped = true;
        changed++;
      }
    } else {
      const nv = data.verdicts || {};
      Object.keys(nv).forEach(id => {
        const v = roundVerdicts[id];
        if (!v || v.skipped) return;
        const correct = !!nv[id];
        if (correct !== !!v.correct) { v.correct = correct; v.varFlipped = !v.varFlipped; changed++; }
      });
    }
    const what = changed ? 'DE UITSLAG IS AANGEPAST' : 'DE UITSLAG BLIJFT STAAN';
    varOv.className = 'var-tv-banner var-state-goal';
    $('tv-var-status').innerText = 'CHECK OVER';
    $('tv-var-title').innerText = 'DOELPUNT';
    $('tv-var-sub').innerText = `${cName} HEEFT GELIJK • HET ANTWOORD KLOPTE NIET • ${what} • SCHEIDS DOET EEN ATJE! 🍺 • ${cName} HOUDT DE VAR`;
    try { confetti({ particleCount: 150, spread: 85, origin: { y: 0.6 } }); } catch (e) {}
    playAudioBeep(780, 0.35);
  } else {
    // Ongelijk: het antwoord klopt, de speler neemt een shotje en is zijn VAR kwijt.
    if (c) c.varLeft = false;
    varOv.className = 'var-tv-banner var-state-offside';
    $('tv-var-status').innerText = 'CHECK OVER';
    $('tv-var-title').innerText = 'BUITENSPEL';
    $('tv-var-sub').innerText = `${cName} HEEFT ONGELIJK • HET ANTWOORD KLOPT • ${cName} NEEMT DIRECT EEN SHOTJE! 🥃 • VAR KWIJT`;
    playAudioBeep(220, 0.45);
  }
  updateTVLeaderboard();
  syncPlayers();
  varOv.style.display = 'flex';

  // Het scherm blijft staan; de scheids krijgt een knop om het weg te halen.
  removeFromLog('REF_VAR_CHECK_PROMPT');
  emit({
    type: 'VAR_DECIDED',
    decision: data.decision === 'GOAL' ? 'GOAL' : 'OFFSIDE',
    playerName: c ? c.name : 'Speler',
    changed
  }, { to: 'ref' });
  saveTVState();
}

function closeVarScreenOnTV() {
  const returnPhase = varState ? varState.returnPhase : 'result';
  setDisplay('tv-var-overlay', 'none');
  removeFromLog('VAR_DECIDED');
  varState = null;
  phase = returnPhase;
  if (phase === 'kopduel_result') renderKopduelResultOnTV();
  else displayRegularResultsOnTV();
  openVarWindow(); // blijft dicht: deze vraag is al gecheckt
  saveTVState();
}

// --- Kopduel ---
function handleKopduelVerdictOnTV(data) {
  const kd = round.kopduel;
  if (data.outcome === 'TIE') {
    phase = 'kopduel_tie';
    renderKopduelTieOnTV();
    return;
  }

  if (![kd.p1Id, kd.p2Id].includes(data.winnerId)) return;
  phase = 'kopduel_result';
  round.kdWinnerId = data.winnerId;
  round.rollerWon = data.winnerId === kd.rollerId;
  renderKopduelResultOnTV();
  openVarWindow();
}

// Gelijkspel bij een kopduel: uitslag in beeld + de scheids doet een atje.
// Blijft staan tot de scheids op "Nieuwe kopduelvraag" tikt.
function renderKopduelTieOnTV() {
  const kd = round && round.kopduel;
  if (!kd) return;
  stopTVMedia();
  const ov = $('tv-question-overlay');
  ov.style.display = 'flex';
  ov.classList.add('has-results');
  const resBox = $('tv-result-box');
  resBox.style.display = 'flex';
  const rows = [kd.p1Id, kd.p2Id].map(pid => {
    const p = getPlayer(pid);
    const ans = receivedAnswers[pid];
    return `
      <div class="res-row-card" style="background:rgba(245, 158, 11, 0.2); border-color:#f59e0b;">
        <div><strong>${esc(p ? p.name : '?')}</strong> gokte: <b>"${esc(ans !== undefined ? ans : '-')}"</b></div>
        <div style="font-weight:900; color:#f59e0b;">🤝 GELIJKSPEL</div>
      </div>
    `;
  }).join('');
  resBox.innerHTML = rows + '<div class="res-summary">🤝 GELIJKSPEL! &nbsp;🍺 De scheids doet een atje &nbsp;•&nbsp; 💥 Er komt een nieuwe kopduelvraag</div>';

  $('tv-q-status').innerText = `Juiste antwoord: ${correctAnswerText()}`;
  if (round.q) mountTVMedia(round.q.ansType, round.q.ansMedia, $('tv-answer-media-box'));
  playAudioBeep(400, 0.3);

  const names = {};
  [kd.p1Id, kd.p2Id].forEach(id => { const p = getPlayer(id); names[id] = p ? p.name : '?'; });
  emit({
    type: 'SHOW_PLAYER_RESULT',
    verdicts: {},
    goodText: '',
    badText: '',
    names,
    isKopduel: true,
    isTie: true,
    summary: '🍺 De scheids doet een atje!\n💥 Er komt een nieuwe kopduelvraag',
    freePlayMode: false
  });
}

// Na het gelijkspel: zelfde twee spelers, nieuwe kopduelvraag
function nextKopduelAfterTieOnTV() {
  const kd = round && round.kopduel;
  hideAllTVOverlays();
  stopTVMedia();
  const p1 = kd && getPlayer(kd.p1Id);
  const p2 = kd && getPlayer(kd.p2Id);
  if (!p1 || !p2) { goToBoard(true); return; }
  prepareKopduelPreviewOnTV(p1, p2);
}

// Korte samenvatting van een kopduel: wie drinkt er een shotje en wie verschuift er.
// viewerId: voor die speler staat er "Jij" in plaats van zijn naam.
function kopduelSummaryLines(viewerId) {
  const kd = round && round.kopduel;
  if (!kd) return { shot: '', move: '' };
  const roller = getPlayer(kd.rollerId);
  const defenderId = kd.rollerId === kd.p1Id ? kd.p2Id : kd.p1Id;
  const defender = getPlayer(defenderId);
  const rollerName = roller ? roller.name : kd.p1Name;
  const defenderName = defender ? defender.name : kd.p2Name;
  const rollerWon = round.kdWinnerId === kd.rollerId;
  const loserId = rollerWon ? defenderId : kd.rollerId;
  const loserName = rollerWon ? defenderName : rollerName;
  const who = (id, name) => (id === viewerId ? 'Jij' : name);
  return {
    shot: `🥃 ${who(loserId, loserName)} neemt een shotje`,
    move: `🏃 ${who(kd.rollerId, rollerName)} gaat 1 vakje ${rollerWon ? 'vooruit' : 'terug'}`
  };
}

function renderKopduelResultOnTV() {
  const kd = round && round.kopduel;
  if (!kd) return;
  stopTVMedia();
  const winnerId = round.kdWinnerId;
  const roller = getPlayer(kd.rollerId);
  const rollerWon = winnerId === kd.rollerId;
  const defenderId = kd.rollerId === kd.p1Id ? kd.p2Id : kd.p1Id;
  const loserId = rollerWon ? defenderId : kd.rollerId;
  const varTag = round.kdVarFlipped ? ' 📺 VAR' : '';

  // Waar de gooier straks heen gaat (ook voor als de tablet tussendoor uitvalt)
  if (roller) {
    turnStage = 'kopduel';
    moveTarget = rollerWon ? Math.min(63, roller.pos + 1) : Math.max(1, roller.pos - 1);
    landNoKopduel = false;
  }

  const ov = $('tv-question-overlay');
  ov.style.display = 'flex';
  ov.classList.add('has-results');
  const resBox = $('tv-result-box');
  resBox.style.display = 'flex';
  const rows = [kd.p1Id, kd.p2Id].map(pid => {
    const p = getPlayer(pid);
    const isWin = pid === winnerId;
    const border = isWin ? '#10b981' : '#ef4444';
    const bg = isWin ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)';
    const ans = receivedAnswers[pid];
    return `
      <div class="res-row-card" style="background:${bg}; border-color:${border};">
        <div><strong>${esc(p ? p.name : '?')}</strong> gokte: <b>"${esc(ans !== undefined ? ans : '-')}"</b></div>
        <div style="font-weight:900; color:${border};">${isWin ? '🏆 GEWONNEN' : '❌ VERLOREN'}</div>
      </div>
    `;
  }).join('');
  const sum = kopduelSummaryLines('');
  resBox.innerHTML = rows + `<div class="res-summary">${esc(sum.shot)} &nbsp;•&nbsp; ${esc(sum.move)}${esc(varTag)}</div>`;

  $('tv-q-status').innerText = `Juiste antwoord: ${correctAnswerText()}`;
  if (round.q) mountTVMedia(round.q.ansType, round.q.ansMedia, $('tv-answer-media-box'));

  const kdVerdicts = {};
  kdVerdicts[winnerId] = { ans: receivedAnswers[winnerId] || '-', correct: true };
  kdVerdicts[loserId] = { ans: receivedAnswers[loserId] || '-', correct: false };

  // Op de telefoons: alleen wie er een shotje neemt en wie er verschuift
  const texts = {};
  [kd.p1Id, kd.p2Id].forEach(pid => {
    const s = kopduelSummaryLines(pid);
    texts[pid] = `${s.shot}\n${s.move}`;
  });

  emit({
    type: 'SHOW_PLAYER_RESULT',
    verdicts: kdVerdicts,
    goodText: '',
    badText: '',
    texts,
    summary: `${sum.shot}\n${sum.move}`,
    names: verdictNames(kdVerdicts),
    isKopduel: true,
    freePlayMode: false
  });
}

function continueAfterKopduelMoveOnTV() {
  const kd = round && round.kopduel;
  if (!kd) { goToBoard(true); return; }
  const roller = getPlayer(kd.rollerId);
  const rollerWon = round.rollerWon;
  hideAllTVOverlays();
  stopTVMedia();
  if (!roller) { goToBoard(true); return; }
  round = null;
  receivedAnswers = {};
  roundVerdicts = {};
  varWindow = { open: false, eligible: [] };
  phase = 'moving';
  const targetPos = rollerWon ? Math.min(63, roller.pos + 1) : Math.max(1, roller.pos - 1);
  turnStage = 'landed';
  moveTarget = targetPos;
  landNoKopduel = false;
  // Alle telefoons direct van de kopduel-uitslag af halen (anders blijft die hangen)
  emit({
    type: 'PLAYER_MOVING',
    playerId: roller.id,
    playerName: roller.name,
    steps: 1,
    back: !rollerWon
  }, { reset: true });
  emitVarWindow();
  animatePlayerJumpToTarget(roller, targetPos, () => evaluateTileArrival(roller));
}

// --- Kaarten (met reden) ---
function applyCardPenaltyOnTV(playerId, cardType, reason) {
  const p = getPlayer(playerId);
  if (!p) return;

  let displayType = cardType;
  let title = '';
  let sub = '';
  if (cardType === 'geel') {
    p.yellowCards += 1;
    if (p.yellowCards >= 2) {
      p.yellowCards = 0;
      p.skipTurns += 1;
      displayType = 'rood';
      title = `🟨🟥 2E GEEL = ROOD: ${p.name.toUpperCase()}`;
      sub = '1 BEURT OVERSLAAN + ATJE TREKKEN! 🍺';
    } else {
      title = `🟨 GELE KAART: ${p.name.toUpperCase()}`;
      sub = 'NEEM DIRECT 5 SLOKKEN! 🍺';
    }
  } else {
    p.skipTurns += 2;
    title = `🟥 DIRECTE RODE KAART: ${p.name.toUpperCase()}`;
    sub = '2 BEURTEN GESCHORST + ATJE TREKKEN! 🍺';
  }

  updateTVLeaderboard();
  const cardOv = $('tv-card-overlay');
  if (cardOv) {
    cardOv.style.display = 'flex';
    cardOv.className = `tv-card-overlay card-${displayType}`;
    $('tv-card-title').innerText = title;
    $('tv-card-reason').innerText = `Reden: ${reason}`;
    $('tv-card-sub').innerText = sub;
  }

  // De kaart blijft in beeld tot de scheids hem weghaalt.
  activeCard = { playerId: p.id, playerName: p.name, cardType: displayType, title, sub, reason };
  playAudioBeep(displayType === 'rood' ? 200 : 480, 0.35);
  emit({ type: 'CARD_PENALTY_DISPLAY', ...activeCard }, { log: false });
  syncPlayers();
  if (phase === 'board') goToBoard(false);
  else if (phase === 'skip' && turnOrder[currentTurnIndex] === p.id) beginSkipPhase(p); // schorsing bijwerken
}

function dismissActiveCard() {
  activeCard = null;
  setDisplay('tv-card-overlay', 'none');
  emit({ type: 'CARD_DISMISSED' }, { log: false });
}

// --- TV-weergave ---
function hideAllTVOverlays() {
  ['tv-lobby-overlay', 'tv-roll-order-overlay', 'tv-special-overlay', 'tv-question-overlay', 'tv-win-overlay', 'tv-var-overlay', 'tv-free-play-overlay'].forEach(id => setDisplay(id, 'none'));
  setDisplay('tv-sidebar-dice-box', 'none');
  if ($('tv-spec-extra')) $('tv-spec-extra').innerHTML = '';
}

function showWinOverlay(name) {
  setDisplay('tv-win-overlay', 'flex');
  $('tv-win-title').innerText = `🏆 ${String(name || '').toUpperCase()} HEEFT GEWONNEN!`;
}

function buildSpiralBoard() {
  const grid = $('board-grid');
  grid.innerHTML = '';
  const spiralCoords = computeSpiralCoordinates(9, 7);
  BOARD_TILES.forEach((tile, index) => {
    const coord = spiralCoords[index];
    const div = document.createElement('div');
    const catClass = tile.cat ? `cat-${tile.cat}` : '';
    const dirClass = coord.dir === '→' ? 'dir-right' : coord.dir === '↓' ? 'dir-down' : coord.dir === '←' ? 'dir-left' : 'dir-up';
    div.className = `tile ${tile.type} ${catClass} ${tile.num < 63 ? dirClass : ''}`;
    div.id = `tile-${tile.num}`;
    div.style.gridRow = coord.r + 1;
    div.style.gridColumn = coord.c + 1;
    div.innerHTML = `
      ${tile.num < 63 ? `<span class="tile-dir">${coord.dir}</span>` : ''}
      <div class="tile-head">
        <span class="tile-num">${tile.num}</span>
        <span class="tile-icon">${tile.icon}</span>
      </div>
      <div class="tile-name">${esc(tile.short)}</div>
      <div class="tile-tokens" id="tokens-tile-${tile.num}"></div>
    `;
    grid.appendChild(div);
  });
  renderTokens();
  requestAnimationFrame(drawPitch);
}

// Volledig voetbalveld (echte verhoudingen 105 x 68 m) als achtergrond van het bord
function drawPitch() {
  const svg = $('pitch-svg');
  if (!svg) return;
  const W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !H) return;
  const pad = 22;
  const s = Math.min((W - 2 * pad) / 105, (H - 2 * pad) / 68);
  const ox = (W - 105 * s) / 2, oy = (H - 68 * s) / 2;
  const X = m => (ox + m * s).toFixed(1);
  const Y = m => (oy + m * s).toFixed(1);
  const R = m => (m * s).toFixed(1);
  const rect = (x1, y1, x2, y2) => `<rect x="${X(Math.min(x1, x2))}" y="${Y(y1)}" width="${R(Math.abs(x2 - x1))}" height="${R(y2 - y1)}"/>`;
  const dot = (x, y) => `<circle cx="${X(x)}" cy="${Y(y)}" r="${Math.max(3, s * 0.3).toFixed(1)}" class="pitch-dot"/>`;
  const parts = [
    rect(0, 0, 105, 68),
    `<line x1="${X(52.5)}" y1="${Y(0)}" x2="${X(52.5)}" y2="${Y(68)}"/>`,
    `<circle cx="${X(52.5)}" cy="${Y(34)}" r="${R(9.15)}"/>`,
    dot(52.5, 34),
    `<path d="M${X(1)} ${Y(0)} A${R(1)} ${R(1)} 0 0 1 ${X(0)} ${Y(1)}"/>`,
    `<path d="M${X(104)} ${Y(0)} A${R(1)} ${R(1)} 0 0 0 ${X(105)} ${Y(1)}"/>`,
    `<path d="M${X(0)} ${Y(67)} A${R(1)} ${R(1)} 0 0 1 ${X(1)} ${Y(68)}"/>`,
    `<path d="M${X(105)} ${Y(67)} A${R(1)} ${R(1)} 0 0 0 ${X(104)} ${Y(68)}"/>`
  ];
  [false, true].forEach(right => {
    const f = x => (right ? 105 - x : x);
    parts.push(rect(f(0), 13.84, f(16.5), 54.16));             // strafschopgebied
    parts.push(rect(f(0), 24.84, f(5.5), 43.16));              // doelgebied
    parts.push(rect(f(0), 30.34, f(-2), 37.66));               // doel
    parts.push(dot(f(11), 34));                                // strafschopstip
    parts.push(`<path d="M${X(f(16.5))} ${Y(26.69)} A${R(9.15)} ${R(9.15)} 0 0 ${right ? 0 : 1} ${X(f(16.5))} ${Y(41.31)}"/>`); // boog
  });
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `<g fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="3">${parts.join('')}</g>`;
}
window.addEventListener('resize', () => { if (myRole === 'tv') { drawPitch(); fitSidebar(true); } });

function renderTokens() {
  const activePlayerId = (!freePlayMode && gameStarted && turnOrder.length > 0) ? turnOrder[currentTurnIndex] : '';
  BOARD_TILES.forEach(t => {
    const tileDiv = $(`tile-${t.num}`);
    if (tileDiv) tileDiv.classList.remove('active-player-tile', 'occupied');
    const el = $(`tokens-tile-${t.num}`);
    if (el) { el.innerHTML = ''; el.classList.remove('multi'); }
  });
  PLAYERS.forEach(p => {
    const el = $(`tokens-tile-${p.pos}`);
    const tileDiv = $(`tile-${p.pos}`);
    if (!el) return;
    const isTurn = p.id === activePlayerId;
    if (tileDiv) tileDiv.classList.add('occupied');
    if (isTurn && tileDiv) tileDiv.classList.add('active-player-tile');
    const tok = document.createElement('div');
    tok.className = `p-token ${isTurn ? 'active-board-token' : ''} ${p.online ? '' : 'offline-token'}`;
    tok.style.borderColor = p.color;
    tok.innerHTML = `<img src="${esc(avatarOf(p))}" alt="${esc(p.name)}">`;
    el.appendChild(tok);
    if (el.children.length > 1) el.classList.add('multi');
  });
}

function renderLobbyTV() {
  const container = $('tv-lobby-players');
  if (!container) return;
  $('tv-lobby-count').innerText = `Verbonden Spelers (${PLAYERS.filter(p => p.online).length}/${PLAYERS.length})`;
  if (PLAYERS.length === 0) {
    container.innerHTML = '<div style="grid-column: 1/-1; opacity:0.5;">Wachten op spelers...</div>';
    return;
  }
  container.innerHTML = PLAYERS.map(p => `
    <div class="lobby-player-card ${p.online ? '' : 'offline'}" style="border-color: ${p.color};">
      <img src="${esc(avatarOf(p))}" alt="${esc(p.name)}" style="border-color: ${p.color};">
      <div style="font-weight: 800; color: ${p.color}; font-size: 1rem;">${esc(p.name)}</div>
      ${p.manual ? '<div class="manual-pill">🖐️ via scheids</div>' : (p.online ? '' : '<div class="offline-pill">📵 offline</div>')}
    </div>
  `).join('');
}

function updateTVLeaderboard() {
  const rankSorted = [...PLAYERS].sort((a, b) => b.pos - a.pos);
  const rankMap = {};
  rankSorted.forEach((p, idx) => { rankMap[p.id] = idx + 1; });

  const orderedList = turnOrder.length > 0
    ? [...turnOrder.map(id => getPlayer(id)).filter(Boolean), ...PLAYERS.filter(p => !turnOrder.includes(p.id))]
    : PLAYERS;
  const activePlayerId = gameStarted ? turnOrder[currentTurnIndex] : '';

  $('tv-leaderboard').innerHTML = orderedList.map((p, idx) => {
    const dist = 63 - p.pos;
    const isActive = !freePlayMode && p.id === activePlayerId;
    const skipBadge = p.skipTurns > 0 ? `<span>🩼${p.skipTurns}</span>` : '';
    const yellowBadge = p.yellowCards > 0 ? '<span>🟨</span>' : '';
    const varBadge = p.varLeft ? '<span class="var-pill-on">📺 VAR</span>' : '<span class="var-pill-off">VAR ✖</span>';
    const offBadge = p.manual ? '<span class="manual-pill">🖐️</span>' : (p.online ? '' : '<span class="offline-pill">📵</span>');
    return `
      <div class="lb-card ${isActive ? 'active-turn' : ''} ${p.online ? '' : 'offline'}" style="border-color: ${p.color};">
        <img src="${esc(avatarOf(p))}" class="lb-avatar" style="border-color: ${p.color};">
        <div class="lb-info">
          <div class="lb-top">
            <span class="lb-name" style="color: ${p.color};">${idx + 1}. ${esc(p.name)}</span>
            <span class="rank-pill">#${rankMap[p.id] || idx + 1}</span>
          </div>
          <div class="lb-sub">
            <span class="lb-pos">Vak ${p.pos} (${dist === 0 ? '🏆' : '-' + dist})</span>
            <span class="lb-badges">${skipBadge}${yellowBadge}${varBadge}${offBadge}</span>
          </div>
          ${isActive ? '<div class="turn-tag">🎲 AAN DE BEURT</div>' : ''}
        </div>
      </div>
    `;
  }).join('');
  fitSidebar();
}

function renderTVRollOrder() {
  const grid = $('tv-roll-order-grid');
  grid.innerHTML = PLAYERS.map(p => {
    const isActive = tieBreakerIds.length === 0 || tieBreakerIds.includes(p.id);
    return `
      <div class="lobby-player-card ${p.online ? '' : 'offline'}" style="border-color: ${p.color}; opacity: ${isActive ? '1' : '0.35'};">
        <img src="${esc(avatarOf(p))}" style="border-color: ${p.color};">
        <h3 style="color:${p.color};">${esc(p.name)}</h3>
        <div style="font-size: 2.3rem; font-weight: 900; color: var(--gold);">${p.orderRoll > 0 ? p.orderRoll : (isActive ? '🎲' : '➖')}</div>
        <div style="font-size: 0.75rem; opacity: 0.7;">${!isActive ? 'Uitgeschakeld voor aftrap' : (p.orderRoll > 0 ? 'Gegooid!' : (p.manual ? '🖐️ via scheids' : (p.online ? 'Aan het gooien...' : '📵 offline')))}</div>
      </div>
    `;
  }).join('');
}

function renderTVFreePlayOverlay(counts) {
  const ov = $('tv-free-play-overlay');
  const grid = $('tv-free-play-grid');
  if (!ov || !grid) return;
  ov.style.display = 'flex';
  grid.innerHTML = ALL_POOL_IDS.map(id => {
    const left = counts[id] || 0;
    return `
      <div class="free-cat-card" style="opacity:${left > 0 ? '1' : '0.35'};">
        <div style="font-size:1.1rem;font-weight:900;">${catLabel(id)}</div>
        <div style="font-size:1.5rem;font-weight:900;color:var(--gold);margin-top:4px;">${left}</div>
        <div style="font-size:0.75rem;opacity:0.8;">vragen over</div>
      </div>
    `;
  }).join('');
}

function animateDiceCube(elementId, targetValue, scaleVal, onFinish) {
  const cube = $(elementId);
  if (!cube) { if (onFinish) onFinish(); return; }
  let step = 0;
  const totalSteps = 14;
  cube.style.transition = 'transform 0.14s linear';
  const rollInterval = setInterval(() => {
    step++;
    const randX = Math.floor(Math.random() * 4) * 90 + (step * 90);
    const randY = Math.floor(Math.random() * 4) * 90 + (step * 90);
    cube.style.transform = `scale(${scaleVal}) rotateX(${randX}deg) rotateY(${randY}deg)`;
    playAudioBeep(240 + (step * 15), 0.04);
    if (step >= totalSteps) {
      clearInterval(rollInterval);
      const target = DICE_ROTATIONS[targetValue] || { x: 0, y: 0 };
      cube.style.transition = 'transform 0.55s cubic-bezier(0.175, 0.885, 0.32, 1.275)';
      cube.style.transform = `scale(${scaleVal}) rotateX(${target.x + 1440}deg) rotateY(${target.y + 1440}deg)`;
      playAudioBeep(620, 0.18);
      setTimeout(() => { if (onFinish) onFinish(); }, 600);
    }
  }, 130);
}

function setDiceFace(elementId, value, scaleVal) {
  const cube = $(elementId);
  if (!cube) return;
  const target = DICE_ROTATIONS[value] || { x: 0, y: 0 };
  cube.style.transition = 'none';
  cube.style.transform = `scale(${scaleVal}) rotateX(${target.x}deg) rotateY(${target.y}deg)`;
}

function resetDice(elementId, scaleVal) {
  const cube = $(elementId);
  if (!cube) return;
  cube.style.transition = 'none';
  cube.style.transform = `scale(${scaleVal}) rotateX(-15deg) rotateY(20deg)`;
}

// --- Media op de TV ---
function mountTVMedia(type, mediaPath, containerEl) {
  if (!containerEl) return;
  stopActiveMediaPlayback();
  containerEl.innerHTML = '';
  const t = normalizeType(type, mediaPath);
  if (!mediaPath || t === 'tekst') { containerEl.style.display = 'none'; return; }
  containerEl.style.display = 'flex';

  if (t === 'foto') {
    activeTVMediaType = 'foto';
    const img = document.createElement('img');
    img.src = mediaPath;
    img.alt = 'Media';
    img.className = 'tv-fit-media';
    img.onerror = () => {
      containerEl.innerHTML = `<div class="media-error">⚠️ Afbeelding kon niet geladen worden<br><small>${esc(mediaPath)}</small></div>`;
      reportMediaError(mediaPath);
    };
    containerEl.appendChild(img);
  } else if (t === 'video') {
    activeTVMediaType = 'video';
    tvVideoPlayer.muted = false;
    tvVideoPlayer.src = mediaPath;
    tvVideoPlayer.currentTime = 0;
    tvVideoPlayer.load();
    containerEl.appendChild(tvVideoPlayer);
  } else if (t === 'audio') {
    activeTVMediaType = 'audio';
    tvAudioPlayer.muted = false;
    tvAudioPlayer.src = mediaPath;
    tvAudioPlayer.currentTime = 0;
    tvAudioPlayer.load();
    tvAudioPlayer.onended = () => {
      const btn = $('tv-audio-status-btn');
      if (btn) btn.innerText = '🔊 Audio Afgelopen (Opnieuw)';
    };
    containerEl.innerHTML = `
      <div class="audio-player-wrap">
        <button id="tv-audio-status-btn" class="btn btn-yellow audio-play-btn" onclick="controlTVMedia('TOGGLE')">🔊 Audio Klaar (Wachten op Play)</button>
      </div>
    `;
  }
}

function playMediaReliably(mediaEl, onPlaying) {
  const tryPlay = () => {
    mediaEl.muted = false;
    const p = mediaEl.play();
    if (p && p.then) p.then(() => { if (onPlaying) onPlaying(); }).catch(() => {});
    else if (onPlaying) onPlaying();
  };
  if (mediaEl.readyState >= 2) {
    tryPlay();
  } else {
    const onReady = () => { mediaEl.removeEventListener('canplay', onReady); tryPlay(); };
    mediaEl.addEventListener('canplay', onReady);
    mediaEl.load();
  }
}

function controlTVMedia(action) {
  const mediaEl = activeTVMediaType === 'audio' ? tvAudioPlayer : (activeTVMediaType === 'video' ? tvVideoPlayer : null);
  if (!mediaEl) return;
  const audioBtn = $('tv-audio-status-btn');
  if (action === 'TOGGLE') action = mediaEl.paused ? 'PLAY' : 'PAUSE';
  if (action === 'PLAY') {
    playMediaReliably(mediaEl, () => { if (audioBtn) audioBtn.innerText = '⏸️ Audio Speelt Af...'; });
  } else if (action === 'PAUSE') {
    mediaEl.pause();
    if (audioBtn) audioBtn.innerText = '🔊 Audio Gepauzeerd';
  } else if (action === 'RESTART') {
    mediaEl.currentTime = 0;
    playMediaReliably(mediaEl, () => { if (audioBtn) audioBtn.innerText = '⏸️ Audio Speelt Af...'; });
  }
}

function stopActiveMediaPlayback() {
  activeTVMediaType = '';
  try { tvAudioPlayer.pause(); } catch (e) {}
  try { tvVideoPlayer.pause(); } catch (e) {}
  if (tvVideoPlayer.parentNode) tvVideoPlayer.parentNode.removeChild(tvVideoPlayer);
}

function stopTVMedia() {
  stopActiveMediaPlayback();
  ['tv-media-box', 'tv-answer-media-box'].forEach(id => {
    const el = $(id);
    if (el) { el.innerHTML = ''; el.style.display = 'none'; }
  });
}

// ---------------------------------------------------------------------
// 6. CLIENT-VERBINDING (scheids & speler) — met automatisch herverbinden
// ---------------------------------------------------------------------
const client = {
  code: '',
  onData: null,
  hello: null,
  connected: false,
  connecting: false,
  attempts: 0,
  lastMsg: 0,
  retryTimer: null,
  attemptTimer: null,
  watchdog: null
};

function clientStart(code, onData, helloFn) {
  client.code = code;
  client.onData = onData;
  client.hello = helloFn;
  client.attempts = 0;
  clientConnect();
  clearInterval(client.watchdog);
  client.watchdog = setInterval(clientWatchdog, 2000);
}

function clientConnect() {
  if (client.connecting || client.connected) return;
  client.connecting = true;
  client.attempts++;
  setConnBanner(client.attempts > 1 ? 'reconnecting' : 'connecting');

  clearTimeout(client.attemptTimer);
  client.attemptTimer = setTimeout(() => {
    if (!client.connected) {
      client.connecting = false;
      if (peer && !peer.open) { try { peer.destroy(); } catch (e) {} peer = null; }
      scheduleReconnect();
    }
  }, 10000);

  const openDataConn = () => {
    const conn = peer.connect('gzb-' + client.code, { reliable: true });
    const old = clientConn;
    clientConn = conn;
    if (old && old !== conn) { try { old.close(); } catch (e) {} }

    conn.on('open', () => {
      if (conn !== clientConn) return;
      clearTimeout(client.attemptTimer);
      client.connected = true;
      client.connecting = false;
      client.attempts = 0;
      client.lastMsg = Date.now();
      setConnBanner('ok');
      try { conn.send(client.hello()); } catch (e) {}
    });
    conn.on('data', (d) => {
      if (conn !== clientConn) return;
      client.lastMsg = Date.now();
      if (!d || typeof d !== 'object') return;
      if (d.type === 'PING') { try { conn.send({ type: 'PONG' }); } catch (e) {} return; }
      if (d.type === 'PONG') return;
      try { client.onData(d); } catch (e) { console.error('Fout bij verwerken van', d.type, e); }
    });
    const lost = () => { if (conn === clientConn) onClientLost(); };
    conn.on('close', lost);
    conn.on('error', lost);
  };

  if (peer && !peer.destroyed && peer.open) {
    openDataConn();
    return;
  }
  if (peer) { try { peer.destroy(); } catch (e) {} }
  peer = new Peer(PEER_OPTS);
  peer.on('open', () => openDataConn());
  peer.on('error', (err) => {
    if (err && err.type === 'peer-unavailable') setConnBanner('notfound');
    if (!client.connected) {
      client.connecting = false;
      scheduleReconnect();
    }
  });
  peer.on('disconnected', () => {
    setTimeout(() => {
      try { if (peer && !peer.destroyed && peer.disconnected) peer.reconnect(); } catch (e) {}
    }, 1000);
  });
}

function onClientLost() {
  if (!client.code) return;
  client.connected = false;
  client.connecting = false;
  setConnBanner('lost');
  scheduleReconnect();
}

function scheduleReconnect() {
  if (client.retryTimer) return;
  client.retryTimer = setTimeout(() => {
    client.retryTimer = null;
    clientConnect();
  }, 2500);
}

function clientWatchdog() {
  if (client.connected && Date.now() - client.lastMsg > OFFLINE_AFTER_MS) {
    const c = clientConn;
    clientConn = null;
    try { if (c) c.close(); } catch (e) {}
    onClientLost();
  } else if (!client.connected && !client.connecting && !client.retryTimer) {
    scheduleReconnect();
  }
}

function forceReconnect() {
  if (!client.code) return;
  clearTimeout(client.retryTimer);
  client.retryTimer = null;
  const c = clientConn;
  clientConn = null;
  try { if (c) c.close(); } catch (e) {}
  client.connected = false;
  client.connecting = false;
  clientConnect();
}

function clientCheckConnection() {
  if (!client.code) return;
  if (!client.connected || Date.now() - client.lastMsg > 6000) forceReconnect();
}

function clientSend(msg) {
  if (clientConn && clientConn.open && client.connected) {
    try { clientConn.send(msg); return true; } catch (e) {}
  }
  showToast('📵 Geen verbinding met de TV. We verbinden opnieuw, probeer het zo nog eens.');
  scheduleReconnect();
  return false;
}

function setConnBanner(state) {
  const banner = $('conn-banner');
  const text = $('conn-banner-text');
  if (!banner || !text) return;
  if (state === 'ok') { banner.style.display = 'none'; return; }
  const msgs = {
    connecting: '⏳ Verbinden met de TV...',
    reconnecting: '🔄 Opnieuw verbinden met de TV...',
    lost: '📵 Verbinding verbroken, we verbinden automatisch opnieuw...',
    notfound: `🔎 TV met kamercode ${client.code} niet gevonden, opnieuw proberen...`
  };
  text.innerText = msgs[state] || msgs.connecting;
  banner.style.display = 'flex';
}

// ---------------------------------------------------------------------
// 7. STARTSCHERM & HERVATTEN
// ---------------------------------------------------------------------
function renderResumeOptions() {
  const box = $('resume-box');
  if (!box) return;
  const now = Date.now();
  const parts = [];
  const tv = lsGet(STORAGE_TV);
  if (tv && tv.code && now - (tv.savedAt || 0) < SAVE_MAX_AGE_MS && (tv.gameStarted || (tv.players || []).length)) {
    parts.push(`<button class="btn btn-ghost resume-btn" onclick="initTV(true)">♻️ TV: hervat spel ${esc(tv.code)} (${(tv.players || []).length} spelers)</button>`);
  }
  const pl = lsGet(STORAGE_PLAYER);
  if (pl && pl.code && pl.id && now - (pl.savedAt || 0) < SAVE_MAX_AGE_MS) {
    parts.push(`<button class="btn btn-ghost resume-btn" onclick="resumePlayer()">🔄 Terug in het spel als ${esc(pl.name)} (kamer ${esc(pl.code)})</button>`);
  }
  const rf = lsGet(STORAGE_REF);
  if (rf && rf.code && now - (rf.savedAt || 0) < SAVE_MAX_AGE_MS) {
    parts.push(`<button class="btn btn-ghost resume-btn" onclick="resumeReferee()">⚖️ Terug als scheids (kamer ${esc(rf.code)})</button>`);
  }
  box.innerHTML = parts.join('');
  box.style.display = parts.length ? 'flex' : 'none';
}

// ---------------------------------------------------------------------
// 8. SPELER
// ---------------------------------------------------------------------
let pendingRoll = 0;
let playerRolling = false;
let myVarLeft = true;
let myVarWindow = { open: false, eligible: [], answer: '' };
let varRequestPending = false;
let playerGameStarted = false;
let playerFreePlay = false;
let rpsMyPick = null;
let playerOrderRolling = false;

async function showPlayerSetup() {
  setDisplay('view-select', 'none');
  setDisplay('player-setup-view', 'flex');
  const saved = lsGet(STORAGE_PLAYER);
  if (saved) {
    if (saved.code) $('join-code').value = saved.code;
    if (saved.name) $('join-name').value = saved.name;
  }
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 250, height: 250 }, audio: false });
    $('camera-stream').srcObject = cameraStream;
  } catch (err) {}
}

function takeSelfie() {
  const video = $('camera-stream');
  if (!video.videoWidth) { showToast('De camera is nog niet klaar. Probeer het zo nog eens, of tik op "Camera werkt niet?".', 5000); return; }
  const canvas = $('selfie-canvas');
  const ctx = canvas.getContext('2d');
  canvas.width = 180;
  canvas.height = 180;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.translate(180, 0);
  ctx.scale(-1, 1);
  const size = Math.min(video.videoWidth, video.videoHeight);
  const sx = (video.videoWidth - size) / 2;
  const sy = (video.videoHeight - size) / 2;
  ctx.drawImage(video, sx, sy, size, size, 0, 0, 180, 180);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  mySelfieData = canvas.toDataURL('image/jpeg', 0.78);

  const preview = $('selfie-preview');
  preview.src = mySelfieData;
  preview.style.transform = 'none';
  preview.style.display = 'block';
  video.style.display = 'none';
  setDisplay('btn-take-selfie', 'none');
  setDisplay('btn-retake-selfie', 'inline-flex');
}

function retakeSelfie() {
  mySelfieData = '';
  setDisplay('selfie-preview', 'none');
  setDisplay('camera-stream', 'block');
  setDisplay('btn-take-selfie', 'inline-flex');
  setDisplay('btn-retake-selfie', 'none');
}

function handleFileSelfie(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function (e) {
    const img = new Image();
    img.onload = function () {
      const canvas = $('selfie-canvas');
      canvas.width = 180;
      canvas.height = 180;
      const ctx = canvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const size = Math.min(img.width, img.height);
      ctx.drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, 0, 0, 180, 180);
      mySelfieData = canvas.toDataURL('image/jpeg', 0.78);
      const preview = $('selfie-preview');
      preview.src = mySelfieData;
      preview.style.transform = 'none';
      preview.style.display = 'block';
      setDisplay('camera-stream', 'none');
      setDisplay('btn-take-selfie', 'none');
      setDisplay('btn-retake-selfie', 'inline-flex');
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function submitPlayerJoin() {
  const code = $('join-code').value.trim();
  const name = cleanName($('join-name').value);
  if (!/^\d{4}$/.test(code)) { showToast('Vul de 4-cijferige kamercode in!'); return; }
  if (!$('join-name').value.trim()) { showToast('Vul je naam in!'); return; }
  if (!mySelfieData) { showToast('Maak eerst een selfie!'); return; }
  if (cameraStream) cameraStream.getTracks().forEach(t => t.stop());

  const saved = lsGet(STORAGE_PLAYER);
  // Zelfde kamer + zelfde naam = dezelfde speler (herverbinden). Anders een nieuwe speler.
  const id = (saved && saved.code === code && saved.name === name && saved.id) ? saved.id : randomId('p_');
  lsSet(STORAGE_PLAYER, { code, id, name, selfie: mySelfieData, savedAt: Date.now() });
  startPlayerClient(code, id, name, mySelfieData);
}

function resumePlayer() {
  const saved = lsGet(STORAGE_PLAYER);
  if (!saved) return;
  saved.savedAt = Date.now();
  lsSet(STORAGE_PLAYER, saved);
  startPlayerClient(saved.code, saved.id, saved.name, saved.selfie || '');
}

function startPlayerClient(code, id, name, selfie) {
  myRole = 'player';
  myRoomCode = code;
  myPlayerId = id;
  myName = name;
  mySelfieData = selfie;
  getAudioCtx();
  requestWakeLock();

  setDisplay('view-select', 'none');
  setDisplay('player-setup-view', 'none');
  setDisplay('mobile-view', 'flex');
  $('m-player-name').innerText = name;
  $('m-header-avatar').src = selfie || makeAvatar(name, '');
  hideAllMobileCards();
  setDisplay('m-lobby-card', 'flex');

  clientStart(code, handlePlayerIncomingData, () => ({ type: 'PLAYER_JOIN', playerId: myPlayerId, name: myName, selfie: mySelfieData }));
}

function resetMobileBackground() {
  const mv = $('mobile-view');
  if (mv) {
    mv.style.backgroundColor = 'transparent';
    mv.classList.remove('blink-yellow', 'blink-red');
  }
}

function hideAllMobileCards() {
  ['m-lobby-card', 'm-roll-order-card', 'm-turn-card', 'm-skip-card', 'm-wait-turn-card', 'm-answer-card', 'm-rps-card', 'm-result-card'].forEach(id => setDisplay(id, 'none'));
}

function showWait(title, sub) {
  resetMobileBackground();
  hideAllMobileCards();
  setDisplay('m-wait-turn-card', 'flex');
  $('m-wait-turn-text').innerHTML = title;
  $('m-wait-turn-sub').innerText = sub || '';
}

function isVisible(id) {
  const el = $(id);
  return !!el && el.style.display !== 'none';
}

function myVarEligible() {
  return myVarLeft && myVarWindow.open && myVarWindow.eligible.includes(myPlayerId) && !varRequestPending;
}

function updateMobileVarButton() {
  const varBtn = $('m-var-badge');
  const bigBtn = $('m-result-var-btn');
  const eligible = myVarEligible();
  if (varBtn) {
    if (!playerGameStarted || playerFreePlay) {
      varBtn.style.display = 'none';
    } else {
      varBtn.style.display = 'inline-flex';
      varBtn.classList.toggle('var-pulse', eligible);
      if (!myVarLeft) varBtn.innerText = '📺 VAR (kwijt)';
      else if (varRequestPending) varBtn.innerText = '📺 VAR...';
      else varBtn.innerText = eligible ? '📺 VAR INZETTEN!' : '📺 VAR';
      varBtn.style.opacity = eligible ? '1' : '0.45';
    }
  }
  if (bigBtn) bigBtn.style.display = eligible && isVisible('m-result-card') ? 'inline-flex' : 'none';
}

// De VAR checkt het juiste antwoord uit de vragenlijst (niet wat iemand heeft ingevuld).
function playerUseVar() {
  if (!myVarLeft) { showToast('Je bent je VAR al kwijt.'); return; }
  if (!myVarEligible()) {
    showToast('De VAR kan alleen als de uitslag op het grote scherm staat en de scheids nog niet verder is gegaan. Per vraag kan de VAR maar één keer.', 5000);
    return;
  }
  appDialog({
    title: '📺 VAR inzetten?',
    html: `
      <div>Twijfel je aan het juiste antwoord van deze vraag?</div>
      ${myVarWindow.answer ? `<div class="secret-ans-box" style="margin-top:8px;">Juiste antwoord volgens de lijst:<br>${esc(myVarWindow.answer)}</div>` : ''}
      <div class="ref-hint" style="margin-top:8px;">✅ Gelijk = scheids een atje & je houdt je VAR<br>❌ Ongelijk = jij een shotje & je VAR is kwijt</div>`,
    buttons: [
      { label: '📺 Ja, VAR inzetten!', cls: 'btn-yellow', action: sendVarRequest },
      { label: '✖️ Annuleren', cls: 'btn-ghost' }
    ]
  });
}

function sendVarRequest() {
  if (!myVarEligible()) { showToast('De VAR kan nu niet (meer) ingezet worden.'); return; }
  if (!clientSend({ type: 'PLAYER_REQUEST_VAR', playerId: myPlayerId })) return;
  varRequestPending = true;
  updateMobileVarButton();
}

// Overzicht van alle worpen bij de aftrap (blijft staan tot de scheids de volgorde bevestigt)
function renderPlayerRollList(players, active, winnerId) {
  const list = $('m-roll-order-list');
  if (!list) return;
  const sorted = [...(players || [])].sort((a, b) => (b.orderRoll || 0) - (a.orderRoll || 0));
  list.innerHTML = sorted.map(p => {
    const isWinner = p.id === winnerId;
    const inPlay = !active.length || active.includes(p.id);
    const value = p.orderRoll > 0 ? `🎲 ${p.orderRoll}` : (inPlay ? '⏳' : '➖');
    const style = `border-left-color:${p.color};${isWinner ? 'background:rgba(245,158,11,0.25);' : ''}${inPlay || isWinner ? '' : 'opacity:0.5;'}`;
    return `
      <div class="ref-row" style="${style}">
        <span style="font-weight:800; color:${p.color};">${isWinner ? '🏆 ' : ''}${esc(p.name)}${p.id === myPlayerId ? ' (jij)' : ''}</span>
        <span style="font-weight:900; color:var(--gold);">${value}</span>
      </div>`;
  }).join('');
}

function bounceText(data, mine) {
  const vak = data.steps === 1 ? '1 vakje' : `${data.steps} vakjes`;
  const slok = data.steps === 1 ? '1 slok' : `${data.steps} slokken`;
  return mine
    ? `↩️ Teruggekaatst van de kantine! ${vak} terug = drink ${slok} 🍺`
    : `↩️ ${data.playerName} kaatst ${vak} terug en drinkt ${slok} 🍺`;
}

function handlePlayerIncomingData(data) {
  switch (data.type) {
    case 'WELCOME':
      playerGameStarted = !!data.gameStarted;
      if (!data.gameStarted) { hideAllMobileCards(); setDisplay('m-lobby-card', 'flex'); }
      break;

    case 'PLAYER_KICKED':
      if (data.playerId === myPlayerId) {
        lsDel(STORAGE_PLAYER);
        client.code = '';
        appAlert('Je bent door de scheids verwijderd.', '❌ Verwijderd', () => location.reload());
      }
      break;

    case 'SYNC_PLAYERS': {
      playerGameStarted = !!data.gameStarted;
      playerFreePlay = !!data.freePlayMode;
      const me = data.players.find(x => x.id === myPlayerId);
      if (me) {
        myVarLeft = me.varLeft;
        $('m-player-name').style.color = me.color;
        $('m-header-avatar').style.borderColor = me.color;
        if (data.gameStarted) {
          setDisplay('m-tile-info', 'block');
          $('m-tile-info').innerText = `Vak ${me.pos} (Nog ${63 - me.pos})${me.skipTurns > 0 ? ' • 🩼' + me.skipTurns : ''}`;
        }
      }
      updateMobileVarButton();
      break;
    }

    case 'BACK_TO_LOBBY':
      resetMobileBackground();
      hideAllMobileCards();
      setDisplay('m-lobby-card', 'flex');
      break;

    case 'CARD_PENALTY_DISPLAY':
      if (data.playerId === myPlayerId) showPlayerCardOverlay(data);
      else hidePlayerCardOverlay();
      break;

    case 'CARD_DISMISSED':
      hidePlayerCardOverlay();
      break;

    case 'BOUNCE_DISPLAY':
      if (!data.replay) showToast(bounceText(data, data.playerId === myPlayerId), 8000);
      break;

    case 'START_WIEGELOOT': {
      resetMobileBackground();
      hideAllMobileCards();
      setDisplay('m-roll-order-card', 'flex');
      const players = data.players || [];
      const active = data.activeRollers || [];
      const me = players.find(x => x.id === myPlayerId);
      const isMyRoll = active.includes(myPlayerId);
      $('m-roll-order-hint').innerText = '';
      if (isMyRoll && me && me.orderRoll === 0) {
        playerOrderRolling = false;
        setDisplay('m-btn-roll-order', 'inline-flex');
        resetDice('m-order-dice', 0.72);
        $('m-roll-order-result').innerText = data.isTieBreak ? '⚡ Gelijkspel! Gooi opnieuw!' : '';
      } else {
        setDisplay('m-btn-roll-order', 'none');
        if (me && me.orderRoll > 0) setDiceFace('m-order-dice', me.orderRoll, 0.72);
        else resetDice('m-order-dice', 0.72);
        if (isMyRoll && me) {
          $('m-roll-order-result').innerText = `Gegooid: ${me.orderRoll}!`;
          $('m-roll-order-hint').innerText = 'Wachten op de rest...';
        } else {
          const names = players.filter(p => active.includes(p.id)).map(p => p.name);
          $('m-roll-order-result').innerText = data.isTieBreak ? '⚡ Tie-break voor de aftrap!' : 'Wachten op de aftrap...';
          $('m-roll-order-hint').innerText = data.isTieBreak ? `${names.join(' & ')} gooien opnieuw voor wie mag beginnen.` : '';
        }
      }
      renderPlayerRollList(players, active, '');
      break;
    }

    case 'WIEGELOOT_UPDATE': {
      if (!isVisible('m-roll-order-card')) break;
      const players = data.players || [];
      const active = data.activeRollers || [];
      const me = players.find(x => x.id === myPlayerId);
      renderPlayerRollList(players, active, '');
      if (me && me.orderRoll > 0 && !playerOrderRolling && active.includes(myPlayerId)) {
        setDisplay('m-btn-roll-order', 'none');
        setDiceFace('m-order-dice', me.orderRoll, 0.72);
        $('m-roll-order-result').innerText = `Gegooid: ${me.orderRoll}!`;
        $('m-roll-order-hint').innerText = 'Wachten op de rest...';
      }
      if (data.tieNames && data.tieNames.length) {
        $('m-roll-order-hint').innerText = `⚡ Gelijkspel (${data.tieRoll}) tussen ${data.tieNames.join(' & ')}! Zij gooien zo opnieuw...`;
      }
      break;
    }

    case 'WIEGELOOT_WINNER_DECIDED': {
      // De worpen blijven in beeld tot de scheids de volgorde heeft bevestigd.
      resetMobileBackground();
      hideAllMobileCards();
      setDisplay('m-roll-order-card', 'flex');
      setDisplay('m-btn-roll-order', 'none');
      const players = data.players || [];
      const me = players.find(x => x.id === myPlayerId);
      if (me && me.orderRoll > 0 && !playerOrderRolling) setDiceFace('m-order-dice', me.orderRoll, 0.72);
      $('m-roll-order-result').innerText = `🏆 ${data.winnerName} mag beginnen!`;
      $('m-roll-order-hint').innerText = 'De Scheids stelt nu de tafelvolgorde in...';
      renderPlayerRollList(players, [], data.winnerId);
      break;
    }

    case 'BOARD_ACTIVE_WAIT': {
      const me = data.players.find(x => x.id === myPlayerId);
      if (me) {
        myVarLeft = me.varLeft;
        $('m-tile-info').innerText = `Vak ${me.pos} (Nog ${63 - me.pos})`;
      }
      if (data.nextPlayerId === myPlayerId) {
        showWait('🎲 Jij bent zo aan de beurt!', data.nextPlayerSkip > 0
          ? `🩼 Je bent nog ${data.nextPlayerSkip === 1 ? '1 beurt' : data.nextPlayerSkip + ' beurten'} geschorst. Zodra de Scheids je de beurt geeft, sla je hem hier over.`
          : 'Wacht op het startsein van de Scheids.');
      } else {
        showWait('Spelbord Actief', `Volgende aan de beurt: ${data.nextPlayerName}`);
      }
      updateMobileVarButton();
      break;
    }

    case 'TURN_STARTED':
      resetMobileBackground();
      hideAllMobileCards();
      if (data.mustSkip) {
        if (data.activePlayerId === myPlayerId) {
          setDisplay('m-skip-card', 'flex');
          const n = data.skipTurns || 1;
          $('m-skip-text').innerText = `Je moet nog ${n === 1 ? '1 beurt' : n + ' beurten'} overslaan. Tik hieronder om deze beurt over te slaan.`;
          const b = $('m-btn-skip-turn');
          b.disabled = false;
          b.innerText = '⏭️ Sla mijn beurt over';
        } else {
          showWait(`🩼 ${esc(data.activePlayerName)} is geschorst`, 'Deze beurt wordt overgeslagen.');
        }
        break;
      }
      if (data.activePlayerId === myPlayerId) {
        playerRolling = false;
        pendingRoll = 0;
        setDisplay('m-turn-card', 'flex');
        setDisplay('m-btn-roll', 'inline-flex');
        setDisplay('m-btn-step', 'none');
        resetDice('m-turn-dice', 0.72);
      } else {
        showWait(`${esc(data.activePlayerName)} gooit nu!`, 'Kijk naar het grote scherm.');
      }
      break;

    case 'DICE_ROLLED':
      if (data.playerId === myPlayerId) {
        pendingRoll = data.roll;
        if (!playerRolling) {
          hideAllMobileCards();
          setDisplay('m-turn-card', 'flex');
          setDisplay('m-btn-roll', 'none');
          setDiceFace('m-turn-dice', data.roll, 0.72);
          const stepBtn = $('m-btn-step');
          stepBtn.style.display = 'inline-flex';
          stepBtn.innerText = `🏃 Zet ${data.roll} Stappen!`;
        }
      } else if (isVisible('m-wait-turn-card')) {
        $('m-wait-turn-sub').innerText = `Er is ${data.roll} gegooid!`;
      }
      break;

    case 'PLAYER_MOVING': {
      const stap = data.steps === 1 ? '1 stap' : `${data.steps} stappen`;
      const richting = data.back ? ' terug' : '';
      if (data.playerId === myPlayerId) showWait('Je pion loopt over het veld...', 'Kijk naar de TV!');
      else showWait(`${esc(data.playerName)} loopt ${stap}${richting}...`, 'Kijk naar de TV!');
      break;
    }

    case 'SPECIAL_TILE_PENDING':
    case 'SPECIAL_TILE_TRIGGERED':
      // (De RPS-kaart komt pas ná dit bericht, dus dit wacht-scherm mag altijd.)
      showWait('Kijk naar het bord!', 'Wachten op de Scheids...');
      break;

    case 'RPS_START':
      resetMobileBackground();
      hideAllMobileCards();
      if (data.playerId === myPlayerId) {
        rpsMyPick = null;
        setDisplay('m-rps-card', 'flex');
        $('m-rps-title').innerText = data.round > 1 ? `✊✋✌️ Ronde ${data.round}! Kies opnieuw` : '✊✋✌️ Steen, papier, schaar tegen de Scheids!';
        $('m-rps-status').innerText = 'Kies in het geheim. De verliezer neemt een shotje! 🥃';
        Object.keys(RPS_OPTIONS).forEach(k => {
          const b = $(`m-rps-${k}`);
          if (b) { b.disabled = false; b.classList.remove('selected'); }
        });
      } else {
        showWait(`✊✋✌️ ${esc(data.playerName)} speelt tegen de Scheids!`, 'Steen, papier, schaar. Kijk naar de TV.');
      }
      break;

    case 'RPS_STATUS':
      if (isVisible('m-rps-card') && data.playerPicked) {
        Object.keys(RPS_OPTIONS).forEach(k => { const b = $(`m-rps-${k}`); if (b) b.disabled = true; });
        $('m-rps-status').innerText = data.refPicked ? '✅ Allebei gekozen!' : '✅ Gekozen! Wachten op de Scheids...';
      }
      break;

    case 'RPS_RESULT': {
      if (data.playerId !== myPlayerId) break;
      hideAllMobileCards();
      const mv = $('mobile-view');
      let icon = '🤝', title = 'GELIJKSPEL!', sub = 'Nog een keer...', bg = '#ca8a04';
      if (data.result === 'player') { icon = '🏆'; title = 'GEWONNEN!'; sub = 'De Scheids neemt een shotje! 🥃'; bg = '#16a34a'; }
      if (data.result === 'ref') { icon = '❌'; title = 'VERLOREN!'; sub = 'Neem een shotje! 🥃'; bg = '#dc2626'; }
      mv.style.backgroundColor = bg;
      setDisplay('m-result-card', 'flex');
      $('m-result-icon').innerText = icon;
      $('m-result-title').innerText = title;
      $('m-result-sub').innerText = sub;
      $('m-result-extra').innerText = data.forced
        ? 'Uitslag ingevoerd door de Scheids.'
        : `Jij: ${RPS_OPTIONS[data.playerPick].icon}  —  Scheids: ${RPS_OPTIONS[data.refPick].icon}`;
      updateMobileVarButton();
      break;
    }

    case 'PLAYER_LANDED_PREVIEW':
      if (data.autoReveal) break;
      showWait(data.categoryName, data.mode === 'kopduel' ? `💥 KOPDUEL: ${data.playerName}` : 'Kijk naar het bord! De scheids opent zo de vraag...');
      break;

    case 'QUESTION_REVEALED': {
      resetMobileBackground();
      hideAllMobileCards();
      const shouldAnswer = (data.targetIds || []).includes(myPlayerId);
      if (shouldAnswer) {
        setDisplay('m-answer-card', 'flex');
        $('m-q-cat').innerHTML = data.mode === 'kopduel' ? '💥 KOPDUEL INSCHATTING' : catLabel(data.question.cat);
        $('m-q-text').innerText = data.question.q;
        const inputEl = $('m-input-ans');
        inputEl.value = '';
        inputEl.disabled = false;
        setDisplay('m-btn-submit-ans', 'inline-flex');
        setDisplay('m-btn-skip-ans', data.mode === 'kopduel' ? 'none' : 'inline-flex');
        $('m-ans-status').innerText = '';
      } else {
        showWait('Vraag is geopend!', 'De speler(s) aan de beurt vullen nu een antwoord in. Kijk naar de TV.');
      }
      break;
    }

    case 'ANSWERED_LIST':
      if ((data.ids || []).includes(myPlayerId) && isVisible('m-answer-card')) {
        const inputEl = $('m-input-ans');
        inputEl.disabled = true;
        setDisplay('m-btn-submit-ans', 'none');
        setDisplay('m-btn-skip-ans', 'none');
        $('m-ans-status').innerText = '✅ Antwoord ontvangen door de TV! Wachten op de Scheids...';
      }
      break;

    case 'SHOW_PLAYER_RESULT': {
      const verdicts = data.verdicts || {};
      const myVerdict = verdicts[myPlayerId];
      hideAllMobileCards();
      varRequestPending = false;
      setDisplay('m-result-card', 'flex');
      // Kopduel gelijkspel: voor iedereen hetzelfde scherm
      if (data.isTie) {
        $('mobile-view').style.backgroundColor = '#ca8a04';
        $('m-result-icon').innerText = '🤝';
        $('m-result-title').innerText = 'GELIJKSPEL!';
        $('m-result-sub').innerText = data.summary || '🍺 De scheids doet een atje!';
        $('m-result-extra').innerText = 'Kijk naar de TV.';
        updateMobileVarButton();
        break;
      }
      if (myVerdict) {
        $('mobile-view').style.backgroundColor = myVerdict.correct ? '#16a34a' : '#dc2626';
        $('m-result-icon').innerText = data.isKopduel ? (myVerdict.correct ? '🏆' : '❌') : (myVerdict.correct ? '✅' : '❌');
        $('m-result-title').innerText = data.isKopduel
          ? (myVerdict.correct ? 'GEWONNEN!' : 'VERLOREN!')
          : (myVerdict.correct ? 'GOED!' : 'FOUT!');
        const ownText = data.texts && data.texts[myPlayerId];
        $('m-result-sub').innerText = ownText || (data.freePlayMode ? '' : (myVerdict.correct ? data.goodText : data.badText));
        $('m-result-extra').innerText = '';
      } else {
        resetMobileBackground();
        const names = data.names || {};
        $('m-result-icon').innerText = data.isKopduel ? '💥' : '📢';
        $('m-result-title').innerText = data.isKopduel ? 'KOPDUEL' : 'UITSLAG';
        $('m-result-sub').innerText = data.isKopduel && data.summary
          ? data.summary
          : Object.keys(verdicts).map(id => {
            const v = verdicts[id];
            return `${names[id] || 'Speler'}: ${v.skipped ? '🏳️ Geskipt' : (v.correct ? '✅ GOED' : '❌ FOUT')}`;
          }).join('\n');
        $('m-result-extra').innerText = 'Kijk naar de TV.';
      }
      updateMobileVarButton();
      break;
    }

    case 'VAR_WINDOW':
      myVarWindow = { open: !!data.open, eligible: data.eligible || [], answer: data.answer || '' };
      varRequestPending = false;
      if (!myVarWindow.open && isVisible('app-dialog') && $('app-dialog-title').innerText.indexOf('VAR') > -1) closeAppDialog();
      updateMobileVarButton();
      if (myVarEligible() && isVisible('m-result-card')) {
        $('m-result-extra').innerText = 'Twijfel je aan het juiste antwoord? Je kunt nu je VAR inzetten!';
      }
      break;

    case 'VAR_REJECTED':
      varRequestPending = false;
      updateMobileVarButton();
      showToast(data.reason || 'VAR niet mogelijk.', 5000);
      break;

    case 'GAME_FINISHED_WIN':
      showWait(`🏆 ${esc(data.winnerName)} heeft gewonnen!`, 'Wachten op de scheids voor de overige vragen...');
      break;

    case 'FREE_PLAY_CATEGORIES':
      showWait('📚 Vrije Quizmodus', 'De scheids kiest nu de volgende vraag...');
      break;

    default:
      break;
  }
}

function showPlayerCardOverlay(data) {
  const ov = $('m-card-overlay');
  if (!ov) return;
  ov.className = `m-card-overlay card-${data.cardType}`;
  $('m-card-overlay-title').innerText = data.title;
  $('m-card-overlay-reason').innerText = `Reden: ${data.reason}`;
  $('m-card-overlay-sub').innerText = data.sub;
  ov.style.display = 'flex';
  if (navigator.vibrate) { try { navigator.vibrate([200, 100, 200]); } catch (e) {} }
}

function hidePlayerCardOverlay() {
  setDisplay('m-card-overlay', 'none');
}

function playerRollOrder() {
  if (!clientConn || !client.connected) { showToast('📵 Geen verbinding met de TV.'); return; }
  const roll = Math.floor(Math.random() * 6) + 1;
  setDisplay('m-btn-roll-order', 'none');
  playerOrderRolling = true;
  animateDiceCube('m-order-dice', roll, 0.72, () => {
    playerOrderRolling = false;
    $('m-roll-order-result').innerText = `Gegooid: ${roll}!`;
    $('m-roll-order-hint').innerText = 'Wachten op de rest...';
    if (!clientSend({ type: 'PLAYER_WIEGELOOT_ROLL', playerId: myPlayerId, roll })) {
      setDisplay('m-btn-roll-order', 'inline-flex');
      $('m-roll-order-result').innerText = 'Niet verstuurd, probeer opnieuw.';
    }
  });
}

function playerRollDice() {
  if (playerRolling) return;
  const roll = Math.floor(Math.random() * 6) + 1;
  if (!clientSend({ type: 'PLAYER_DICE_ROLL', playerId: myPlayerId, roll })) return;
  playerRolling = true;
  pendingRoll = roll;
  setDisplay('m-btn-roll', 'none');
  animateDiceCube('m-turn-dice', roll, 0.72, () => {
    playerRolling = false;
    if (!isVisible('m-turn-card')) return;
    const stepBtn = $('m-btn-step');
    stepBtn.style.display = 'inline-flex';
    stepBtn.innerText = `🏃 Zet ${pendingRoll} Stappen!`;
  });
}

// Geschorste speler slaat zelf zijn beurt over (pas nadat de scheids hem de beurt gaf)
function playerSkipTurn() {
  const b = $('m-btn-skip-turn');
  if (b && b.disabled) return;
  if (!clientSend({ type: 'PLAYER_SKIP_TURN', playerId: myPlayerId })) return;
  if (b) { b.disabled = true; b.innerText = '⏳ Beurt wordt overgeslagen...'; }
}

function playerExecuteSteps() {
  if (!clientSend({ type: 'PLAYER_EXECUTE_STEPS', playerId: myPlayerId })) return;
  showWait('Je pion loopt over het veld...', 'Kijk naar de TV!');
}

function playerSubmitAnswer() {
  const inputEl = $('m-input-ans');
  const ans = inputEl.value.trim();
  if (!ans) return;
  if (!clientSend({ type: 'PLAYER_SUBMIT_ANSWER', playerId: myPlayerId, ans, autoWrong: false })) return;
  inputEl.disabled = true;
  inputEl.blur();
  setDisplay('m-btn-submit-ans', 'none');
  setDisplay('m-btn-skip-ans', 'none');
  $('m-ans-status').innerText = '⏳ Antwoord wordt verstuurd...';
}

function playerSkipQuestion() {
  appConfirm('Weet je zeker dat je deze vraag wilt skippen? Dit telt automatisch als FOUT.', doSkipQuestion, { title: '🏳️ Vraag skippen?', yes: '🏳️ Ja, skippen', yesCls: 'btn-red' });
}

function doSkipQuestion() {
  if (!isVisible('m-answer-card')) return;
  if (!clientSend({ type: 'PLAYER_SUBMIT_ANSWER', playerId: myPlayerId, ans: '🏳️ Geskipt', autoWrong: true })) return;
  const inputEl = $('m-input-ans');
  inputEl.value = '';
  inputEl.disabled = true;
  inputEl.blur();
  setDisplay('m-btn-submit-ans', 'none');
  setDisplay('m-btn-skip-ans', 'none');
  $('m-ans-status').innerText = '🏳️ Vraag geskipt (Automatisch Fout). Wachten op Scheids...';
}

function playerRpsPick(pick) {
  if (rpsMyPick || !RPS_OPTIONS[pick]) return;
  if (!clientSend({ type: 'PLAYER_RPS_PICK', playerId: myPlayerId, pick })) return;
  rpsMyPick = pick;
  Object.keys(RPS_OPTIONS).forEach(k => {
    const b = $(`m-rps-${k}`);
    if (b) { b.disabled = true; b.classList.toggle('selected', k === pick); }
  });
  $('m-rps-status').innerText = `Je koos ${RPS_OPTIONS[pick].icon} ${RPS_OPTIONS[pick].label}. Wachten op de Scheids...`;
}

// ---------------------------------------------------------------------
// 9. SCHEIDS
// ---------------------------------------------------------------------
let refGameStarted = false;
let refFreePlay = false;
let refSelfies = {};
let refCsvReport = null;
let refRound = null;           // laatste PLAYER_LANDED_PREVIEW
let refQ = null;               // de actieve vraag (met antwoord)
let refMode = '';
let refKopduel = null;
let refAnswers = {};
let refVerdicts = {};
let refTargetIds = [];
let refResultShown = false;
let refVarWindow = { open: false, eligible: [] };
let refBoardPlayer = { id: '', name: '', skip: 0 };
let refCurrentCard = 'ref-lobby-card';
let refCatalog = null;
let refCounts = {};
let manualOrderSequence = [];
let refRpsPick = null;
let picker = { mode: 'manual', step: 'cats', catId: '', item: null, targets: [], returnCard: '', kopduel: false, random: '' };
let penalty = { step: 'list', playerId: '', cardType: '', reason: '', custom: '' };
let refBoardState = '';
let refVarPrompt = null;       // laatste VAR-check die de scheids moet beoordelen
let refVarEdit = { verdicts: {}, kdWinnerId: '', newAnswer: '' };
let refNotices = { card: null, bounce: null };   // wat er nu op de TV staat en door de scheids weggehaald moet worden

function showRefereeSetup() {
  setDisplay('view-select', 'none');
  setDisplay('ref-setup-view', 'flex');
  const saved = lsGet(STORAGE_REF);
  if (saved && saved.code) $('ref-join-code').value = saved.code;
}

function connectReferee() {
  const code = $('ref-join-code').value.trim();
  if (!/^\d{4}$/.test(code)) { showToast('Vul de 4-cijferige kamercode van de TV in!'); return; }
  lsSet(STORAGE_REF, { code, savedAt: Date.now() });
  startRefClient(code);
}

function resumeReferee() {
  const saved = lsGet(STORAGE_REF);
  if (!saved) return;
  saved.savedAt = Date.now();
  lsSet(STORAGE_REF, saved);
  startRefClient(saved.code);
}

function startRefClient(code) {
  myRole = 'ref';
  myRoomCode = code;
  requestWakeLock();
  setDisplay('view-select', 'none');
  setDisplay('ref-setup-view', 'none');
  setDisplay('ref-view', 'flex');
  showRefCard('ref-lobby-card');
  renderRefPlayerLists();
  clientStart(code, handleRefIncomingData, () => ({ type: 'REF_JOIN' }));
}

const REF_CARDS = ['ref-lobby-card', 'ref-wiegeloot-card', 'ref-board-card', 'ref-special-card', 'ref-pre-question-card', 'ref-judge-card', 'ref-kopduel-card', 'ref-game-over-card', 'ref-picker-card'];

function hideAllRefCards() {
  REF_CARDS.forEach(id => setDisplay(id, 'none'));
}

function showRefCard(id) {
  hideAllRefCards();
  setDisplay(id, 'flex');
  refCurrentCard = id;
}

function refPlayerName(id) {
  const p = PLAYERS.find(x => x.id === id);
  return p ? p.name : '?';
}

function handleRefIncomingData(data) {
  switch (data.type) {
    case 'REF_WELCOME':
      refGameStarted = !!data.gameStarted;
      showRefCard('ref-lobby-card');
      setDisplay('ref-top-cards-btn', 'inline-flex');
      break;

    case 'SYNC_PLAYERS':
      PLAYERS = data.players;
      refGameStarted = !!data.gameStarted;
      refFreePlay = !!data.freePlayMode;
      setDisplay('ref-top-cards-btn', 'inline-flex');
      renderRefPlayerLists();
      if (refCurrentCard === 'ref-board-card' && refBoardState === 'wait') renderRefBoardCard('wait');
      if (refCurrentCard === 'ref-judge-card') renderRefAnswers();
      if (refCurrentCard === 'ref-kopduel-card' && !refResultShown) renderRefKopduelAnswers();
      if (refCurrentCard === 'ref-picker-card' && picker.step === 'targets') renderPicker();
      break;

    case 'PLAYER_SELFIES':
      Object.assign(refSelfies, data.selfies || {});
      renderRefPlayerLists();
      break;

    case 'CSV_STATUS':
      refCsvReport = data.report;
      if ($('ref-csv-status')) $('ref-csv-status').innerHTML = csvStatusHtml(refCsvReport);
      break;

    case 'TOAST':
      showToast(data.text, 5000);
      break;

    case 'CARD_PENALTY_DISPLAY':
      refNotices.card = data;
      renderRefNoticeBar();
      break;

    case 'CARD_DISMISSED':
      refNotices.card = null;
      renderRefNoticeBar();
      break;

    case 'BOUNCE_DISPLAY':
      refNotices.bounce = data;
      renderRefNoticeBar();
      break;

    case 'BOUNCE_DISMISSED':
      refNotices.bounce = null;
      renderRefNoticeBar();
      break;

    case 'BACK_TO_LOBBY':
      refGameStarted = false;
      showRefCard('ref-lobby-card');
      $('ref-status-sub').innerText = 'Dugout Beheer';
      break;

    case 'START_WIEGELOOT':
    case 'WIEGELOOT_UPDATE': {
      PLAYERS = data.players;
      showRefCard('ref-wiegeloot-card');
      setDisplay('ref-top-cards-btn', 'inline-flex');
      $('ref-status-sub').innerText = 'Startvolgorde Bepalen';
      $('ref-wiegeloot-status').innerText = 'Wachten tot alle spelers hebben gegooid...';
      setDisplay('ref-btn-to-board-initial', 'none');
      setDisplay('ref-btn-order-undo', 'none');
      const active = data.activeRollers || [];
      $('ref-wiegeloot-list').innerHTML = PLAYERS.map(p => `
        <div class="ref-row" style="border-left-color:${p.color};${active.includes(p.id) ? '' : 'opacity:0.4;'}">
          <span style="font-weight:700; color:${p.color};">${esc(p.name)} ${p.online ? '' : '<span class="offline-pill">📵</span>'}</span>
          <span style="font-weight:900; color:var(--gold);">${p.orderRoll > 0 ? '🎲 ' + p.orderRoll : (active.includes(p.id) ? '⏳...' : '➖')}</span>
        </div>
      `).join('');
      const missing = PLAYERS.filter(p => active.includes(p.id) && p.orderRoll === 0);
      setDisplay('ref-btn-roll-missing', missing.length ? 'inline-flex' : 'none');
      break;
    }

    case 'WIEGELOOT_WINNER_DECIDED':
      PLAYERS = data.players;
      showRefCard('ref-wiegeloot-card');
      setDisplay('ref-btn-roll-missing', 'none');
      firstStarterId = data.winnerId;
      manualOrderSequence = [data.winnerId];
      renderRefManualOrderBuilder();
      break;

    case 'BOARD_ACTIVE_WAIT':
      refRound = null;
      refQ = null;
      refBoardPlayer = { id: data.nextPlayerId, name: data.nextPlayerName, skip: data.nextPlayerSkip, online: data.nextPlayerOnline };
      PLAYERS = data.players || PLAYERS;
      showRefCard('ref-board-card');
      $('ref-status-sub').innerText = 'Spelbord';
      renderRefBoardCard('wait');
      break;

    case 'TURN_STARTED':
      refBoardPlayer = { id: data.activePlayerId, name: data.activePlayerName, skip: data.skipTurns || 0, online: data.activePlayerOnline, manual: !!data.activePlayerManual };
      showRefCard('ref-board-card');
      renderRefBoardCard(data.mustSkip ? 'skipping' : 'rolling');
      break;

    case 'DICE_ROLLED':
      if (refCurrentCard === 'ref-board-card') renderRefBoardCard('rolled', data.roll);
      break;

    case 'PLAYER_MOVING':
      if (refCurrentCard === 'ref-board-card') renderRefBoardCard('moving', data.steps);
      break;

    case 'GAME_FINISHED_WIN':
      showRefCard('ref-game-over-card');
      $('ref-status-sub').innerText = 'Spel Afgelopen';
      $('ref-win-name').innerText = `🏆 ${data.winnerName} heeft gewonnen!`;
      break;

    case 'FREE_PLAY_CATEGORIES':
      refFreePlay = true;
      refCounts = data.counts || {};
      $('ref-status-sub').innerText = 'Vrije Quizmodus';
      openPicker('free');
      break;

    case 'CATALOG':
      refCatalog = data.catalog || {};
      refCounts = data.counts || {};
      if (refCurrentCard === 'ref-picker-card') renderPicker();
      break;

    case 'SPECIAL_TILE_PENDING':
      showRefCard('ref-special-card');
      $('ref-spec-badge').innerText = `Vak ${data.tile.num}`;
      $('ref-spec-title').innerText = data.tile.title;
      $('ref-spec-desc').innerText = `${data.playerName} is geland! Klik hieronder om de uitleg groot op TV te tonen.`;
      $('ref-spec-buttons').innerHTML = '<button class="btn btn-yellow" onclick="refOpenSpecialOnTV(this)">📺 Toon Speciaal Vakje op TV</button>';
      break;

    case 'SPECIAL_TILE_TRIGGERED': {
      showRefCard('ref-special-card');
      $('ref-spec-badge').innerText = `Vak ${data.tile.num}`;
      $('ref-spec-title').innerText = data.tile.title;
      $('ref-spec-desc').innerText = `${data.playerName}: ${data.tile.desc}`;
      const btnBox = $('ref-spec-buttons');
      if (data.tile.action === 'CHOICE_KATER') {
        btnBox.innerHTML = `
          <button class="btn btn-yellow" onclick="refResolveSpecial('${data.playerId}', 'KATER_DRINK')">🍺 4 slokken drinken (doorspelen)</button>
          <button class="btn btn-blue" onclick="refResolveSpecial('${data.playerId}', 'KATER_SKIP')">😴 1 beurt overslaan</button>
        `;
      } else if (data.tile.action === 'RPS') {
        btnBox.innerHTML = '<div class="ref-hint">Steen-papier-schaar wordt gestart...</div>';
      } else {
        let label = '✅ Uitvoeren & Verplaats Pion';
        if (data.tile.action === 'SKIP') label = '✅ Uitvoeren & Volgende Speler';
        if (data.tile.action === 'SWAP_LAST') {
          label = data.swapWith ? `✅ Uitvoeren & Wissel met ${esc(data.swapWith.name)}` : '✅ Er gebeurt niks: Volgende Speler';
          $('ref-spec-desc').innerText += data.swapWith
            ? ` → Wisselt met ${data.swapWith.name} (vak ${data.swapWith.pos}).`
            : ` → ${data.playerName} staat zelf achteraan: er gebeurt niks.`;
        }
        btnBox.innerHTML = `<button class="btn btn-green" onclick="refResolveSpecial('${data.playerId}', 'DEFAULT')">${label}</button>`;
      }
      break;
    }

    case 'RPS_START':
      refRpsPick = null;
      showRefCard('ref-special-card');
      $('ref-spec-badge').innerText = `✊✋✌️ Ronde ${data.round}`;
      $('ref-spec-title').innerText = `Steen, papier, schaar vs ${data.playerName}`;
      $('ref-spec-desc').innerText = 'Kies jouw hand (geheim). De verliezer neemt een shotje! 🥃';
      $('ref-spec-buttons').innerHTML = `
        <div class="rps-row">
          ${Object.keys(RPS_OPTIONS).map(k => `<button class="rps-btn" id="ref-rps-${k}" onclick="refRpsChoose('${k}')">${RPS_OPTIONS[k].icon}<span>${RPS_OPTIONS[k].label}</span></button>`).join('')}
        </div>
        <div id="ref-rps-status" class="ref-hint">Speler: ⏳ kiest nog • Jij: ⏳ kiest nog</div>
        <div class="ref-fallback">
          <div class="ref-hint">Speler zonder (werkende) telefoon? Speel het in het echt en vul de uitslag in:</div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;">
            <button class="btn btn-ghost btn-small" onclick="refRpsForce('player')">🏆 ${esc(data.playerName)} wint</button>
            <button class="btn btn-ghost btn-small" onclick="refRpsForce('ref')">⚖️ Scheids wint</button>
          </div>
        </div>
      `;
      break;

    case 'RPS_STATUS': {
      const st = $('ref-rps-status');
      if (st) st.innerText = `Speler: ${data.playerPicked ? '✅ gekozen' : '⏳ kiest nog'} • Jij: ${data.refPicked ? '✅ gekozen' : '⏳ kiest nog'}`;
      if (data.refPicked) Object.keys(RPS_OPTIONS).forEach(k => { const b = $(`ref-rps-${k}`); if (b) b.disabled = true; });
      break;
    }

    case 'RPS_RESULT': {
      showRefCard('ref-special-card');
      const name = data.playerName;
      let text;
      if (data.result === 'tie') text = '🤝 Gelijkspel! Er start zo een nieuwe ronde...';
      else if (data.result === 'player') text = `🏆 ${name} wint! Jij neemt een shotje 🥃`;
      else text = `⚖️ Jij wint! ${name} neemt een shotje 🥃`;
      const picks = data.forced ? '' : `<div style="font-size:2rem;">${RPS_OPTIONS[data.playerPick].icon} vs ${RPS_OPTIONS[data.refPick].icon}</div>`;
      $('ref-spec-desc').innerText = '';
      $('ref-spec-buttons').innerHTML = `
        ${picks}
        <div style="font-weight:900; color:var(--gold);">${esc(text)}</div>
        ${data.result === 'tie' ? '' : `<button class="btn btn-green" onclick="refResolveSpecial('${data.playerId}', 'DEFAULT')">✅ Verder naar volgende beurt</button>`}
      `;
      break;
    }

    case 'PLAYER_LANDED_PREVIEW':
      refRound = data;
      refMode = data.mode;
      refKopduel = data.kopduel;
      refFreePlay = !!data.freePlayMode;
      refAnswers = {};
      refVerdicts = {};
      refTargetIds = data.targetIds || [];
      refResultShown = false;
      if (data.autoReveal) break;
      renderRefPreview(data);
      break;

    case 'QUESTION_REVEALED':
      refQ = data.question;
      refMode = data.mode;
      refKopduel = data.kopduel;
      refTargetIds = data.targetIds || [];
      refAnswers = {};
      refVerdicts = {};
      refResultShown = false;
      refVarWindow = { open: false, eligible: [] };
      refOpenQuestionCard(data);
      renderRefVarBox();
      break;

    case 'ANSWERS_UPDATE':
      refAnswers = data.answers || {};
      refVerdicts = data.verdicts || {};
      refTargetIds = data.targetIds || refTargetIds;
      if (data.mode === 'kopduel') renderRefKopduelAnswers();
      else renderRefAnswers();
      break;

    case 'SHOW_PLAYER_RESULT':
      refResultShown = true;
      if (data.isKopduel) {
        showRefCard('ref-kopduel-card');
        $('ref-kd-actions').innerHTML = data.isTie
          ? '<div class="ref-hint" style="color:var(--gold); font-weight:800; opacity:1;">🤝 Gelijkspel staat op de TV. Jij doet een atje! 🍺</div>'
          : '<div class="ref-hint">Uitslag staat op de TV.</div>';
        setDisplay('ref-btn-kd-manual', 'none');
        const btn = $('ref-kd-to-board');
        btn.style.display = 'inline-flex';
        btn.disabled = false;
        if (data.isTie) btn.innerText = '💥 Nieuwe kopduelvraag';
        else btn.innerText = refKopduel ? `🏃 Verplaats ${refKopduel.p1Name} & verder` : '🏃 Verplaats pion & verder';
        if (refQ) updateRefMediaControls('ref-kopduel-card', refQ.ansType);
        renderRefVarBox();
      } else {
        refVerdicts = data.verdicts || refVerdicts;
        showRefCard('ref-judge-card');
        renderRefAnswers();
        setDisplay('ref-btn-show-result', 'none');
        setDisplay('ref-btn-judge-manual', 'none');
        setDisplay('ref-btn-judge-skip', 'none');
        const back = $('ref-btn-back-to-board');
        back.style.display = 'inline-flex';
        back.disabled = false;
        if (refQ) updateRefMediaControls('ref-judge-card', refQ.ansType);
        renderRefVarBox();
      }
      break;

    case 'VAR_WINDOW':
      refVarWindow = { open: !!data.open, eligible: data.eligible || [] };
      renderRefVarBox();
      break;

    case 'REF_VAR_CHECK_PROMPT':
      refVarPrompt = data;
      refVarEdit = { verdicts: {}, kdWinnerId: data.kdWinnerId || '', newAnswer: '' };
      Object.keys(data.verdicts || {}).forEach(id => { refVarEdit.verdicts[id] = !!data.verdicts[id].correct; });
      renderRefVarPrompt();
      break;

    // De VAR-uitslag staat op de TV: de scheids haalt hem weg als iedereen het gezien heeft
    case 'VAR_DECIDED': {
      refVarPrompt = null;
      showRefCard('ref-special-card');
      const goal = data.decision === 'GOAL';
      $('ref-spec-badge').innerText = '📺 VAR';
      $('ref-spec-title').innerText = goal ? `⚽ DOELPUNT: ${data.playerName} heeft gelijk` : `🚩 BUITENSPEL: ${data.playerName} heeft ongelijk`;
      $('ref-spec-desc').innerText = goal
        ? `Jij neemt een atje 🍺. ${data.changed ? 'De uitslag is aangepast.' : 'De uitslag blijft staan.'} ${data.playerName} houdt de VAR.`
        : `${data.playerName} neemt een shotje 🥃 en is de VAR kwijt.`;
      $('ref-spec-buttons').innerHTML = `
        <div class="ref-hint">De VAR-uitslag staat groot op de TV tot jij hem weghaalt.</div>
        <button class="btn btn-green" onclick="refDismissVar(this)">✅ VAR-scherm weghalen</button>`;
      break;
    }

    default:
      break;
  }
}

// --- Scheids: lijsten ---
function playerStatusHtml(p) {
  if (p.manual) return '<span class="manual-pill">🖐️ via scheids</span>';
  return `<span class="status-dot" style="background:${p.online ? '#10b981' : '#ef4444'};"></span>`;
}

function renderRefPlayerLists() {
  const lobbyList = $('ref-player-list');
  if (!lobbyList) return;
  $('ref-player-count').innerText = `Deelnemers (${PLAYERS.length}):`;
  lobbyList.innerHTML = PLAYERS.length === 0
    ? '<div style="opacity:0.5;">Nog geen spelers aangemeld...</div>'
    : PLAYERS.map(p => `
      <div class="ref-row" style="border-left-color:${p.color};">
        <div style="display:flex; align-items:center; gap:10px;">
          ${refSelfies[p.id] ? `<img src="${esc(refSelfies[p.id])}" class="ref-avatar">` : ''}
          <span style="font-weight:800; font-size:0.9rem;">${esc(p.name)}</span>
          ${playerStatusHtml(p)}
        </div>
        <button class="btn btn-red btn-small" onclick="refKickPlayer('${p.id}')">Kick ❌</button>
      </div>
    `).join('');
  if (isVisible('ref-penalty-modal') && penalty.step === 'list') renderPenaltyModal();
}

function refKickPlayer(playerId) {
  appConfirm(`Wil je ${refPlayerName(playerId)} verwijderen uit het spel?`, () => {
    clientSend({ type: 'REF_KICK_PLAYER', playerId });
    if (penalty.playerId === playerId) refPenaltyBack();
  }, { title: '❌ Speler verwijderen', yes: '❌ Verwijderen', yesCls: 'btn-red' });
}

function refStartGame() {
  if (PLAYERS.length === 0) { showToast('Wacht tot er minimaal 1 speler in de dugout zit (of voeg er zelf een toe).'); return; }
  if (refCsvReport && !refCsvReport.ok) {
    appConfirm('Er zijn geen vragen geladen uit vragen.csv. Toch starten?', () => clientSend({ type: 'REF_START_GAME' }), { title: '⚠️ Geen vragen' });
    return;
  }
  clientSend({ type: 'REF_START_GAME' });
}

function refRollMissing() {
  appConfirm('Gooien voor alle spelers die nog niet gegooid hebben?', () => clientSend({ type: 'REF_ROLL_MISSING' }), { title: '🎲 Gooien voor de rest' });
}

function renderRefManualOrderBuilder() {
  const list = $('ref-wiegeloot-list');
  const starter = PLAYERS.find(x => x.id === firstStarterId);
  const remaining = PLAYERS.filter(x => !manualOrderSequence.includes(x.id));
  setDisplay('ref-btn-order-undo', manualOrderSequence.length > 1 ? 'inline-flex' : 'none');

  if (remaining.length === 0) {
    $('ref-wiegeloot-status').innerText = 'Volgorde compleet!';
    list.innerHTML = manualOrderSequence.map((id, idx) => {
      const p = PLAYERS.find(x => x.id === id);
      if (!p) return '';
      return `<div class="ref-row" style="background:rgba(16,185,129,0.2); border-left-color:${p.color};"><span style="font-weight:800; color:${p.color};">${idx + 1}. ${esc(p.name)}</span><span>✅</span></div>`;
    }).join('');
    const btn = $('ref-btn-to-board-initial');
    btn.style.display = 'inline-flex';
    btn.disabled = false;
    return;
  }

  setDisplay('ref-btn-to-board-initial', 'none');
  $('ref-wiegeloot-status').innerText = `1e is ${starter ? starter.name : ''}. Tik op wie er als #${manualOrderSequence.length + 1} naast zit:`;
  const chosenHtml = manualOrderSequence.map((id, idx) => {
    const p = PLAYERS.find(x => x.id === id);
    if (!p) return '';
    return `<div class="ref-row" style="opacity:0.75; border-left-color:${p.color};"><span style="font-weight:800; color:${p.color};">#${idx + 1} ${esc(p.name)}</span><span>🔒</span></div>`;
  }).join('');
  const pickHtml = remaining.map(p => `
    <button class="btn btn-blue" style="width:100%; justify-content:space-between; padding:10px 12px;" onclick="refAddPlayerToOrder('${p.id}')">
      <span>➕ Kies ${esc(p.name)} als #${manualOrderSequence.length + 1}</span>
    </button>
  `).join('');
  list.innerHTML = chosenHtml + pickHtml;
}

function refAddPlayerToOrder(pId) {
  if (!manualOrderSequence.includes(pId)) {
    manualOrderSequence.push(pId);
    renderRefManualOrderBuilder();
  }
}

function refUndoOrder() {
  if (manualOrderSequence.length > 1) {
    manualOrderSequence.pop();
    renderRefManualOrderBuilder();
  }
}

function refConfirmOrder(btn) {
  if (btn) btn.disabled = true;
  clientSend({ type: 'REF_SET_CUSTOM_ORDER', order: manualOrderSequence });
}

// --- Scheids: bord ---
function renderRefBoardCard(state, value) {
  refBoardState = state;
  const p = refBoardPlayer;
  const allow = $('ref-btn-allow-roll');
  const skip = $('ref-btn-skip-turn');
  const rollFor = $('ref-btn-roll-for');
  const manual = $('ref-btn-manual-board');
  const offline = $('ref-board-offline');
  const values = $('ref-dice-values');
  const player = PLAYERS.find(x => x.id === p.id);
  const isManual = player ? !!player.manual : !!p.manual;
  const isOnline = player ? player.online : p.online;
  const viaRef = isManual || isOnline === false;

  [allow, skip, rollFor, manual].forEach(b => { if (b) { b.style.display = 'none'; b.disabled = false; } });
  values.style.display = 'none';
  offline.style.display = 'none';
  if (isManual) {
    offline.style.display = 'block';
    offline.innerText = `🖐️ ${p.name} speelt via jou: jij gooit en zet de pion voor ${p.name}.`;
  } else if (isOnline === false) {
    offline.style.display = 'block';
    offline.innerText = `📵 ${p.name} heeft geen verbinding. Wacht even, of gooi namens ${p.name}.`;
  }

  allow.innerText = '🎲 Laat Speler Gooien';
  if (state === 'wait') {
    $('ref-next-player-title').innerText = `Aan de beurt: ${p.name}`;
    if (p.skip > 0) {
      const nog = p.skip === 1 ? '1 beurt' : `${p.skip} beurten`;
      skip.style.display = 'inline-flex';
      if (viaRef) {
        // Geen (werkende) telefoon: de scheids slaat de beurt direct over
        $('ref-board-sub').innerText = `🩼 ${p.name} is nog ${nog} geschorst en speelt via jou: sla de beurt over.`;
        skip.className = 'btn btn-yellow';
        skip.innerText = '⏭️ Beurt overslaan (schorsing) & volgende';
      } else {
        // Speler krijgt de beurt en slaat hem zelf over op zijn telefoon
        $('ref-board-sub').innerText = `🩼 ${p.name} is nog ${nog} geschorst. Geef de beurt: ${p.name} slaat hem dan zelf over op zijn telefoon.`;
        allow.style.display = 'inline-flex';
        allow.innerText = `🩼 Geef ${p.name} de beurt (overslaan)`;
        skip.className = 'btn btn-ghost btn-small';
        skip.innerText = '⏭️ Direct overslaan namens speler';
      }
    } else {
      $('ref-board-sub').innerText = viaRef ? `Gooi voor ${p.name}: digitaal of met een echte dobbelsteen.` : 'Klik hieronder wanneer de speler mag gooien.';
      if (viaRef) {
        rollFor.style.display = 'inline-flex';
        rollFor.className = 'btn btn-green';
        rollFor.innerText = `🎲 Gooi digitaal voor ${p.name}`;
        renderDiceValueButtons();
      } else {
        allow.style.display = 'inline-flex';
      }
      skip.style.display = 'inline-flex';
      skip.className = 'btn btn-ghost btn-small';
      skip.innerText = '⏭️ Beurt overslaan';
    }
    manual.style.display = 'inline-flex';
  } else if (state === 'rolling') {
    $('ref-next-player-title').innerText = `${p.name} gooit`;
    $('ref-board-sub').innerText = viaRef ? `Gooi voor ${p.name}...` : `${p.name} is aan het gooien op zijn telefoon...`;
    rollFor.style.display = 'inline-flex';
    rollFor.className = viaRef ? 'btn btn-green' : 'btn btn-ghost btn-small';
    rollFor.innerText = viaRef ? `🎲 Gooi digitaal voor ${p.name}` : `🎲 Gooi namens ${p.name} (lukt het niet?)`;
    renderDiceValueButtons();
  } else if (state === 'rolled') {
    $('ref-board-sub').innerText = `${p.name} gooide ${value}! Wachten tot de pion gezet wordt...`;
    rollFor.style.display = 'inline-flex';
    rollFor.className = viaRef ? 'btn btn-green' : 'btn btn-ghost btn-small';
    rollFor.innerText = `🏃 Zet ${value} stappen namens ${p.name}`;
  } else if (state === 'skipping') {
    $('ref-next-player-title').innerText = `🩼 ${p.name} is geschorst`;
    skip.style.display = 'inline-flex';
    if (viaRef) {
      $('ref-board-sub').innerText = `${p.name} speelt via jou: sla de beurt namens ${p.name} over.`;
      skip.className = 'btn btn-yellow';
      skip.innerText = `⏭️ Beurt overslaan namens ${p.name}`;
    } else {
      $('ref-board-sub').innerText = `Wachten tot ${p.name} op zijn telefoon de beurt overslaat...`;
      skip.className = 'btn btn-ghost btn-small';
      skip.innerText = `⏭️ Lukt het niet? Sla over namens ${p.name}`;
    }
  } else if (state === 'moving') {
    $('ref-board-sub').innerText = `De pion loopt ${value === 1 ? '1 stap' : value + ' stappen'}...`;
    offline.style.display = 'none';
  }
}

function renderDiceValueButtons() {
  const box = $('ref-dice-values');
  if (!box) return;
  box.style.display = 'flex';
  box.innerHTML = `
    <div class="ref-hint">Met een echte dobbelsteen gegooid? Tik de worp aan:</div>
    <div class="dice-value-row">${[1, 2, 3, 4, 5, 6].map(n => `<button class="btn btn-ghost btn-small" onclick="refRollForPlayer(${n})">${n}</button>`).join('')}</div>`;
}

function refAllowPlayerRoll() {
  $('ref-btn-allow-roll').disabled = true;
  clientSend({ type: 'REF_ALLOW_ROLL' });
}

function refConfirmSkipTurn() {
  const go = () => { $('ref-btn-skip-turn').disabled = true; clientSend({ type: 'REF_SKIP_TURN' }); };
  if (refBoardPlayer.skip > 0) { go(); return; }
  appConfirm(`Weet je zeker dat je de beurt van ${refBoardPlayer.name} wilt overslaan?`, go, { title: '⏭️ Beurt overslaan' });
}

function refRollForPlayer(value) {
  const btn = $('ref-btn-roll-for');
  btn.disabled = true;
  setTimeout(() => { btn.disabled = false; }, 2500);
  const box = $('ref-dice-values');
  if (box) box.style.display = 'none';
  clientSend({ type: 'REF_ROLL_FOR_PLAYER', value: value || 0 });
}

// --- Scheids: speciale vakjes ---
function refOpenSpecialOnTV(btn) {
  if (btn) btn.disabled = true;
  clientSend({ type: 'REF_OPEN_SPECIAL_OVERLAY' });
}

function refResolveSpecial(playerId, choice) {
  $('ref-spec-buttons').innerHTML = '<div class="ref-hint">⏳ Verwerken...</div>';
  clientSend({ type: 'REF_RESOLVE_SPECIAL', playerId, choice });
}

function refRpsChoose(pick) {
  if (refRpsPick) return;
  if (!clientSend({ type: 'REF_RPS_PICK', pick })) return;
  refRpsPick = pick;
  Object.keys(RPS_OPTIONS).forEach(k => {
    const b = $(`ref-rps-${k}`);
    if (b) { b.disabled = true; b.classList.toggle('selected', k === pick); }
  });
}

function refRpsForce(winner) {
  appConfirm(winner === 'player' ? 'Uitslag: de speler wint?' : 'Uitslag: de scheids wint?', () => clientSend({ type: 'REF_RPS_FORCE', winner }), { title: '✊✋✌️ Uitslag invoeren' });
}

// --- Scheids: vragen ---
function renderRefPreview(data) {
  showRefCard('ref-pre-question-card');
  $('ref-status-sub').innerText = data.freePlayMode ? 'Vrije Quizmodus' : 'Vraag klaarzetten';
  const prio = data.question ? ` • P${data.question.priority}` : '';
  $('ref-pre-cat').innerHTML = data.freePlayMode ? `${data.categoryName}${prio}` : `${data.categoryName} (Vak ${esc(data.tileNum)}${prio})`;
  let preTitle;
  if (data.freePlayMode) preTitle = 'Groepsvraag klaar!';
  else if (data.mode === 'kopduel' && data.kopduel) preTitle = `💥 Kopduel: ${data.kopduel.p1Name} vs ${data.kopduel.p2Name}`;
  else preTitle = `${data.playerName} staat op vak ${data.tileNum}`;
  $('ref-pre-title').innerText = preTitle;

  if (data.noQuestion) {
    setDisplay('ref-pre-box', 'none');
    setDisplay('ref-pre-noq', 'block');
    $('ref-pre-noq').innerText = '⚠️ Er is geen vraag meer over in deze categorie (of vragen.csv is niet goed geladen). Kies zelf een vraag, of sla de vraag over.';
    setDisplay('ref-btn-pre-show', 'none');
    $('ref-btn-pre-manual').innerText = '📚 Kies zelf een vraag';
    $('ref-btn-pre-manual').className = 'btn btn-yellow';
  } else {
    setDisplay('ref-pre-box', 'block');
    setDisplay('ref-pre-noq', 'none');
    $('ref-preview-q').innerText = data.question.q;
    $('ref-preview-a').innerText = data.question.a;
    const show = $('ref-btn-pre-show');
    show.style.display = 'inline-flex';
    show.disabled = false;
    $('ref-btn-pre-manual').innerText = '🔄 Andere vraag kiezen';
    $('ref-btn-pre-manual').className = 'btn btn-ghost btn-small';
  }
  setDisplay('ref-btn-pre-manual', 'inline-flex');
  setDisplay('ref-btn-pre-skip', 'inline-flex');
}

function refShowQuestion() {
  $('ref-btn-pre-show').disabled = true;
  clientSend({ type: 'REF_SHOW_QUESTION' });
}

function refSkipQuestion() {
  let msg = 'Deze vraag overslaan? De beurt gaat naar de volgende speler.';
  if (refFreePlay) msg = 'Deze vraag overslaan en terug naar de vraagkeuze?';
  else if (refRound && refRound.fromBoard) msg = 'Deze vraag overslaan en terug naar het bord?';
  appConfirm(msg, () => clientSend({ type: 'REF_SKIP_QUESTION' }), { title: '⏭️ Vraag overslaan' });
}

function refOpenQuestionCard(data) {
  const q = data.question;
  if (data.mode === 'kopduel') {
    showRefCard('ref-kopduel-card');
    $('ref-kd-text').innerText = q.q;
    $('ref-kd-secret-ans').innerText = q.a;
    setDisplay('ref-kd-to-board', 'none');
    setDisplay('ref-btn-kd-manual', 'inline-flex');
    updateRefMediaControls('ref-kopduel-card', q.type);
    renderRefKopduelAnswers();
    return;
  }

  showRefCard('ref-judge-card');
  const names = (data.targetIds || []).map(refPlayerName);
  let label = `${catLabel(q.cat)} • `;
  if (data.mode === 'free') label += '👥 Groepsvraag';
  else if (data.mode === 'manual') label += `🎯 Voor: ${esc(names.join(', '))}`;
  else label += q.group ? '👥 Groepsvraag' : `Voor: ${esc(names.join(', '))}`;
  $('ref-q-active-cat').innerHTML = label;
  $('ref-q-text').innerText = q.q;
  $('ref-q-secret-ans').innerText = q.a;
  setDisplay('ref-btn-show-result', 'none');
  setDisplay('ref-var-info', 'none');
  const back = $('ref-btn-back-to-board');
  back.style.display = 'none';
  if (data.mode === 'free') back.innerText = '📚 Kies Volgende Vraag';
  else if (data.mode === 'manual' && data.fromBoard) back.innerText = '🏟️ Terug naar Bord (zelfde speler gooit)';
  else back.innerText = '🏟️ Naar Bord (volgende speler)';
  setDisplay('ref-btn-judge-manual', 'inline-flex');
  setDisplay('ref-btn-judge-skip', 'inline-flex');
  updateRefMediaControls('ref-judge-card', q.type);
  renderRefAnswers();
}

function renderRefAnswers() {
  const list = $('ref-answers-list');
  if (!list) return;
  const ids = refTargetIds.slice();
  Object.keys(refVerdicts).forEach(id => { if (!ids.includes(id)) ids.push(id); });

  list.innerHTML = ids.map(pId => {
    const p = PLAYERS.find(x => x.id === pId);
    if (!p) return '';
    const ans = refAnswers[pId];
    const v = refVerdicts[pId];
    const offline = p.manual ? ' <span class="manual-pill">🖐️ mondeling</span>' : (p.online === false ? ' <span class="offline-pill">📵 offline</span>' : '');
    const ansHtml = ans !== undefined ? `"${esc(ans)}"` : `<span style="opacity:0.6;">${p.manual ? '🗣️ laat hardop zeggen' : '⏳ nog geen antwoord'}</span>`;
    const verdictHtml = v ? (v.correct ? '✅ GOED' : '❌ FOUT') : '';
    const buttons = refResultShown ? '' : `
      <div style="display:flex; gap:6px; margin-top:6px;">
        <button class="btn btn-green btn-small" style="flex:1;" onclick="refMarkAnswer('${pId}', true)">✅ Goed</button>
        <button class="btn btn-red btn-small" style="flex:1;" onclick="refMarkAnswer('${pId}', false)">❌ Fout</button>
      </div>`;
    return `
      <div class="ref-ans-row" style="border-left-color:${p.color};">
        <div class="ref-ans-top">
          <span><b>${esc(p.name)}</b>${offline}: ${ansHtml}</span>
          <span style="font-size:0.78rem; font-weight:900;">${verdictHtml}</span>
        </div>
        ${buttons}
      </div>`;
  }).join('') || '<div style="opacity:0.6;">Geen spelers voor deze vraag.</div>';

  const answered = ids.filter(id => refAnswers[id] !== undefined).length;
  const judged = Object.keys(refVerdicts).length;
  const hint = $('ref-judge-hint');
  if (hint) {
    hint.innerText = refResultShown
      ? 'Uitslag staat op de TV.'
      : `${answered}/${ids.length} antwoorden binnen • ${judged} beoordeeld. Geen antwoord (bijv. geen verbinding)? Laat het hardop zeggen en beoordeel het hier.`;
  }
  if (!refResultShown) setDisplay('ref-btn-show-result', judged > 0 ? 'inline-flex' : 'none');
}

function refMarkAnswer(pId, isCorrect) {
  if (refResultShown) return;
  if (!clientSend({ type: 'REF_MARK_ANSWER', playerId: pId, correct: isCorrect })) return;
  refVerdicts[pId] = { ans: refAnswers[pId] !== undefined ? refAnswers[pId] : '🗣️ (mondeling)', correct: isCorrect };
  renderRefAnswers();
}

function refShowResult() {
  const ids = refTargetIds.filter(id => PLAYERS.some(p => p.id === id));
  const notJudged = ids.filter(id => !refVerdicts[id]);
  const go = () => {
    $('ref-btn-show-result').style.display = 'none';
    clientSend({ type: 'REF_SHOW_RESULT' });
  };
  if (notJudged.length) {
    appConfirm(`${notJudged.map(refPlayerName).join(', ')} is nog niet beoordeeld en komt niet in de uitslag. Toch tonen?`, go, { title: '📢 Uitslag tonen' });
    return;
  }
  go();
}

function refBackToBoard() {
  const btn = $('ref-btn-back-to-board');
  btn.disabled = true;
  clientSend({ type: 'REF_ADVANCE_TURN_TO_BOARD' });
}

function renderRefKopduelAnswers() {
  const kd = refKopduel;
  if (!kd) return;
  $('ref-kd-answers').innerHTML = [kd.p1Id, kd.p2Id].map(pid => {
    const p = PLAYERS.find(x => x.id === pid);
    const ans = refAnswers[pid];
    const offline = p && p.manual ? ' <span class="manual-pill">🖐️</span>' : (p && p.online === false ? ' <span class="offline-pill">📵</span>' : '');
    return `
      <div class="ref-row" style="border-left-color:${p ? p.color : '#fff'};">
        <span style="font-weight:800;">${esc(p ? p.name : '?')}${offline}:</span>
        <span style="color:var(--gold); font-weight:900;">${ans !== undefined ? `"${esc(ans)}"` : '⏳ Aan het typen...'}</span>
      </div>`;
  }).join('');

  if (refResultShown) return;
  const both = refAnswers[kd.p1Id] !== undefined && refAnswers[kd.p2Id] !== undefined;
  $('ref-kd-actions').innerHTML = `
    ${both ? '' : '<div class="ref-hint">⚠️ Nog niet alle antwoorden binnen. Je kunt ook nu al beslissen (bijv. als iemand het hardop zegt).</div>'}
    <div class="ref-hint">Alleen ${esc(kd.p1Name)} (gooier) verschuift, ${esc(kd.p2Name)} blijft staan. De verliezer neemt een shotje 🥃.</div>
    <div style="display:grid; grid-template-columns: 1fr 1fr; gap:6px;">
      <button class="btn btn-green btn-small" onclick="refPickKopduelWinner('${kd.p1Id}')">🏆 ${esc(kd.p1Name)} wint (${esc(kd.p1Name)} +1 vak)</button>
      <button class="btn btn-green btn-small" onclick="refPickKopduelWinner('${kd.p2Id}')">🏆 ${esc(kd.p2Name)} wint (${esc(kd.p1Name)} -1 vak)</button>
    </div>
    <button class="btn btn-red btn-small" onclick="refPickKopduelTie()">🍻 Gelijkspel (scheids atje + nieuwe vraag)</button>
  `;
}

function refPickKopduelWinner(winnerId) {
  if (!clientSend({ type: 'REF_KOPDUEL_VERDICT', outcome: 'WIN', winnerId })) return;
  $('ref-kd-actions').innerHTML = '<div class="ref-hint">⏳ Uitslag wordt getoond...</div>';
}

function refPickKopduelTie() {
  if (!clientSend({ type: 'REF_KOPDUEL_VERDICT', outcome: 'TIE' })) return;
  $('ref-kd-actions').innerHTML = '<div class="ref-hint">⏳ Gelijkspel wordt op de TV getoond...</div>';
}

function refContinueAfterKopduel() {
  const btn = $('ref-kd-to-board');
  btn.disabled = true;
  clientSend({ type: 'REF_CONTINUE_AFTER_KOPDUEL' });
}

// --- Scheids: VAR ---
function renderRefVarBox() {
  ['ref-var-info', 'ref-kd-var-info'].forEach(id => {
    const el = $(id);
    if (!el) return;
    if (refVarWindow.open && refResultShown) {
      el.style.display = 'flex';
      el.innerHTML = `
        <div>📺 VAR kan nog worden ingezet. Wacht even voordat je verder gaat.</div>
        <div class="ref-hint" style="color:#fef9c3;">Speler zonder (werkende) telefoon? Zet de VAR namens hem in:</div>
        <div class="var-for-grid">${refVarWindow.eligible.map(pid => `<button class="btn btn-ghost btn-small" onclick="refVarForPlayer('${pid}')">📺 ${esc(refPlayerName(pid))}</button>`).join('')}</div>`;
    } else {
      el.style.display = 'none';
      el.innerHTML = '';
    }
  });
}

function refVarForPlayer(playerId) {
  appConfirm(`VAR inzetten namens ${refPlayerName(playerId)}? Het juiste antwoord van deze vraag wordt dan gecheckt.`,
    () => clientSend({ type: 'REF_VAR_FOR_PLAYER', playerId }),
    { title: '📺 VAR namens speler', yes: '📺 VAR inzetten', yesCls: 'btn-yellow' });
}

function renderRefVarPrompt() {
  const d = refVarPrompt;
  if (!d) return;
  const q = d.question || {};
  const name = d.playerName;
  showRefCard('ref-special-card');
  $('ref-spec-badge').innerText = '📺 VAR CHECK';
  $('ref-spec-title').innerText = `${name} zet de VAR in!`;
  $('ref-spec-desc').innerHTML =
    `<b>Vraag:</b> ${esc(q.q || '-')}<br><b>Antwoord in de lijst:</b> ${esc(q.a || '-')}<br><br>${esc(name)} betwijfelt dit antwoord. Zoek het op en beslis.`;

  let editHtml = '';
  if (d.kopduel) {
    const kd = d.kopduel;
    editHtml = [kd.p1Id, kd.p2Id].map(id => {
      const ans = d.kdAnswers && d.kdAnswers[id] !== undefined && d.kdAnswers[id] !== null ? d.kdAnswers[id] : '-';
      return `<button class="btn btn-small ${refVarEdit.kdWinnerId === id ? 'btn-green' : 'btn-ghost'}" style="width:100%; text-transform:none;" onclick="refVarSetWinner('${id}')">🏆 ${esc(d.names[id] || '?')} wint (gokte "${esc(ans)}")</button>`;
    }).join('');
  } else {
    const ids = Object.keys(d.verdicts || {}).filter(id => !d.verdicts[id].skipped);
    editHtml = ids.map(id => {
      const ok = !!refVarEdit.verdicts[id];
      return `
        <div class="ref-ans-row">
          <div class="ref-ans-top"><span><b>${esc(d.names[id] || '?')}</b>: "${esc(d.verdicts[id].ans)}"</span></div>
          <div style="display:flex; gap:6px; margin-top:6px;">
            <button class="btn btn-small ${ok ? 'btn-green' : 'btn-ghost'}" style="flex:1;" onclick="refVarSetVerdict('${id}', true)">✅ Goed</button>
            <button class="btn btn-small ${!ok ? 'btn-red' : 'btn-ghost'}" style="flex:1;" onclick="refVarSetVerdict('${id}', false)">❌ Fout</button>
          </div>
        </div>`;
    }).join('') || '<div class="ref-hint">Geen beoordeelde antwoorden.</div>';
  }

  $('ref-spec-buttons').innerHTML = `
    <div class="var-edit-box">
      <div class="ref-hint"><b>Heeft ${esc(name)} gelijk?</b> Vul dan het echte antwoord in en zet de uitslag goed. Daarna op DOELPUNT tikken.</div>
      <input type="text" id="ref-var-new-ans" class="m-input" maxlength="140" placeholder="Echte antwoord (optioneel)" value="${esc(refVarEdit.newAnswer)}" oninput="refVarEdit.newAnswer = this.value">
      ${editHtml}
    </div>
    <button class="btn btn-green" onclick="refSendVarDecision('GOAL')">⚽ DOELPUNT: ${esc(name)} heeft gelijk (scheids atje)</button>
    <button class="btn btn-red" onclick="refSendVarDecision('OFFSIDE')">🚩 BUITENSPEL: antwoord klopt (${esc(name)} shotje & VAR kwijt)</button>
  `;
}

function refVarSetVerdict(id, correct) {
  refVarEdit.verdicts[id] = !!correct;
  renderRefVarPrompt();
}

function refVarSetWinner(id) {
  refVarEdit.kdWinnerId = id;
  renderRefVarPrompt();
}

function refSendVarDecision(decision) {
  if (!refVarPrompt) return;
  const msg = { type: 'REF_VAR_DECISION', playerId: refVarPrompt.playerId, decision };
  if (decision === 'GOAL') {
    msg.verdicts = refVarEdit.verdicts;
    msg.kdWinnerId = refVarEdit.kdWinnerId;
    msg.newAnswer = refVarEdit.newAnswer;
  }
  if (!clientSend(msg)) return;
  refVarPrompt = null;
  $('ref-spec-buttons').innerHTML = '<div class="ref-hint">⏳ VAR-beslissing wordt op de TV getoond...</div>';
}

// Balk onderaan bij de scheids: alles wat op de TV staat en door hem weggehaald moet worden
function renderRefNoticeBar() {
  const bar = $('ref-notice-bar');
  if (!bar) return;
  const rows = [];
  if (refNotices.card) {
    const c = refNotices.card;
    rows.push(`
      <div class="ref-notice-row">
        <span>${c.cardType === 'rood' ? '🟥' : '🟨'} Kaart voor ${esc(c.playerName)} staat in beeld</span>
        <button class="btn btn-green btn-small" onclick="refDismissCard()">✅ Weghalen</button>
      </div>`);
  }
  if (refNotices.bounce) {
    const b = refNotices.bounce;
    rows.push(`
      <div class="ref-notice-row">
        <span>↩️ ${esc(b.playerName)} kaatst terug: ${b.steps === 1 ? '1 slok' : b.steps + ' slokken'} 🍺</span>
        <button class="btn btn-green btn-small" onclick="refDismissBounce()">✅ Weghalen</button>
      </div>`);
  }
  bar.innerHTML = rows.join('');
  bar.style.display = rows.length ? 'flex' : 'none';
}

function refDismissCard() {
  clientSend({ type: 'REF_DISMISS_CARD' });
}

function refDismissBounce() {
  clientSend({ type: 'REF_DISMISS_BOUNCE' });
}

function refDismissVar(btn) {
  if (!clientSend({ type: 'REF_DISMISS_VAR' })) return;
  if (btn) btn.disabled = true;
}

function refStartFreePlay() {
  clientSend({ type: 'REF_START_FREE_PLAY' });
}

function updateRefMediaControls(cardId, mediaType) {
  const card = $(cardId);
  if (!card) return;
  const ctrlId = `${cardId}-media-ctrl`;
  let box = $(ctrlId);
  if (!box) {
    box = document.createElement('div');
    box.id = ctrlId;
    box.style.gap = '6px';
    card.insertBefore(box, card.children[2] || null);
  }
  if (mediaType === 'audio' || mediaType === 'video') {
    box.style.display = 'flex';
    box.innerHTML = `
      <button class="btn btn-green btn-small" style="flex:1;" onclick="refControlMedia('PLAY')">▶️ Play</button>
      <button class="btn btn-yellow btn-small" style="flex:1;" onclick="refControlMedia('PAUSE')">⏸️ Pauze</button>
      <button class="btn btn-blue btn-small" style="flex:1;" onclick="refControlMedia('RESTART')">🔄 Opnieuw</button>
    `;
  } else {
    box.style.display = 'none';
    box.innerHTML = '';
  }
}

function refControlMedia(action) {
  clientSend({ type: 'REF_MEDIA_CONTROL', action });
}

// --- Scheids: zelf een vraag kiezen (tijdens het spel én in de vrije quizmodus) ---
function refOpenManualPicker() {
  openPicker('manual');
}

function openPicker(mode) {
  const returnCard = mode === 'free' ? '' : refCurrentCard;
  const kopduel = mode === 'manual' && refMode === 'kopduel' && !!refKopduel && ['ref-pre-question-card', 'ref-kopduel-card'].includes(returnCard);
  let targets = [];
  if (mode === 'manual' && !kopduel) {
    if (returnCard === 'ref-board-card' && refBoardPlayer.id) targets = [refBoardPlayer.id];
    else if (refTargetIds.length) targets = refTargetIds.slice();
    else if (refBoardPlayer.id) targets = [refBoardPlayer.id];
  }
  picker = { mode, step: 'cats', catId: '', item: null, targets, returnCard, kopduel, random: '' };
  showRefCard('ref-picker-card');
  renderPicker();
  clientSend({ type: 'REF_REQUEST_CATALOG' });
}

function renderPicker() {
  const title = $('ref-picker-title');
  const body = $('ref-picker-body');
  const cancelBtn = picker.mode === 'manual'
    ? '<button class="btn btn-ghost btn-small" style="width:100%;" onclick="refPickerCancel()">✖️ Annuleren</button>'
    : '';

  if (picker.step === 'cats') {
    title.innerHTML = picker.mode === 'free' ? '📚 Kies een categorie' : (picker.kopduel ? '💥 Andere kopduelvraag kiezen' : '📚 Vraag kiezen');
    if (!refCatalog) {
      body.innerHTML = cancelBtn + '<div class="ref-hint">⏳ Vragenlijst ophalen...</div>';
      return;
    }
    const ids = picker.kopduel ? ['kopduel', ...CATEGORY_IDS] : ALL_POOL_IDS;
    const randomLabel = picker.kopduel ? '🎲 Willekeurige kopduelvraag' : '🎲 Volledig willekeurige vraag';
    const randomBtn = `<button class="btn btn-yellow" style="width:100%;" onclick="refPickerRandom('')">${randomLabel}</button>
      <div class="ref-hint" style="text-align:center;">of kies zelf een categorie:</div>`;
    body.innerHTML = cancelBtn + randomBtn + ids.map(id => {
      const left = refCounts[id] || 0;
      return `
        <button class="btn btn-blue" style="width:100%; justify-content:space-between;" ${left === 0 ? 'disabled' : ''} onclick="refPickerOpenCat('${id}')">
          <span>${catLabel(id)}</span>
          <span class="count-pill">Nog ${left}</span>
        </button>`;
    }).join('');
    return;
  }

  if (picker.step === 'questions') {
    title.innerHTML = `${catLabel(picker.catId)} — Kies een vraag`;
    const items = (refCatalog && refCatalog[picker.catId]) || [];
    const back = '<button class="btn btn-purple btn-small" style="width:100%;" onclick="refPickerBack()">⬅️ Terug naar categorieën</button>'
      + (items.length ? `<button class="btn btn-yellow btn-small" style="width:100%;" onclick="refPickerRandom('${picker.catId}')">🎲 Willekeurig uit deze categorie</button>` : '');
    body.innerHTML = back + (items.length ? items.map((item, idx) => `
      <div class="free-q-pick-item" onclick="refPickerChooseQ(${idx})">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
          <span class="prio-badge prio-${item.priority === 1 ? 1 : 2}">PRIORITEIT ${item.priority}</span>
          <span style="font-size:0.72rem; color:var(--gold); font-weight:800;">${item.type && item.type !== 'tekst' ? mediaIcon(item.type) + ' ' : ''}Tik om te kiezen ▶</span>
        </div>
        <div style="font-weight:800; font-size:0.84rem; line-height:1.25;">${esc(item.q)}</div>
        <div style="font-size:0.78rem; color:#4ade80; margin-top:4px;"><b>Antwoord:</b> ${esc(item.a)}</div>
      </div>
    `).join('') : '<div class="ref-hint">Geen vragen meer in deze categorie.</div>');
    return;
  }

  if (picker.step === 'targets') {
    title.innerHTML = '🎯 Voor wie is deze vraag?';
    const item = picker.item;
    const rows = PLAYERS.map(p => `
      <label class="pick-target" style="border-left-color:${p.color};">
        <input type="checkbox" ${picker.targets.includes(p.id) ? 'checked' : ''} onchange="refPickerToggleTarget('${p.id}', this.checked)">
        <span style="font-weight:800;">${esc(p.name)}</span>
        <span style="margin-left:auto; font-size:0.72rem; opacity:0.8;">Vak ${p.pos} ${p.manual ? '🖐️' : (p.online ? '' : '📵')}</span>
      </label>
    `).join('');
    const again = picker.random
      ? `<button class="btn btn-yellow btn-small" style="width:100%;" onclick="refPickerRandom('${picker.random === 'all' ? '' : picker.random}')">🎲 Andere willekeurige vraag</button>`
      : '';
    body.innerHTML = `
      <button class="btn btn-purple btn-small" style="width:100%;" onclick="refPickerBackToQuestions()">⬅️ Zelf een vraag kiezen</button>
      ${again}
      <div style="font-size:0.75rem; color:var(--gold); font-weight:800;">${catLabel(picker.catId)}</div>
      <div class="secret-ans-box" style="font-size:0.82rem;">
        <div>${esc(item.q)}</div>
        <div style="margin-top:4px; color:#fff;">Antwoord: ${esc(item.a)}</div>
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;">
        <button class="btn btn-ghost btn-small" onclick="refPickerSetAll(true)">👥 Iedereen</button>
        <button class="btn btn-ghost btn-small" onclick="refPickerSetAll(false)">Niemand</button>
      </div>
      ${rows}
      <button class="btn btn-green" id="ref-picker-play" style="width:100%;" ${picker.targets.length ? '' : 'disabled'} onclick="refPickerSend()">▶️ Speel deze vraag (${picker.targets.length})</button>
    `;
    return;
  }

  if (picker.step === 'sending') {
    body.innerHTML = '<div class="ref-hint">⏳ Vraag wordt gestart...</div>';
  }
}

function mediaIcon(type) {
  return type === 'foto' ? '📸' : type === 'video' ? '🎬' : type === 'audio' ? '🔊' : '';
}

function refPickerCancel() {
  showRefCard(picker.returnCard || 'ref-board-card');
}

function refPickerOpenCat(catId) {
  picker.catId = catId;
  picker.step = 'questions';
  renderPicker();
}

function refPickerBack() {
  picker.step = 'cats';
  renderPicker();
}

function refPickerBackToQuestions() {
  picker.step = 'questions';
  renderPicker();
}

function refPickerChooseQ(idx) {
  const items = (refCatalog && refCatalog[picker.catId]) || [];
  const item = items[idx];
  if (!item) return;
  picker.item = item;
  picker.random = '';
  if (picker.mode === 'free' || picker.kopduel) {
    refPickerSend();
  } else {
    picker.step = 'targets';
    renderPicker();
  }
}

// Willekeurige vraag (prioriteit 1 eerst, net als op het bord)
function pickRandomFromCatalog(catIds) {
  const pool = [];
  catIds.forEach(id => ((refCatalog && refCatalog[id]) || []).forEach(item => pool.push({ catId: id, item })));
  if (!pool.length) return null;
  const prio1 = pool.filter(x => x.item.priority === 1);
  const candidates = prio1.length ? prio1 : pool;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function refPickerRandom(catId) {
  if (!refCatalog) { showToast('De vragenlijst wordt nog opgehaald...'); return; }
  let pick;
  if (catId) pick = pickRandomFromCatalog([catId]);
  else if (picker.kopduel) pick = pickRandomFromCatalog(['kopduel']) || pickRandomFromCatalog(CATEGORY_IDS);
  else if (picker.mode === 'free') pick = pickRandomFromCatalog(ALL_POOL_IDS);
  else pick = pickRandomFromCatalog(CATEGORY_IDS);
  if (!pick) { showToast('Er zijn geen vragen meer over.'); return; }
  picker.catId = pick.catId;
  picker.item = pick.item;
  picker.random = catId || 'all';
  if (picker.mode === 'free' || picker.kopduel) {
    refPickerSend();
  } else {
    picker.step = 'targets';
    renderPicker();
  }
}

function refPickerToggleTarget(id, checked) {
  if (checked && !picker.targets.includes(id)) picker.targets.push(id);
  if (!checked) picker.targets = picker.targets.filter(x => x !== id);
  const btn = $('ref-picker-play');
  if (btn) {
    btn.disabled = picker.targets.length === 0;
    btn.innerText = `▶️ Speel deze vraag (${picker.targets.length})`;
  }
}

function refPickerSetAll(all) {
  picker.targets = all ? PLAYERS.map(p => p.id) : [];
  renderPicker();
}

function refPickerSend() {
  if (!picker.item) return;
  const ok = clientSend({ type: 'REF_PICK_MANUAL_QUESTION', catId: picker.catId, idKey: picker.item.idKey, targetIds: picker.targets });
  if (!ok) return;
  picker.step = 'sending';
  renderPicker();
  // De catalogus is na het kiezen verouderd; bij de volgende keer opnieuw ophalen.
  if (refCatalog && refCatalog[picker.catId]) {
    refCatalog[picker.catId] = refCatalog[picker.catId].filter(x => x.idKey !== picker.item.idKey);
    refCounts[picker.catId] = Math.max(0, (refCounts[picker.catId] || 1) - 1);
  }
}

// --- Scheids: spelers & kaarten (kaarten met verplichte reden, spelers toevoegen/beheren) ---
function toggleRefPenaltyModal() {
  const modal = $('ref-penalty-modal');
  if (isVisible('ref-penalty-modal')) {
    modal.style.display = 'none';
    return;
  }
  openPlayerAdmin('list');
}

function openPlayerAdmin(step, playerId) {
  penalty = { step: step || 'list', playerId: playerId || '', cardType: '', reason: '', custom: '' };
  renderPenaltyModal();
  setDisplay('ref-penalty-modal', 'flex');
}

function renderPenaltyModal() {
  const box = $('ref-penalty-content');
  if (!box) return;

  if (penalty.step === 'list') {
    box.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <h4 style="color:var(--gold);">👥 Spelers & kaarten</h4>
        <button class="btn btn-blue btn-small" onclick="toggleRefPenaltyModal()">Sluit</button>
      </div>
      ${refGameStarted ? '<p class="ref-hint">Geel = 5 slokken | 2e geel = 1 beurt + atje | Rood = 2 beurten + atje</p>' : ''}
      <button class="btn btn-green btn-small" style="width:100%;" onclick="openPlayerAdmin('add')">➕ Speler zonder telefoon toevoegen</button>
      <div class="scroll-box" style="max-height:60dvh;">
        ${PLAYERS.map(p => `
          <div class="ref-row" style="border-left-color:${p.color};">
            <span style="font-weight:800; font-size:0.85rem;">
              ${playerStatusHtml(p)}
              ${esc(p.name)} (Vak ${p.pos})${p.yellowCards > 0 ? ' 🟨' : ''}${p.skipTurns > 0 ? ' 🩼' + p.skipTurns : ''}${p.varLeft ? '' : ' <span class="var-pill-off">VAR</span>'}
            </span>
            <div style="display:flex; gap:4px;">
              ${refGameStarted ? `
              <button class="btn btn-yellow btn-small" onclick="refPenaltyChoose('${p.id}', 'geel')">🟨</button>
              <button class="btn btn-red btn-small" onclick="refPenaltyChoose('${p.id}', 'rood')">🟥</button>` : ''}
              <button class="btn btn-purple btn-small" onclick="openPlayerAdmin('manage', '${p.id}')">⚙️</button>
            </div>
          </div>
        `).join('') || '<div class="ref-hint">Nog geen spelers.</div>'}
      </div>
    `;
    return;
  }

  if (penalty.step === 'add') {
    box.innerHTML = `
      <h4 style="color:var(--gold);">➕ Speler zonder telefoon</h4>
      <p class="ref-hint">Voor iemand die niet op zijn telefoon kan meespelen. Jij gooit voor deze speler (digitaal of met een echte dobbelsteen), hij zegt zijn antwoorden hardop en jij beoordeelt ze.</p>
      <input type="text" id="ref-add-name" class="m-input" maxlength="12" placeholder="Naam van de speler...">
      <button class="btn btn-green" style="width:100%;" onclick="refAddPlayerConfirm()">✅ Toevoegen</button>
      <button class="btn btn-ghost btn-small" style="width:100%;" onclick="refPenaltyBack()">⬅️ Terug</button>
    `;
    setTimeout(() => { const i = $('ref-add-name'); if (i) i.focus(); }, 50);
    return;
  }

  const p = PLAYERS.find(x => x.id === penalty.playerId);
  if (!p) { penalty.step = 'list'; renderPenaltyModal(); return; }

  if (penalty.step === 'manage') {
    const isPhonePlayer = String(p.id).startsWith('p_');
    const statusText = p.manual
      ? '🖐️ Speelt via de scheids'
      : (p.online ? '📱 Speelt op eigen telefoon (verbonden)' : '📵 Eigen telefoon, maar geen verbinding');
    let manualBtn = '';
    if (!p.manual) manualBtn = `<button class="btn btn-blue btn-small" style="width:100%;" onclick="refSetManual('${p.id}', true)">🖐️ Ik speel voor ${esc(p.name)} (telefoon werkt niet)</button>`;
    else if (isPhonePlayer) manualBtn = `<button class="btn btn-blue btn-small" style="width:100%;" onclick="refSetManual('${p.id}', false)">📱 ${esc(p.name)} speelt weer zelf op de telefoon</button>`;
    box.innerHTML = `
      <div style="display:flex; align-items:center; gap:10px;">
        ${refSelfies[p.id] ? `<img src="${esc(refSelfies[p.id])}" class="ref-avatar" style="width:40px;height:40px;">` : ''}
        <div>
          <div style="font-weight:900; font-size:1.05rem; color:${p.color};">${esc(p.name)}</div>
          <div class="ref-hint">${statusText} • Vak ${p.pos}</div>
        </div>
      </div>
      ${manualBtn}
      ${refGameStarted ? `
      <div class="admin-block">
        <div style="font-weight:800; font-size:0.82rem;">📍 Pion verzetten (correctie)</div>
        <div class="ref-hint">Alleen als het bord open staat en niemand aan het gooien is.</div>
        <div style="display:flex; gap:6px;">
          <input type="number" id="ref-set-pos" class="m-input" min="1" max="62" inputmode="numeric" value="${p.pos}" style="flex:1;">
          <button class="btn btn-yellow btn-small" onclick="refSetPosition('${p.id}')">Zet</button>
        </div>
      </div>` : ''}
      ${p.skipTurns > 0 ? `<button class="btn btn-ghost btn-small" style="width:100%;" onclick="refResetSkip('${p.id}')">🩼 Schorsing wissen (nog ${p.skipTurns})</button>` : ''}
      ${!p.varLeft ? `<button class="btn btn-ghost btn-small" style="width:100%;" onclick="refGiveVarBack('${p.id}')">📺 VAR teruggeven</button>` : ''}
      <button class="btn btn-red btn-small" style="width:100%;" onclick="refKickPlayer('${p.id}')">❌ Verwijderen uit het spel</button>
      <button class="btn btn-ghost btn-small" style="width:100%;" onclick="refPenaltyBack()">⬅️ Terug</button>
    `;
    return;
  }

  // Kaart geven: reden kiezen
  const isYellow = penalty.cardType === 'geel';
  const secondYellow = isYellow && p.yellowCards >= 1;
  box.innerHTML = `
    <div style="display:flex; align-items:center; gap:12px;">
      <div class="mini-card ${isYellow ? 'mini-geel' : 'mini-rood'}"></div>
      <div>
        <div style="font-weight:900; font-size:1.05rem;">${isYellow ? 'Gele kaart' : 'Rode kaart'} voor ${esc(p.name)}</div>
        <div class="ref-hint">${secondYellow ? '⚠️ Al geel gehad: 2e geel = rood (1 beurt + atje)' : (isYellow ? '5 slokken' : '2 beurten geschorst + atje')}</div>
      </div>
    </div>
    <div style="font-weight:800; font-size:0.85rem;">Waarom? (verplicht)</div>
    <div class="reason-grid">
      ${CARD_REASONS.map((r, i) => `<button class="reason-chip ${penalty.reason === r ? 'selected' : ''}" id="reason-chip-${i}" onclick="refPenaltySelectReason(${i})">${esc(r)}</button>`).join('')}
    </div>
    <input type="text" id="ref-penalty-custom" class="m-input" maxlength="80" placeholder="Of typ zelf een reden..." value="${esc(penalty.custom)}" oninput="refPenaltyCustomInput(this.value)">
    <button class="btn ${isYellow ? 'btn-yellow' : 'btn-red'}" id="ref-penalty-confirm" style="width:100%;" ${penaltyReason() ? '' : 'disabled'} onclick="refPenaltyConfirm()">${isYellow ? '🟨 Geef gele kaart' : '🟥 Geef rode kaart'}</button>
    <button class="btn btn-ghost btn-small" style="width:100%;" onclick="refPenaltyBack()">⬅️ Terug</button>
  `;
}

function penaltyReason() {
  return (penalty.custom || '').trim() || penalty.reason;
}

function refPenaltyChoose(playerId, cardType) {
  penalty = { step: 'reason', playerId, cardType, reason: '', custom: '' };
  renderPenaltyModal();
}

function refPenaltySelectReason(i) {
  penalty.reason = CARD_REASONS[i];
  penalty.custom = '';
  renderPenaltyModal();
}

function refPenaltyCustomInput(value) {
  penalty.custom = value;
  if (value.trim()) penalty.reason = '';
  CARD_REASONS.forEach((r, i) => {
    const chip = $(`reason-chip-${i}`);
    if (chip) chip.classList.toggle('selected', penalty.reason === r);
  });
  const btn = $('ref-penalty-confirm');
  if (btn) btn.disabled = !penaltyReason();
}

function refPenaltyBack() {
  penalty = { step: 'list', playerId: '', cardType: '', reason: '', custom: '' };
  renderPenaltyModal();
}

function refPenaltyConfirm() {
  const reason = penaltyReason();
  if (!reason) { showToast('Kies of typ eerst een reden.'); return; }
  if (!clientSend({ type: 'REF_GIVE_CARD', playerId: penalty.playerId, cardType: penalty.cardType, reason })) return;
  showToast(`${penalty.cardType === 'geel' ? '🟨' : '🟥'} Kaart gegeven aan ${refPlayerName(penalty.playerId)}: ${reason}`);
  setDisplay('ref-penalty-modal', 'none');
}

function refAddPlayerConfirm() {
  const input = $('ref-add-name');
  const name = input ? input.value.trim() : '';
  if (!name) { showToast('Vul eerst een naam in.'); return; }
  if (PLAYERS.some(p => p.name.toLowerCase() === cleanName(name).toLowerCase())) { showToast(`Er is al een speler met de naam ${cleanName(name)}.`); return; }
  if (!clientSend({ type: 'REF_ADD_PLAYER', name })) return;
  refPenaltyBack();
}

function refSetManual(playerId, manual) {
  clientSend({ type: 'REF_SET_MANUAL', playerId, manual });
  refPenaltyBack();
}

function refSetPosition(playerId) {
  const input = $('ref-set-pos');
  const pos = parseInt(input ? input.value : '', 10);
  if (!(pos >= 1 && pos <= 62)) { showToast('Kies een vak tussen 1 en 62.'); return; }
  appConfirm(`${refPlayerName(playerId)} naar vak ${pos} verzetten?`, () => {
    clientSend({ type: 'REF_SET_POSITION', playerId, pos });
    setDisplay('ref-penalty-modal', 'none');
  }, { title: '📍 Pion verzetten' });
}

function refResetSkip(playerId) {
  appConfirm(`De schorsing van ${refPlayerName(playerId)} wissen?`, () => {
    clientSend({ type: 'REF_RESET_SKIP', playerId });
    refPenaltyBack();
  }, { title: '🩼 Schorsing wissen' });
}

function refGiveVarBack(playerId) {
  appConfirm(`${refPlayerName(playerId)} zijn VAR teruggeven?`, () => {
    clientSend({ type: 'REF_GIVE_VAR_BACK', playerId });
    refPenaltyBack();
  }, { title: '📺 VAR teruggeven' });
}

// ---------------------------------------------------------------------
// 10. START
// ---------------------------------------------------------------------
renderResumeOptions();