const views = [...document.querySelectorAll('.view')];
const navItems = [...document.querySelectorAll('[data-view]')];

// Google Sheets 이벤트 수집 API. 비어 있으면 로컬 게임만 동작합니다.
const SHEET_ENDPOINT = 'https://script.google.com/macros/s/AKfycbznaol2jGzTOW0zo-2UUMezJOAGh7gPttverR5NrT75F4JBSA_gPHHUpkTAY4S_CGMZ/exec';
const VISITOR_ID_KEY = 'return-earth-visitor-id';
const createId = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
};
function getVisitorId() {
  try {
    let id = localStorage.getItem(VISITOR_ID_KEY);
    if (!id) { id = createId(); localStorage.setItem(VISITOR_ID_KEY, id); }
    return id;
  } catch { return createId(); }
}
const visitorId = getVisitorId();
const sessionId = createId();
function trackEvent(eventType, data = {}) {
  if (!SHEET_ENDPOINT) return;
  const payload = {
    event_type: eventType,
    visitor_id: visitorId,
    session_id: sessionId,
    referrer: document.referrer || '',
    ...data
  };
  fetch(SHEET_ENDPOINT, {
    method: 'POST',
    mode: 'no-cors',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
    keepalive: true
  }).catch(() => {});
}
trackEvent('enter');

function showView(name) {
  views.forEach((view) => view.classList.toggle('active', view.id === `view-${name}`));
  document.querySelectorAll('.mobile-nav-link').forEach((item) => item.classList.toggle('active', item.dataset.view === name));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

navItems.forEach((item) => item.addEventListener('click', () => showView(item.dataset.view)));

const CATCH_CONFIG = {
  sticks: 5,
  fallMs: [820, 760, 700, 640, 580],
  delayMs: [500, 1800],
  wrongTapMs: 600,
  headroom: 0.15,
  grades: [{ id: 'lightning', zone: 0.2 }, { id: 'fast', zone: 0.45 }, { id: 'good', zone: 0.7 }],
  points: { lightning: 100, fast: 70, good: 40, close: 10, miss: 0 },
  products: [
    { id: 'item_1', label: '상품 1', mark: '1', color: '#8b958f', shape: 'round' },
    { id: 'item_2', label: '상품 2', mark: '2', color: '#b0b8b4', shape: 'corner' },
    { id: 'item_3', label: '상품 3', mark: '3', color: '#5f817c', shape: 'tab' }
  ],
  marks: { lightning: '번개 손', fast: '빠름', good: '좋아요', close: '아슬아슬', miss: '놓침' }
};

const catchGame = {
  phase: 'ready', version: 0, product: null, running: false, live: null,
  records: [], order: [], timer: null, frame: null, stunnedUntil: 0, combo: 0, score: 0,
  lanes: [], field: null, banner: null
};

const byId = (id) => document.getElementById(id);
const catchPick = byId('catch-pick');
const catchPlay = byId('catch-play');
const catchResult = byId('catch-result');
const catchStart = byId('catch-start');

function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function gradeFor(fallen) {
  const room = CATCH_CONFIG.headroom;
  const past = Math.max(0, (fallen - room) / (1 - room));
  return CATCH_CONFIG.grades.find((grade) => past <= grade.zone)?.id ?? 'close';
}

function seconds(ms) { return `${(ms / 1000).toFixed(2)}초`; }

function clearCatchTimers() {
  if (catchGame.timer) clearTimeout(catchGame.timer);
  if (catchGame.frame) cancelAnimationFrame(catchGame.frame);
  catchGame.timer = null; catchGame.frame = null; catchGame.live = null; catchGame.running = false;
}

function flash(node, className) {
  node.classList.remove(className);
  void node.offsetWidth;
  node.classList.add(className);
}

function chooseProduct(product, button) {
  if (catchGame.phase !== 'ready') return;
  catchGame.product = product;
  document.querySelectorAll('.product-option').forEach((control) => control.setAttribute('aria-pressed', String(control === button)));
  catchStart.disabled = false;
}

function renderProductOptions() {
  const options = byId('product-options');
  options.replaceChildren();
  CATCH_CONFIG.products.forEach((product) => {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'product-option'; button.setAttribute('aria-pressed', 'false');
    const slot = document.createElement('span');
    slot.className = 'product-slot'; slot.textContent = product.mark;
    button.append(slot, document.createTextNode(product.label));
    button.addEventListener('click', () => chooseProduct(product, button));
    options.append(button);
  });
}

function createCatchRound() {
  const field = byId('catch-field');
  field.replaceChildren();
  const dots = byId('catch-dots');
  dots.replaceChildren();
  for (let index = 0; index < CATCH_CONFIG.sticks; index += 1) dots.append(document.createElement('i'));
  const zones = document.createElement('div'); zones.className = 'catch-zones';
  ['lightning', 'fast', 'good', 'close'].forEach((id) => {
    const zone = document.createElement('div'); zone.className = 'catch-zone'; zone.dataset.grade = id; zone.textContent = `+${CATCH_CONFIG.points[id]}`; zones.append(zone);
  });
  field.append(zones);
  catchGame.lanes = [];
  for (let index = 0; index < CATCH_CONFIG.sticks; index += 1) {
    const lane = document.createElement('div'); lane.className = 'catch-lane'; lane.dataset.index = String(index);
    const stick = document.createElement('div'); stick.className = 'catch-stick';
    const key = document.createElement('span'); key.className = 'catch-key'; key.textContent = String(index + 1);
    lane.append(stick, key); field.append(lane); catchGame.lanes.push({ lane, stick, key, y: 0 });
  }
  const banner = document.createElement('div'); banner.className = 'catch-banner'; field.append(banner);
  catchGame.field = field; catchGame.banner = banner;
  field.addEventListener('pointerdown', (event) => {
    const lane = event.target.closest('.catch-lane');
    if (!lane) return;
    event.preventDefault(); pressLane(Number(lane.dataset.index));
  });
  document.querySelectorAll('#catch-dots i').forEach((dot) => dot.removeAttribute('data-grade'));
}

function layoutZones() {
  const first = catchGame.lanes[0];
  const top = first.stick.offsetTop + first.stick.offsetHeight;
  const travel = first.key.offsetTop - 8 - top;
  let from = 0;
  [...byId('catch-field').querySelectorAll('.catch-zone')].forEach((band, index) => {
    const to = index < CATCH_CONFIG.grades.length ? CATCH_CONFIG.grades[index].zone : 1;
    const room = CATCH_CONFIG.headroom;
    band.style.top = `${top + (room + from * (1 - room)) * travel}px`;
    band.style.height = `${(to - from) * (1 - room) * travel}px`;
    from = to;
  });
  return travel;
}

function beginCatch() {
  if (!catchGame.product || catchGame.phase !== 'ready') return;
  trackEvent('game_start', { product_id: catchGame.product.id });
  clearCatchTimers();
  catchGame.phase = 'playing'; catchGame.records = []; catchGame.score = 0; catchGame.combo = 0;
  catchGame.order = shuffled([...Array(CATCH_CONFIG.sticks).keys()]);
  byId('catch-score').textContent = '0'; byId('catch-best').textContent = '-';
  catchPick.hidden = true; catchResult.hidden = true; catchPlay.hidden = false; catchPlay.removeAttribute('data-stun');
  createCatchRound();
  catchGame.lanes.forEach(({ stick }) => {
    stick.style.setProperty('--stick-color', catchGame.product.color);
    stick.dataset.shape = catchGame.product.shape;
    const mark = document.createElement('span'); mark.className = 'catch-stick-mark'; mark.textContent = catchGame.product.mark; stick.append(mark);
  });
  const countdown = (count) => {
    const text = document.createElement('span'); text.textContent = count > 0 ? String(count) : '시작!';
    catchGame.banner.replaceChildren(text);
    catchGame.timer = setTimeout(() => {
      if (count > 0) countdown(count - 1);
      else { catchGame.banner.replaceChildren(); catchGame.running = true; queueDrop(); }
    }, count > 0 ? 650 : 500);
  };
  layoutZones(); countdown(3);
}

function queueDrop() {
  if (catchGame.records.length === CATCH_CONFIG.sticks) { endCatch(); return; }
  const [min, max] = CATCH_CONFIG.delayMs;
  catchGame.timer = setTimeout(dropStick, min + Math.random() * (max - min));
}

function dropStick() {
  const index = catchGame.order[catchGame.records.length];
  const fallMs = CATCH_CONFIG.fallMs[Math.min(catchGame.records.length, CATCH_CONFIG.fallMs.length - 1)];
  catchGame.live = { index, startedAt: performance.now(), fallMs, travel: layoutZones() };
  catchGame.lanes[index].lane.dataset.state = 'falling';
  byId('catch-status').textContent = `${index + 1}번 막대가 떨어져요!`;
  catchGame.frame = requestAnimationFrame(tickCatch);
}

function tickCatch(now) {
  if (!catchGame.live) return;
  const progress = (now - catchGame.live.startedAt) / catchGame.live.fallMs;
  const item = catchGame.lanes[catchGame.live.index];
  item.y = Math.min(progress, 1) ** 2 * catchGame.live.travel;
  item.stick.style.transform = `translateY(${item.y}px)`;
  if (progress >= 1) resolveCatch(null);
  else catchGame.frame = requestAnimationFrame(tickCatch);
}

function popup(index, text, tone) {
  const { lane, stick, y } = catchGame.lanes[index];
  const note = document.createElement('span'); note.className = 'catch-pop'; note.dataset.tone = tone; note.textContent = text;
  note.style.top = `${Math.max(20, Math.min(stick.offsetTop + stick.offsetHeight + y + 6, catchGame.field.clientHeight - 70))}px`;
  const half = 35; note.style.left = `${Math.max(half, Math.min(lane.offsetLeft + lane.offsetWidth / 2, catchGame.field.clientWidth - half))}px`;
  catchGame.field.append(note); setTimeout(() => note.remove(), 900);
}

function pressLane(index) {
  if (!catchGame.running || !Number.isInteger(index)) return;
  const now = performance.now();
  if (now < catchGame.stunnedUntil) return;
  const lane = catchGame.lanes[index].lane; lane.classList.remove('tap'); void lane.offsetWidth; lane.classList.add('tap');
  if (catchGame.live && catchGame.live.index === index) { resolveCatch(now - catchGame.live.startedAt); return; }
  catchGame.stunnedUntil = now + CATCH_CONFIG.wrongTapMs; catchGame.combo = 0; catchPlay.dataset.stun = 'true';
  setTimeout(() => { if (performance.now() >= catchGame.stunnedUntil) catchPlay.removeAttribute('data-stun'); }, CATCH_CONFIG.wrongTapMs);
  popup(index, '헛손질!', 'bad');
}

function resolveCatch(reaction) {
  if (!catchGame.live) return;
  cancelAnimationFrame(catchGame.frame); clearTimeout(catchGame.timer);
  const { index, fallMs } = catchGame.live; catchGame.live = null;
  const grade = reaction === null ? 'miss' : gradeFor(Math.min(reaction / fallMs, 1) ** 2);
  const ms = reaction === null ? null : Math.round(reaction);
  catchGame.records.push({ grade, ms });
  const current = catchGame.lanes[index]; current.lane.dataset.state = grade === 'miss' ? 'missed' : 'caught'; current.lane.dataset.grade = grade;
  byId('catch-dots').children[catchGame.records.length - 1].dataset.grade = grade;
  catchGame.score += CATCH_CONFIG.points[grade]; byId('catch-score').textContent = String(catchGame.score); flash(byId('catch-score'), 'bump');
  const caught = catchGame.records.filter((record) => record.ms !== null);
  if (caught.length) byId('catch-best').textContent = seconds(Math.min(...caught.map((record) => record.ms)));
  catchGame.combo = grade === 'miss' ? 0 : catchGame.combo + 1;
  const label = grade === 'miss' ? CATCH_CONFIG.marks.miss : `+${CATCH_CONFIG.points[grade]} ${CATCH_CONFIG.marks[grade]}`;
  popup(index, catchGame.combo >= 2 ? `${label} · ${catchGame.combo}연속` : label, grade === 'miss' ? 'bad' : grade);
  if (grade === 'lightning') flash(catchPlay, 'catch-shake');
  byId('catch-status').textContent = ms === null ? CATCH_CONFIG.marks.miss : `${CATCH_CONFIG.marks[grade]} · ${seconds(ms)}`;
  queueDrop();
}

function endCatch() {
  catchGame.running = false; catchGame.banner.replaceChildren(Object.assign(document.createElement('span'), { textContent: '게임 끝!' }));
  catchGame.timer = setTimeout(showCatchResult, 850);
}

function showCatchResult() {
  const caught = catchGame.records.filter((record) => record.ms !== null);
  byId('catch-result-mark').textContent = catchGame.product.mark;
  byId('catch-result-title').textContent = `${catchGame.product.label} · ${catchGame.score}점`;
  byId('catch-result-copy').textContent = `막대 ${CATCH_CONFIG.sticks}개 중 ${caught.length}개를 잡았어요.\n친구에게 이 점수를 넘어 보라고 해 보세요.`;
  const rounds = byId('catch-rounds'); rounds.replaceChildren();
  const title = document.createElement('p'); title.className = 'catch-rounds-title'; title.textContent = '막대별 기록'; rounds.append(title);
  const list = document.createElement('ol'); list.className = 'catch-round-list';
  catchGame.records.forEach((record) => { const row = document.createElement('li'); row.dataset.grade = record.grade; const mark = document.createElement('b'); mark.textContent = CATCH_CONFIG.marks[record.grade]; const time = document.createElement('span'); time.textContent = record.ms === null ? '-' : seconds(record.ms); row.append(mark, time); list.append(row); });
  rounds.append(list); catchPick.hidden = true; catchPlay.hidden = true; catchResult.hidden = false; catchGame.phase = 'done';
  trackEvent('game_complete', {
    product_id: catchGame.product.id,
    score: catchGame.score,
    attempts: catchGame.records
  });
  try { localStorage.setItem('return-earth-catch-last', JSON.stringify({ score: catchGame.score, product: catchGame.product.id, records: catchGame.records, playedAt: new Date().toISOString() })); } catch { /* 저장이 막힌 브라우저에서도 결과는 표시한다. */ }
}

function resetCatch({ keepProduct = true } = {}) {
  catchGame.version += 1; catchGame.phase = 'ready'; clearCatchTimers(); catchGame.records = []; catchGame.score = 0; catchGame.combo = 0;
  catchPick.hidden = false; catchPlay.hidden = true; catchResult.hidden = true; catchStart.disabled = !catchGame.product;
  document.querySelectorAll('.product-option').forEach((control) => control.setAttribute('aria-pressed', String(keepProduct && control.querySelector('.product-slot')?.textContent === catchGame.product?.mark)));
  if (!keepProduct) { catchGame.product = null; catchStart.disabled = true; document.querySelectorAll('.product-option').forEach((control) => control.setAttribute('aria-pressed', 'false')); }
}

catchStart.addEventListener('click', beginCatch);
byId('catch-again').addEventListener('click', () => { resetCatch({ keepProduct: true }); beginCatch(); });
byId('catch-share').addEventListener('click', async () => {
  const message = `나는 막대 잡기에서 ${catchGame.score}점을 달성했어! 너는 몇 점까지 가능해?`;
  const shareCode = `score-${catchGame.score}-${Date.now().toString(36)}`;
  trackEvent('share_created', { score: catchGame.score, product_id: catchGame.product?.id, share_code: shareCode });
  try {
    if (navigator.share) await navigator.share({ title: 'Return Earth · 막대 잡기', text: message });
    else await navigator.clipboard.writeText(message);
    byId('catch-share').textContent = '공유했어요';
  } catch { /* 공유를 취소해도 게임 결과는 유지한다. */ }
});

document.addEventListener('click', (event) => {
  const ad = event.target.closest('[data-ad-id]');
  if (ad) trackEvent('ad_click', { ad_id: ad.dataset.adId });
});

document.addEventListener('keydown', (event) => {
  const index = Number(event.key) - 1;
  if (event.repeat || !Number.isInteger(index) || index < 0 || index >= CATCH_CONFIG.sticks) return;
  if (!byId('view-game').classList.contains('active')) return;
  event.preventDefault(); pressLane(index);
});

renderProductOptions();
