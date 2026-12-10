(() => {
'use strict';
const CFG = window.APP_CONFIG;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parse = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const hm = t => String(t || '').slice(0, 5);
const mins = t => { const [h, m] = hm(t).split(':').map(Number); return h * 60 + (m || 0); };
const hShort = t => { const [h, m] = hm(t).split(':'); return m === '00' ? String(+h) : (+h) + ':' + m; };
const today = () => iso(new Date());
const MES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const M3 = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const DIA = ['dom','lun','mar','mié','jue','vie','sáb'];
const COLORS = ['#1593c2','#e0663a','#7a5bd1','#2f9e5a','#c2417a'];
const ROLE = { admin: 'Administrador', editor: 'Puede cargar', viewer: 'Solo mirar' };
const fmt = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const money = n => fmt.format(Number(n) || 0);
const short = s => { const d = parse(s); return DIA[d.getDay()] + ' ' + d.getDate() + ' ' + M3[d.getMonth()]; };
const saldo = r => Math.max((Number(r.total) || 0) - (Number(r.pagado) || 0), 0);
const okColor = c => /^#[0-9a-f]{6}$/i.test(c || '') ? c : null;

const now = new Date();
const st = { me: null, q: [], r: [], members: [], y: now.getFullYear(), m: now.getMonth(), hide: new Set(),
  editR: null, editQ: null, confirmOverlap: false, confirmDel: false, delMember: null };
const canWrite = () => st.me && (st.me.role === 'admin' || st.me.role === 'editor');
const isAdmin = () => st.me && st.me.role === 'admin';
const qById = id => st.q.find(q => q.id === id);
const qColor = q => okColor(q && q.color) || COLORS[Math.max(0, st.q.indexOf(q)) % COLORS.length];
const live = () => st.r.filter(r => r.estado !== 'cancelada');
const ffin = r => r.fecha_fin || r.fecha;
const ini = r => r.fecha + ' ' + hm(r.hora_inicio);
const fin = r => ffin(r) + ' ' + hm(r.hora_fin);
const multi = r => ffin(r) !== r.fecha;
const addDays = (k, n) => { const d = parse(k); d.setDate(d.getDate() + n); return iso(d); };
const dayDiff = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
const whenTxt = r => multi(r) ? `${short(r.fecha)} ${hm(r.hora_inicio)} → ${short(ffin(r))} ${hm(r.hora_fin)}` : `${short(r.fecha)} · ${hm(r.hora_inicio)} a ${hm(r.hora_fin)}`;

let toastT;
function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => el.hidden = true, 3500); }
function show(id) { ['#boot', '#login', '#denied', '#app'].forEach(s => $(s).hidden = s !== id); }

// ---------- Supabase ----------
if (!window.supabase) { $('#boot p').textContent = 'No se pudo cargar. Revisá la conexión y volvé a abrir.'; return; }
const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
  auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});
const backTo = () => location.origin + location.pathname;

$('#gbtn').onclick = async () => {
  $('#loginMsg').textContent = 'Abriendo Google…';
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: backTo(), queryParams: { prompt: 'select_account' } } });
  if (error) $('#loginMsg').textContent = 'No se pudo abrir Google. Probá de nuevo.';
};
const signOut = async () => { await sb.auth.signOut(); st.me = null; show('#login'); };
$('#out').onclick = signOut; $('#out2').onclick = signOut;

let started = false;
async function enter(session) {
  if (!session) { started = false; show('#login'); return; }
  if (started) return; started = true;
  const email = (session.user.email || '').toLowerCase();
  const { data, error } = await sb.from('members').select('email,nombre,role').eq('email', email).maybeSingle();
  if (error) { started = false; show('#login'); $('#loginMsg').textContent = 'No se pudo verificar tu acceso. Probá de nuevo en un rato.'; return; }
  if (!data) {
    $('#deniedMsg').textContent = `Entraste como ${email}. Pedile a ${CFG.adminNombre} que agregue ese mail en la app, y después volvé a entrar.`;
    show('#denied'); started = false; return;
  }
  st.me = data;
  $('#me').textContent = data.nombre || email;
  $('#tabFam').hidden = !isAdmin();
  $('#tabPlata').hidden = !canWrite();
  $('#nueva').hidden = !canWrite();
  $('#hint').hidden = !canWrite();
  show('#app');
  route();
  await loadAll();
  subscribe();
  estadoAvisos().catch(() => {});
}

async function loadAll() {
  const desde = iso(new Date(now.getFullYear() - 1, now.getMonth(), 1));
  const [q, r] = await Promise.all([
    sb.from('quintas').select('*').order('orden'),
    sb.from('reservas').select('*').gte('fecha_fin', desde).order('fecha').order('hora_inicio')
  ]);
  let rr = r;
  // Si todavía no se corrió el SQL de varios días, se trae igual con la columna vieja.
  if (r.error && /fecha_fin/.test(r.error.message || '')) rr = await sb.from('reservas').select('*').gte('fecha', desde).order('fecha').order('hora_inicio');
  if (q.error || rr.error) { $('#msg').innerHTML = '<div class="note">No se pudieron traer los datos. Revisá la conexión.</div>'; return; }
  $('#msg').innerHTML = '';
  const antes = st.seen;
  st.q = q.data; st.r = rr.data;
  st.hasResp = st.r.some(x => 'respondida_at' in x);
  const pend = st.r.filter(x => x.estado === 'consulta');
  st.seen = new Set(pend.map(x => x.id));
  if (antes) { const nuevo = pend.find(x => !antes.has(x.id)); if (nuevo) toast(`Llegó una consulta de ${nuevo.nombre}`); }
  await loadAjustes();
  if (isAdmin()) { await loadMembers(); loadEspacio(); }
  render();
}
async function loadMembers() {
  const { data, error } = await sb.from('members').select('*').order('created_at');
  if (!error) st.members = data;
}
let reloadT, chan;
const reloadSoon = () => { clearTimeout(reloadT); reloadT = setTimeout(loadAll, 300); };
function subscribe() {
  if (chan) return;
  chan = sb.channel('cambios')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'reservas' }, reloadSoon)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'quintas' }, reloadSoon)
    .subscribe();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && st.me) reloadSoon(); });

// ---------- Vistas ----------
function route() {
  const h = location.hash, fam = h === '#familia' && isAdmin(), pla = h === '#plata' && canWrite();
  $('#vCal').hidden = fam || pla; $('#vFam').hidden = !fam; $('#vPlata').hidden = !pla;
  $('#tabCal').setAttribute('aria-current', !fam && !pla ? 'page' : 'false');
  $('#tabFam').setAttribute('aria-current', fam ? 'page' : 'false');
  $('#tabPlata').setAttribute('aria-current', pla ? 'page' : 'false');
  if (pla) loadPlata();
}
window.addEventListener('hashchange', route);

function render() { renderFigs(); renderCal(); renderSide(); renderFam(); }

function renderFigs() {
  const a = iso(new Date(st.y, st.m, 1)), b = iso(new Date(st.y, st.m + 1, 0)), t = today();
  const mes = live().filter(r => r.fecha <= b && ffin(r) >= a);
  const fact = mes.filter(r => r.estado === 'confirmada' && r.fecha >= a).reduce((s, r) => s + (Number(r.total) || 0), 0);
  const deb = live().filter(r => r.estado === 'confirmada' && ffin(r) >= t).reduce((s, r) => s + saldo(r), 0);
  const cons = live().filter(r => r.estado === 'consulta' && ffin(r) >= t).length;
  const enMano = live().filter(r => r.deposito_estado === 'cobrado').reduce((s, r) => s + (Number(r.deposito) || 0), 0);
  const f = [[mes.length, 'Turnos en ' + MES[st.m]], [money(fact), 'Facturado en ' + MES[st.m]], [money(deb), 'Falta cobrar, próximos'], [cons, 'Consultas sin confirmar'], [money(enMano), 'Depósitos en mano']];
  $('#figs').innerHTML = f.map(([v, l]) => `<div class="fig"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
}

function renderCal() {
  $('#mes').textContent = MES[st.m] + ' ' + st.y;
  $('#chips').innerHTML = st.q.map(q => `<button type="button" class="chip ${st.hide.has(q.id) ? 'off' : ''}" data-q="${esc(q.id)}"><i class="dot" style="background:${qColor(q)}"></i>${esc(q.nombre)}</button>`).join('');
  const first = new Date(st.y, st.m, 1), off = (first.getDay() + 6) % 7, dim = new Date(st.y, st.m + 1, 0).getDate();
  const total = Math.ceil((off + dim) / 7) * 7, t = today();
  const byDay = {};
  const g0 = iso(new Date(st.y, st.m, 1 - off)), g1 = iso(new Date(st.y, st.m, total - off));
  live().filter(r => !st.hide.has(r.quinta_id) && r.fecha <= g1 && ffin(r) >= g0).forEach(r => {
    for (let k = r.fecha < g0 ? g0 : r.fecha; k <= ffin(r) && k <= g1; k = addDays(k, 1)) (byDay[k] = byDay[k] || []).push(r);
  });
  const ord = r => (qById(r.quinta_id)?.orden ?? 99) * 10000 + mins(r.hora_inicio);
  let h = '';
  for (let i = 0; i < total; i++) {
    const d = new Date(st.y, st.m, 1 - off + i), k = iso(d), col = i % 7;
    const pills = (byDay[k] || []).sort((x, y) => ord(x) - ord(y)).map(r => {
      const q = qById(r.quinta_id);
      const lab = !multi(r) ? `${hShort(r.hora_inicio)}–${hShort(r.hora_fin)}` : k === r.fecha ? `${hShort(r.hora_inicio)}→` : k === ffin(r) ? `→${hShort(r.hora_fin)}` : '···';
      return `<span class="pill ${r.estado === 'consulta' ? 'consulta' : ''}" style="--c:${qColor(q)}" data-r="${esc(r.id)}" title="${esc(q?.nombre)} · ${esc(whenTxt(r))} · ${esc(r.nombre)}"><b>${esc(lab)}</b> ${esc(r.nombre)}</span>`;
    }).join('');
    h += `<div class="day ${d.getMonth() !== st.m ? 'out' : ''} ${col > 4 ? 'we' : ''} ${k === t ? 'today' : ''} ${k < t ? 'past' : ''}" data-d="${k}"><span class="n"><span>${d.getDate()}</span></span>${pills}</div>`;
  }
  $('#grid').innerHTML = h;
}

// WhatsApp del cliente, solo si el número se puede armar sin adivinar.
function waCliente(tel, txt) {
  let d = String(tel || '').replace(/\D/g, '');
  if (d.startsWith('549') && d.length === 13) {} else if (d.startsWith('54') && d.length === 12) d = '549' + d.slice(2);
  else { if (d.startsWith('0')) d = d.slice(1); if (d.length !== 10) return ''; d = '549' + d; }
  return 'https://wa.me/' + d + '?text=' + encodeURIComponent(txt);
}
const sinResp = r => !st.hasResp || !r.respondida_at;
function haceTxt(ts) {
  const min = Math.round((Date.now() - new Date(ts)) / 6e4);
  if (min < 60) return min < 2 ? 'recién' : `hace ${min} min`;
  const h = Math.round(min / 60); if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24); return d === 1 ? 'ayer' : `hace ${d} días`;
}
function renderPedidos(t) {
  const ped = live().filter(r => r.estado === 'consulta' && ffin(r) >= t)
    .sort((a, b) => (b.created_at || '') < (a.created_at || '') ? -1 : 1);
  const por = ped.filter(sinResp), esp = ped.filter(r => !sinResp(r))
    .sort((a, b) => (a.respondida_at || '') < (b.respondida_at || '') ? -1 : 1);
  const fila = (r, resp) => {
    const q = qById(r.quinta_id);
    const why = String(r.notas || '').split('\n').filter(l => /^(Motivo|Pide otro horario):/.test(l)).join(' · ');
    const fresh = !resp && r.created_at && (Date.now() - new Date(r.created_at)) < 864e5;
    const msg = resp ? `Hola ${r.nombre}! ¿Pudiste ver lo de la quinta para el ${whenTxt(r)}? Si querés reservar, te paso los datos para la seña.`
      : `Hola ${r.nombre}! Te escribo por tu consulta para el ${whenTxt(r)} en la quinta.`;
    const wa = canWrite() ? waCliente(r.telefono, msg) : '';
    const viejo = resp && (Date.now() - new Date(r.respondida_at)) > 2 * 864e5;
    const quien = resp && r.respondida_por && r.respondida_por !== (st.me?.nombre || st.me?.email) ? ` (${esc(r.respondida_por)})` : '';
    const estado = !resp ? '' : `<span class="resp ${viejo ? 'viejo' : ''}">✓ Último mensaje ${esc(haceTxt(r.respondida_at))}${quien}${viejo ? ' · sin novedades, ¿le escribís de nuevo?' : ''}</span>`;
    const tilde = !canWrite() || !st.hasResp ? '' : resp ? `<button type="button" class="link sm" data-unresp="${esc(r.id)}">Falta responder</button>`
      : `<button type="button" class="ret" data-resp="${esc(r.id)}">✓ Ya respondí</button>`;
    return `<div class="devrow"><div><b>${esc(r.nombre)}</b>${r.creado_por === 'web' ? '<span class="tag web">Pedido web</span>' : ''}${fresh ? '<span class="new">Nueva</span>' : ''}
      <small>${esc(whenTxt(r))} · ${esc(q?.nombre || '')}${r.personas ? ' · ' + esc(r.personas) + ' personas' : ''}${r.telefono ? ' · ' + esc(r.telefono) : ''}</small>
      ${why ? `<span class="why">${esc(why)}</span>` : ''}${estado}</div>
      <div class="acts2">${wa ? `<a class="wa2" href="${esc(wa)}" target="_blank" rel="noopener" data-wa="${esc(r.id)}">WhatsApp</a>` : ''}${tilde}<button type="button" class="ok2" data-r="${esc(r.id)}">Abrir</button></div></div>`;
  };
  $('#pedidos').innerHTML = !ped.length ? '' : `<div class="inbox">
    ${por.length ? `<h3>Por responder (${por.length})</h3>
      ${st.hasResp && canWrite() ? '<p>Al tocar WhatsApp queda marcada como respondida. Si le contestaste por otro lado, tocá «Ya respondí».</p>' : '<p>Abrí cada una para confirmarla (con precio y seña) o pasala a Cancelada si no va.</p>'}${por.map(r => fila(r, false)).join('')}`
      : '<h3>Todas respondidas ✓</h3>'}
    ${esp.length ? `<h4 class="esp">Respondidas, esperando seña (${esp.length})</h4>
      <p>Cuando paguen la seña, abrila y cargá el pago. Si no va, pasala a Cancelada.</p>${esp.map(r => fila(r, true)).join('')}` : ''}</div>`;
  try { if ('setAppBadge' in navigator) por.length ? navigator.setAppBadge(por.length) : navigator.clearAppBadge(); } catch (e) {}
}
async function marcarResp(id, si) {
  const r = st.r.find(x => x.id === id); if (!r || !canWrite() || !st.hasResp) return;
  const antes = [r.respondida_at, r.respondida_por];
  const upd = si ? { respondida_at: new Date().toISOString(), respondida_por: st.me?.nombre || st.me?.email || '' } : { respondida_at: null, respondida_por: null };
  Object.assign(r, upd); renderPedidos(today());
  const { error } = await sb.from('reservas').update(upd).eq('id', id);
  if (error) { [r.respondida_at, r.respondida_por] = antes; renderPedidos(today()); toast('No se pudo guardar. Probá de nuevo.'); return false; }
  return true;
}

function renderSide() {
  const t = today();
  renderPedidos(t);
  renderRecordar(t);
  // Depósitos cobrados de turnos que ya pasaron (o son hoy): toca revisar la casa y devolver.
  const dev = live().filter(r => r.deposito_estado === 'cobrado' && Number(r.deposito) > 0 && ffin(r) <= t).sort((a, b) => ffin(a) < ffin(b) ? -1 : 1);
  $('#devolver').innerHTML = dev.length ? `<div class="devbox"><h3>Depósitos para devolver</h3><p>Si la casa quedó en orden, devolvé el depósito y marcalo acá.</p>${dev.map(r => `
    <div class="devrow"><div><b>${esc(r.nombre)}</b> · ${money(r.deposito)}<small>${multi(r) ? 'Terminó el ' + esc(short(ffin(r))) : 'Turno del ' + esc(short(r.fecha))} · ${esc(qById(r.quinta_id)?.nombre || '')}${r.telefono ? ' · ' + esc(r.telefono) : ''}</small></div>
      ${canWrite() ? `<div class="acts2"><button type="button" class="ok2" data-dev="${esc(r.id)}">Devuelto</button><button type="button" class="ret" data-r="${esc(r.id)}">Retener</button></div>` : '<span></span>'}</div>`).join('')}</div>` : '';
  const up = live().filter(r => ffin(r) >= t).sort((a, b) => ini(a) < ini(b) ? -1 : 1).slice(0, 10);
  $('#prox').innerHTML = up.length ? up.map(r => {
    const q = qById(r.quinta_id), sd = saldo(r);
    return `<button type="button" class="card" style="--c:${qColor(q)}" data-r="${esc(r.id)}">
      <span class="when">${esc(whenTxt(r))}</span>${r.estado === 'consulta' ? '<span class="tag">Consulta</span>' : ''}${r.creado_por === 'web' ? '<span class="tag web">Pedido web</span>' : ''}
      <span class="line"><span>${esc(r.nombre)}</span>${sd > 0 ? `<span class="debe">Debe ${money(sd)}</span>` : (Number(r.total) ? '<span class="ok">Pagado</span>' : '')}</span>
      <small>${esc(q?.nombre || 'Sin quinta')}${r.personas ? ' · ' + esc(r.personas) + ' personas' : ''}${r.telefono ? ' · ' + esc(r.telefono) : ''}</small>
      ${r.estado === 'confirmada' && Number(r.deposito) > 0 && r.deposito_estado === 'pendiente' ? `<small class="debe">Falta cobrar el depósito de ${money(r.deposito)}</small>` : ''}</button>`;
  }).join('') : `<div class="empty">No hay turnos próximos.${canWrite() ? ' Tocá un día del calendario para cargar el primero.' : ''}</div>`;
}

async function loadEspacio() {
  const { data, error } = await sb.rpc('espacio_comprobantes');
  const r = !error && data && data[0];
  $('#espacio').textContent = r ? `${r.archivos} comprobantes guardados, ${String(r.megas).replace('.', ',')} MB de 1.024 MB disponibles en el plan gratis.` : 'No se pudo calcular el espacio.';
}
function renderFam() {
  if (!isAdmin()) return;
  const myEmail = st.me.email;
  $('#mlist').innerHTML = st.members.map(m => `<div class="mrow">
      <div>${esc(m.nombre || m.email)}${m.email === myEmail ? ' (vos)' : ''}<small>${esc(m.email)}</small></div>
      <select data-role="${esc(m.email)}" aria-label="Permiso">${Object.entries(ROLE).map(([k, v]) => `<option value="${k}" ${m.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      ${m.email === myEmail ? '<span></span>' : `<button type="button" class="link" data-delm="${esc(m.email)}">${st.delMember === m.email ? '¿Seguro?' : 'Quitar'}</button>`}
    </div>`).join('');
  $('#qlist').innerHTML = st.q.map(q => `<div class="qrow"><div><i class="dot" style="background:${qColor(q)}"></i> ${esc(q.nombre)}<small>${esc(q.estado)}</small></div><span></span><button type="button" class="link" data-eq="${esc(q.id)}">Editar</button></div>`).join('') || '<p class="ok">Sin quintas todavía.</p>';
}

// ---------- Formulario de turno ----------
function presetsHTML() {
  const a = $('#r_hi').value, b = $('#r_hf').value, same = $('#r_f').value === $('#r_ff').value;
  $('#presets').innerHTML = CFG.turnos.map(([d, h, n], i) => `<button type="button" data-p="${i}" aria-pressed="${same && a === d && b === h}">${esc(n)} ${esc(hShort(d))} a ${esc(hShort(h))}</button>`).join('');
}
function calcForm() {
  const a = $('#r_hi').value, b = $('#r_hf').value, fa = $('#r_f').value, fb = $('#r_ff').value;
  if (fa && fb && fb > fa) {
    const n = dayDiff(fa, fb);
    $('#r_dur').textContent = `Estadía de ${n + 1} días (${n} ${n === 1 ? 'noche' : 'noches'})`;
  } else {
    const dur = a && b && b > a && fa === fb ? (mins(b) - mins(a)) / 60 : 0;
    $('#r_dur').textContent = dur ? `Turno de ${String(dur).replace('.', ',')} ${dur === 1 ? 'hora' : 'horas'}` : 'Revisá desde y hasta';
  }
  $('#r_saldo').textContent = money(Math.max((+$('#r_tot').value || 0) - (+$('#r_pag').value || 0), 0));
  st.confirmOverlap = false; $('#r_w').hidden = true; $('#r_s').textContent = 'Guardar';
  $('#r_depnL').hidden = $('#r_depe').value !== 'retenido' && !$('#r_depn').value;
  // Precio de lista (precios.js) como ayuda: por día, para turnos o estadías.
  const PR = window.PRECIOS || {}, fer = new Set(PR.feriados || []);
  let lista = 0, falta = false;
  if (fa && fb && fb >= fa && dayDiff(fa, fb) < 62) for (let k = fa; k <= fb; k = addDays(k, 1)) {
    const t = (PR.meses || []).find(m => m.mes === k.slice(0, 7)); if (!t) { falta = true; break; }
    lista += ([0, 5, 6].includes(parse(k).getDay()) || fer.has(k)) ? t.finde : t.semana;
  }
  const L = $('#r_lista'); L.hidden = !lista || falta || !canWrite();
  if (!L.hidden) { L.innerHTML = `Precio de lista: <b>${money(lista)}</b>${fb > fa ? ' (' + (dayDiff(fa, fb) + 1) + ' días)' : ''}<button type="button" id="r_usar">Usar</button>`; $('#r_usar').onclick = () => { $('#r_tot').value = lista; calcForm(); }; }
  presetsHTML();
}
function openR(r, fecha) {
  if (!st.q.length) { toast('Primero hay que cargar una quinta.'); return; }
  st.editR = r ? r.id : null; st.confirmDel = false;
  const w = canWrite();
  $('#fRt').textContent = r ? (r.creado_por === 'web' && r.estado === 'consulta' ? 'Pedido desde la web' : (w ? 'Editar turno' : 'Turno')) : 'Nuevo turno';
  $('#r_q').innerHTML = st.q.map(q => `<option value="${esc(q.id)}">${esc(q.nombre)}</option>`).join('');
  const firstOpen = st.q.find(q => q.estado === 'Alquilando') || st.q[0];
  $('#r_q').value = r ? r.quinta_id : firstOpen.id;
  $('#r_f').value = r ? r.fecha : (fecha || today());
  $('#r_ff').value = r ? ffin(r) : $('#r_f').value;
  $('#r_hi').value = r ? hm(r.hora_inicio) : CFG.turnos[0][0];
  $('#r_hf').value = r ? hm(r.hora_fin) : CFG.turnos[0][1];
  $('#r_n').value = r?.nombre || ''; $('#r_t').value = r?.telefono || ''; $('#r_dni').value = r?.dni || '';
  $('#r_p').value = r?.personas || ''; $('#r_tot').value = r?.total || ''; $('#r_pag').value = r?.pagado || '';
  $('#r_e').value = r?.estado || 'consulta'; $('#r_o').value = r?.origen || ''; $('#r_no').value = r?.notas || '';
  $('#r_dep').value = r ? (r.deposito ?? 0) : (CFG.deposito ?? 100000);
  $('#r_depe').value = r?.deposito_estado || 'pendiente'; $('#r_depn').value = r?.deposito_nota || '';
  $('#r_del').hidden = !r || !w; $('#r_del').textContent = 'Borrar';
  $('#fR').querySelectorAll('input,select,textarea').forEach(el => el.disabled = !w);
  $('#presets').hidden = !w; $('#r_s').hidden = !w;
  st.pagos = []; renderPagos();
  $('#pagosNew').hidden = !!r || !w; $('#pagoAdd').hidden = !r || !w;
  if (r) loadPagos(r.id);
  openCk(r);
  calcForm(); $('#p_c').value = 'sena'; $('#p_m').value = 'transferencia'; $('#p_file').value = ''; sugerirMonto(); $('#ovR').hidden = false;
}
const closeR = () => { $('#ovR').hidden = true; st.editR = null; };

// ---------- Pagos y comprobantes ----------
const CONC = { sena: 'Seña', saldo: 'Saldo', deposito: 'Depósito', devolucion: 'Devolución depósito', otro: 'Otro' };
const MED = { transferencia: 'Transferencia', mercadopago: 'Mercado Pago', efectivo: 'Efectivo', otro: 'Otro' };
async function loadPagos(id) {
  const { data, error } = await sb.from('pagos').select('*').eq('reserva_id', id).order('created_at');
  if (st.editR !== id) return;
  st.pagos = error ? [] : data; st.pagosErr = !!error; renderPagos();
}
function renderPagos() {
  const L = $('#pagosList');
  if (st.pagosErr) { L.innerHTML = '<p class="pagos-vacio">No se pudieron traer los pagos.</p>'; return; }
  L.innerHTML = st.pagos.length ? st.pagos.map(p => `<div class="pago"><div><b>${esc(CONC[p.concepto] || p.concepto)}</b> · ${money(p.monto)}<small>${esc(short(p.fecha || today()))} · ${esc(MED[p.medio] || p.medio)}${p.nota ? ' · ' + esc(p.nota) : ''}</small></div>
      <div class="acts2">${p.archivo ? `<button type="button" data-ver="${esc(p.id)}">Ver comprobante</button>` : ''}${canWrite() ? `<button type="button" data-qp="${esc(p.id)}">${st.delPago === p.id ? '¿Seguro?' : 'Quitar'}</button>` : ''}</div></div>`).join('')
    : (st.editR ? '<p class="pagos-vacio">Todavía no hay pagos registrados.</p>' : '');
}
function sugerirMonto() {
  const tot = +$('#r_tot').value || 0, pag = +$('#r_pag').value || 0, dep = +$('#r_dep').value || 0, c = $('#p_c').value;
  $('#p_monto').value = c === 'sena' ? (tot && !pag ? Math.round(tot / 2 / 1000) * 1000 : '') : c === 'saldo' ? (Math.max(tot - pag, 0) || '') : (c === 'deposito' || c === 'devolucion') ? (dep || '') : '';
}
async function achicar(file) {
  if (file.type === 'application/pdf') return { blob: file, ext: 'pdf', type: 'application/pdf' };
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.8));
  return { blob, ext: 'jpg', type: 'image/jpeg' };
}
$('#p_c').onchange = sugerirMonto;
$('#p_add').onclick = async () => {
  const id = st.editR, monto = +$('#p_monto').value || 0, c = $('#p_c').value, m = $('#p_m').value, f = $('#p_file').files[0];
  const w = $('#r_w'); const warn = t => { w.textContent = t; w.hidden = false; };
  if (!id) return; if (!monto) return warn('Poné el monto del pago.');
  if (f && f.size > 15 * 1048576) return warn('El archivo es muy grande. Probá con una captura de pantalla.');
  const b = $('#p_add'); b.disabled = true; b.textContent = f ? 'Subiendo comprobante…' : 'Guardando…';
  try {
    let archivo = '', kb = 0;
    if (f) {
      const { blob, ext, type } = await achicar(f);
      if (blob.size > 5 * 1048576) throw new Error('grande');
      archivo = `${id}/${Date.now()}-${c}.${ext}`;
      const up = await sb.storage.from('comprobantes').upload(archivo, blob, { contentType: type });
      if (up.error) throw up.error;
      kb = Math.round(blob.size / 1024);
    }
    const ins = await sb.from('pagos').insert({ reserva_id: id, concepto: c, medio: m, monto, archivo, archivo_kb: kb });
    if (ins.error) throw ins.error;
    // El pago actualiza el turno: lo pagado, o el estado del depósito.
    const upd = {};
    if (c === 'sena' || c === 'saldo') { upd.pagado = (+$('#r_pag').value || 0) + monto; $('#r_pag').value = upd.pagado; }
    if (c === 'sena' && $('#r_e').value === 'consulta') { upd.estado = 'confirmada'; $('#r_e').value = 'confirmada'; }
    if (c === 'deposito') { upd.deposito = monto; upd.deposito_estado = 'cobrado'; $('#r_dep').value = monto; $('#r_depe').value = 'cobrado'; }
    if (c === 'devolucion') { const dep = +$('#r_dep').value || 0; upd.deposito_estado = monto < dep ? 'retenido' : 'devuelto'; $('#r_depe').value = upd.deposito_estado; }
    if (Object.keys(upd).length) { const u = await sb.from('reservas').update(upd).eq('id', id); if (u.error) throw u.error; }
    $('#p_monto').value = ''; $('#p_file').value = ''; w.hidden = true;
    toast(upd.estado === 'confirmada' ? 'Pago registrado y turno confirmado' : 'Pago registrado');
    calcForm(); loadPagos(id); reloadSoon();
  } catch (e) { warn(e && e.message === 'grande' ? 'El PDF pesa más de 5 MB. Probá con una captura.' : 'No se pudo registrar el pago. Revisá la conexión y probá de nuevo.'); }
  finally { b.disabled = false; b.textContent = '+ Registrar pago'; }
};
$('#pagosList').onclick = async e => {
  const v = e.target.closest('[data-ver]');
  if (v) {
    const p = st.pagos.find(x => x.id === v.dataset.ver); if (!p) return;
    const win = window.open('', '_blank'); if (win) win.opener = null;
    const { data, error } = await sb.storage.from('comprobantes').createSignedUrl(p.archivo, 600);
    if (error || !data) { if (win) win.close(); toast('No se pudo abrir el comprobante.'); return; }
    if (win) win.location = data.signedUrl; else location.href = data.signedUrl;
    return;
  }
  const q = e.target.closest('[data-qp]'); if (!q) return;
  const p = st.pagos.find(x => x.id === q.dataset.qp); if (!p) return;
  if (st.delPago !== p.id) { st.delPago = p.id; renderPagos(); return; }
  st.delPago = null;
  if (p.archivo) await sb.storage.from('comprobantes').remove([p.archivo]);
  const d = await sb.from('pagos').delete().eq('id', p.id);
  if (d.error) { toast('No se pudo quitar.'); return; }
  if (p.concepto === 'sena' || p.concepto === 'saldo') {
    const pag = Math.max((+$('#r_pag').value || 0) - Number(p.monto), 0); $('#r_pag').value = pag;
    await sb.from('reservas').update({ pagado: pag }).eq('id', st.editR);
  }
  toast('Pago quitado'); calcForm(); loadPagos(st.editR); reloadSoon();
};
async function saveR(ev) {
  ev.preventDefault(); if (!canWrite()) return;
  const o = { quinta_id: $('#r_q').value, fecha: $('#r_f').value, fecha_fin: $('#r_ff').value, hora_inicio: $('#r_hi').value, hora_fin: $('#r_hf').value,
    nombre: $('#r_n').value.trim(), telefono: $('#r_t').value.trim(), dni: $('#r_dni').value.trim(),
    personas: +$('#r_p').value || 0, total: +$('#r_tot').value || 0, pagado: +$('#r_pag').value || 0,
    estado: $('#r_e').value, origen: $('#r_o').value, notas: $('#r_no').value.trim(),
    deposito: +$('#r_dep').value || 0, deposito_estado: $('#r_depe').value, deposito_nota: $('#r_depn').value.trim() };
  const w = $('#r_w'); const warn = t => { w.textContent = t; w.hidden = false; };
  if (!o.nombre || !o.fecha || !o.fecha_fin || !o.hora_inicio || !o.hora_fin) return warn('Completá nombre, desde y hasta.');
  if (fin(o) <= ini(o)) return warn('El «hasta» tiene que ser después del «desde».');
  if (o.estado !== 'cancelada' && !st.confirmOverlap) {
    const c = live().find(r => r.id !== st.editR && r.quinta_id === o.quinta_id && ini(r) < fin(o) && ini(o) < fin(r));
    if (c) { st.confirmOverlap = true; $('#r_s').textContent = 'Guardar igual'; return warn(`Ojo: se pisa con ${c.nombre} (${whenTxt(c)}). Si igual querés guardarlo, tocá «Guardar igual».`); }
  }
  $('#r_s').disabled = true;
  if (!st.editR && o.estado === 'consulta' && st.hasResp) { o.respondida_at = new Date().toISOString(); o.respondida_por = st.me?.nombre || st.me?.email || ''; }
  const res = st.editR ? await sb.from('reservas').update(o).eq('id', st.editR) : await sb.from('reservas').insert(o);
  $('#r_s').disabled = false;
  if (res.error) return warn('No se pudo guardar. Revisá la conexión y probá de nuevo.');
  closeR(); toast('Turno guardado'); loadAll();
}
async function delR() {
  if (!st.editR) return;
  if (!st.confirmDel) { st.confirmDel = true; $('#r_del').textContent = '¿Seguro? Tocá de nuevo'; return; }
  const { error } = await sb.from('reservas').delete().eq('id', st.editR);
  if (error) { $('#r_w').textContent = 'No se pudo borrar.'; $('#r_w').hidden = false; return; }
  closeR(); toast('Turno borrado'); loadAll();
}

// ---------- Quintas ----------
function openQ(q) {
  st.editQ = q ? q.id : null; $('#fQt').textContent = q ? 'Editar quinta' : 'Nueva quinta';
  $('#q_n').value = q?.nombre || ''; $('#q_e').value = q?.estado || 'Alquilando';
  const cur = q ? qColor(q) : COLORS[st.q.length % COLORS.length];
  $('#q_c').innerHTML = COLORS.map(c => `<label style="margin:0"><input type="radio" name="qc" value="${c}" ${c === cur ? 'checked' : ''}><span style="background:${c}"></span></label>`).join('');
  $('#ovQ').hidden = false;
}
async function saveQ(ev) {
  ev.preventDefault();
  const o = { nombre: $('#q_n').value.trim(), estado: $('#q_e').value, color: document.querySelector('input[name=qc]:checked')?.value || COLORS[0] };
  if (!o.nombre) return;
  if (!st.editQ) o.orden = Math.max(0, ...st.q.map(q => q.orden || 0)) + 1;
  const res = st.editQ ? await sb.from('quintas').update(o).eq('id', st.editQ) : await sb.from('quintas').insert(o);
  if (res.error) { toast('No se pudo guardar la quinta.'); return; }
  $('#ovQ').hidden = true; toast('Quinta guardada'); loadAll();
}

// ---------- Familia ----------
$('#fM').onsubmit = async ev => {
  ev.preventDefault();
  const o = { email: $('#m_e').value.trim().toLowerCase(), nombre: $('#m_n').value.trim(), role: $('#m_r').value };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.email)) { toast('Ese mail no parece válido.'); return; }
  if (st.members.some(m => m.email === o.email)) { toast('Ese mail ya está en la lista.'); return; }
  const { error } = await sb.from('members').insert(o);
  if (error) { toast('No se pudo agregar.'); return; }
  $('#fM').reset(); toast(`Listo, ${o.nombre || o.email} ya puede entrar`); await loadMembers(); renderFam();
};
$('#mlist').addEventListener('change', async e => {
  const s = e.target.closest('[data-role]'); if (!s) return;
  const { error } = await sb.from('members').update({ role: s.value }).eq('email', s.dataset.role);
  if (error) toast(/administrador/.test(error.message) ? 'Tiene que quedar al menos un administrador.' : 'No se pudo cambiar el permiso.');
  else toast('Permiso actualizado');
  await loadMembers(); renderFam();
});
$('#mlist').addEventListener('click', async e => {
  const b = e.target.closest('[data-delm]'); if (!b) return;
  const email = b.dataset.delm;
  if (st.delMember !== email) { st.delMember = email; renderFam(); return; }
  st.delMember = null;
  const { error } = await sb.from('members').delete().eq('email', email);
  toast(error ? 'No se pudo quitar.' : 'Acceso quitado');
  await loadMembers(); renderFam();
});

// ---------- Exportar a Excel ----------
function loadScript(src) {
  return new Promise((ok, fail) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = fail; document.head.appendChild(s); });
}
$('#export').onclick = async () => {
  const b = $('#export'); b.disabled = true; b.textContent = 'Preparando…';
  try {
    if (!window.XLSX) await loadScript('vendor/xlsx.full.min.js');
    const [q, r] = await Promise.all([
      sb.from('quintas').select('*').order('orden'),
      sb.from('reservas').select('*').order('fecha').order('hora_inicio')
    ]);
    if (q.error || r.error) throw new Error('datos');
    const qn = Object.fromEntries(q.data.map(x => [x.id, x.nombre]));
    const EST = { consulta: 'Consulta', confirmada: 'Confirmada', cancelada: 'Cancelada' };
    const DEP = { pendiente: 'Sin cobrar', cobrado: 'Cobrado', devuelto: 'Devuelto', retenido: 'Retenido' };
    const rows = r.data.map(x => ({
      'Quinta': qn[x.quinta_id] || '', 'Desde': parse(x.fecha), 'Hora desde': hm(x.hora_inicio), 'Hasta': parse(x.fecha_fin || x.fecha), 'Hora hasta': hm(x.hora_fin),
      'Nombre': x.nombre, 'Teléfono': x.telefono, 'DNI': x.dni, 'Personas': Number(x.personas) || 0,
      'Total': Number(x.total) || 0, 'Pagado': Number(x.pagado) || 0, 'Saldo': saldo(x),
      'Estado': EST[x.estado] || x.estado,
      'Depósito': Number(x.deposito) || 0, 'Depósito: estado': DEP[x.deposito_estado] || x.deposito_estado || '', 'Depósito: nota': x.deposito_nota || '',
      'Cómo nos encontró': x.origen, 'Notas': x.notas,
      'Cargado por': x.creado_por, 'Cargado el': x.created_at ? new Date(x.created_at) : ''
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows, { cellDates: true, dateNF: 'dd/mm/yyyy' });
    ws['!cols'] = [14, 12, 10, 12, 10, 24, 16, 12, 10, 12, 12, 12, 12, 12, 14, 30, 20, 40, 26, 18].map(w => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws, 'Turnos');
    const ws2 = XLSX.utils.json_to_sheet(q.data.map(x => ({ 'Quinta': x.nombre, 'Estado': x.estado })));
    XLSX.utils.book_append_sheet(wb, ws2, 'Quintas');
    const pg = await sb.from('pagos').select('*').order('fecha');
    if (!pg.error) {
      const byId = Object.fromEntries(r.data.map(x => [x.id, x]));
      const ws3 = XLSX.utils.json_to_sheet(pg.data.map(p => ({ 'Fecha': parse(p.fecha), 'Turno de': byId[p.reserva_id]?.nombre || '', 'Turno del': byId[p.reserva_id] ? parse(byId[p.reserva_id].fecha) : '',
        'Qué es': CONC[p.concepto] || p.concepto, 'Cómo': MED[p.medio] || p.medio, 'Monto': Number(p.monto) || 0, 'Comprobante': p.archivo ? 'Sí' : 'No', 'Nota': p.nota })), { cellDates: true, dateNF: 'dd/mm/yyyy' });
      ws3['!cols'] = [12, 24, 12, 18, 16, 12, 12, 30].map(w => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, ws3, 'Pagos');
    }
    const gs = await sb.from('gastos').select('*').order('fecha');
    if (!gs.error) {
      const ws4 = XLSX.utils.json_to_sheet(gs.data.map(g => ({ 'Fecha': parse(g.fecha), 'Qué': g.categoria, 'Monto': Number(g.monto) || 0,
        'Quinta': qn[g.quinta_id] || 'General', 'Fijo': g.fijo ? 'Sí' : 'No', 'Detalle': g.nota, 'Comprobante': g.archivo ? 'Sí' : 'No' })), { cellDates: true, dateNF: 'dd/mm/yyyy' });
      ws4['!cols'] = [12, 22, 12, 16, 6, 30, 12].map(w => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, ws4, 'Gastos');
    }
    XLSX.writeFile(wb, `turnos-quintas-${today()}.xlsx`);
    toast(`Listo: ${rows.length} turnos exportados`);
  } catch (e) {
    toast('No se pudo exportar. Revisá la conexión y probá de nuevo.');
  } finally { b.disabled = false; b.textContent = 'Exportar a Excel'; }
};

// ---------- Eventos ----------
$('#prev').onclick = () => { st.m--; if (st.m < 0) { st.m = 11; st.y--; } render(); };
$('#next').onclick = () => { st.m++; if (st.m > 11) { st.m = 0; st.y++; } render(); };
$('#hoy').onclick = () => { st.y = now.getFullYear(); st.m = now.getMonth(); render(); };
$('#nueva').onclick = () => openR(null, null);
$('#addq').onclick = () => openQ(null);
$('#chips').onclick = e => { const b = e.target.closest('[data-q]'); if (!b) return; const id = b.dataset.q; st.hide.has(id) ? st.hide.delete(id) : st.hide.add(id); renderCal(); };
$('#grid').onclick = e => {
  const p = e.target.closest('[data-r]');
  if (p) { const r = st.r.find(x => x.id === p.dataset.r); if (r) openR(r); return; }
  const d = e.target.closest('[data-d]'); if (!d) return;
  if (canWrite()) { openR(null, d.dataset.d); return; }
  const rs = live().filter(r => r.fecha <= d.dataset.d && d.dataset.d <= ffin(r)); if (rs.length) openR(rs[0]);
};
$('#devolver').onclick = async e => {
  const ok = e.target.closest('[data-dev]');
  if (ok) {
    ok.disabled = true;
    const { error } = await sb.from('reservas').update({ deposito_estado: 'devuelto' }).eq('id', ok.dataset.dev);
    if (error) { ok.disabled = false; toast('No se pudo guardar. Probá de nuevo.'); return; }
    toast('Depósito marcado como devuelto'); loadAll(); return;
  }
  const ret = e.target.closest('[data-r]');
  if (ret) { const r = st.r.find(x => x.id === ret.dataset.r); if (r) { openR(r); $('#r_depe').value = 'retenido'; calcForm(); $('#r_depn').focus(); } }
};
$('#pedidos').onclick = async e => {
  const b = e.target.closest('button[data-r]'); if (b) { const r = st.r.find(x => x.id === b.dataset.r); if (r) openR(r); return; }
  // WhatsApp: el link se abre igual; además queda anotado cuándo y quién le escribió.
  const w = e.target.closest('a[data-wa]'); if (w) { marcarResp(w.dataset.wa, true); return; }
  const y = e.target.closest('[data-resp]'); if (y) { if (await marcarResp(y.dataset.resp, true)) toast('Marcada como respondida'); return; }
  const n = e.target.closest('[data-unresp]'); if (n) { if (await marcarResp(n.dataset.unresp, false)) toast('Volvió a «Por responder»'); }
};
$('#prox').onclick = e => { const b = e.target.closest('[data-r]'); if (b) { const r = st.r.find(x => x.id === b.dataset.r); if (r) openR(r); } };
$('#qlist').onclick = e => { const b = e.target.closest('[data-eq]'); if (b) openQ(qById(b.dataset.eq)); };
$('#presets').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; const [d, h] = CFG.turnos[+b.dataset.p]; $('#r_ff').value = $('#r_f').value; $('#r_hi').value = d; $('#r_hf').value = h; calcForm(); };
$('#r_f').addEventListener('change', () => { if (!$('#r_ff').value || $('#r_ff').value < $('#r_f').value) $('#r_ff').value = $('#r_f').value; calcForm(); });
['#r_hi', '#r_hf', '#r_tot', '#r_pag', '#r_q', '#r_f', '#r_ff', '#r_e', '#r_depe'].forEach(s => $(s).addEventListener('input', calcForm));
$('#fR').onsubmit = saveR; $('#r_x').onclick = closeR; $('#r_del').onclick = delR;
$('#fQ').onsubmit = saveQ; $('#q_x').onclick = () => $('#ovQ').hidden = true;
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeR(); $('#ovQ').hidden = true; } });
$('#ovR').addEventListener('click', e => { if (e.target.id === 'ovR') closeR(); });
$('#ovQ').addEventListener('click', e => { if (e.target.id === 'ovQ') $('#ovQ').hidden = true; });

// ---------- Ajustes privados (dirección) ----------
st.aj = {};
async function loadAjustes() {
  const { data, error } = await sb.from('ajustes').select('*');
  if (!error) st.aj = Object.fromEntries(data.map(x => [x.clave, x.valor]));
  if ($('#aj_dir') && document.activeElement !== $('#aj_dir')) $('#aj_dir').value = st.aj.direccion || '';
}
$('#fAj').onsubmit = async ev => {
  ev.preventDefault();
  const valor = $('#aj_dir').value.trim();
  const { error } = await sb.from('ajustes').upsert({ clave: 'direccion', valor });
  if (error) { toast('No se pudo guardar la dirección.'); return; }
  st.aj.direccion = valor; toast('Dirección guardada'); render();
};


// ---------- Avisos al celular (Web Push) ----------
const VAPID_PUBLIC = 'BPdI8ijLUb4BW6Ii9ACVRKL9lOm_V3v9BRXHRN6L5Mc-_GLOZug6ST_CZChVHHYHqCBv0uSJrCbHqTCJ3Vrk6Vg';
const pushOK = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64uToU8 = s => { const p = '='.repeat((4 - s.length % 4) % 4); const b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
const avLater = () => { try { return localStorage.getItem('avisosLuego') === '1'; } catch (e) { return false; } };
let avGuardado = false;
async function guardarSub(sub) {
  const j = sub.toJSON();
  const { error } = await sb.from('push_subs').upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth,
    email: st.me.email, dispositivo: navigator.userAgent.slice(0, 160) });
  return !error;
}
async function estadoAvisos() {
  const box = $('#avisosBox'), ban = $('#avBanner');
  if (!canWrite()) { box.hidden = true; ban.hidden = true; return; }
  box.hidden = false;
  const set = (txt, on, test, off) => { $('#avTxt').textContent = txt; $('#avOn').hidden = !on; $('#avTest').hidden = !test; $('#avOff').hidden = !off; $('#avLocal').hidden = !test; };
  if (!pushOK()) { ban.hidden = true; set('Este navegador no permite avisos. En Android, abrí la app con Chrome. En iPhone, abrila desde el ícono de la pantalla de inicio (iOS 16.4 o más nuevo).', false, false, false); return; }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  const perm = Notification.permission;
  if (perm === 'denied') { ban.hidden = true; set('Los avisos están bloqueados en este celular. Para habilitarlos: tocá el candado al lado de la dirección → Permisos → Notificaciones → Permitir. Después volvé acá.', false, false, false); return; }
  if (sub && perm === 'granted') {
    if (!avGuardado) avGuardado = await guardarSub(sub);
    ban.hidden = true;
    set('✓ Este celular recibe los avisos: consultas nuevas al instante y un resumen a las 9 cuando hay algo para hacer.', false, true, true);
  } else {
    ban.hidden = avLater();
    set('Este celular todavía no recibe avisos. Activalos para enterarte al instante cuando alguien pide un turno.', true, false, false);
  }
}
async function activarAvisos() {
  if (!pushOK()) { estadoAvisos(); return; }
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { toast('Sin permiso no se pueden mandar avisos.'); estadoAvisos(); return; }
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToU8(VAPID_PUBLIC) });
    avGuardado = await guardarSub(sub);
    toast(avGuardado ? 'Avisos activados. Probá con «Probar aviso».' : 'Se activó, pero no se pudo guardar. Revisá la conexión.');
  } catch (e) { toast('No se pudieron activar los avisos en este celular.'); }
  estadoAvisos();
}
$('#avOn').onclick = activarAvisos; $('#avOn2').onclick = activarAvisos;
$('#avLater').onclick = () => { try { localStorage.setItem('avisosLuego', '1'); } catch (e) {} $('#avBanner').hidden = true; };
$('#avTest').onclick = async () => {
  const b = $('#avTest'); b.disabled = true;
  const { data, error } = await sb.functions.invoke('avisos', { body: { tipo: 'prueba' } });
  b.disabled = false;
  if (error) toast('No se pudo mandar la prueba. ¿Está creada la función «avisos» en Supabase?');
  else if (!data || !data.enviados) toast('La función no encontró este celular. Tocá Desactivar y activalo de nuevo.');
  else toast('Aviso enviado: tiene que llegar en unos segundos.');
  try {
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
    const v = await new Promise(ok => { const ch = new MessageChannel(); ch.port1.onmessage = e => ok(e.data); (reg.active || navigator.serviceWorker.controller).postMessage('version', [ch.port2]); setTimeout(() => ok('?'), 1500); });
    $('#avDiag').textContent = `Diagnóstico: servidor ${error ? 'con error' : 'ok'} · enviados ${data ? data.enviados : 0}, fallidos ${data ? data.fallidos : '?'}, vencidos ${data ? data.vencidos : '?'} · app ${v} · canal ${sub ? new URL(sub.endpoint).host : 'sin suscripción'} · permiso ${Notification.permission}`;
  } catch (e) { $('#avDiag').textContent = 'Diagnóstico: ' + e.message; }
};
$('#avLocal').onclick = async () => {
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification('Prueba solo de este celular', { body: 'Si ves esto, el celular muestra los avisos bien.', icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', tag: 'local' });
    toast('Listo: si no apareció arriba, el celular está tapando los avisos de Chrome.');
  } catch (e) { toast('El celular no dejó mostrar el aviso: ' + e.message); }
};
$('#avOff').onclick = async () => {
  try {
    const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription();
    if (sub) { await sb.from('push_subs').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe(); }
    avGuardado = false; toast('Avisos desactivados en este celular.');
  } catch (e) { toast('No se pudo desactivar.'); }
  estadoAvisos();
};

// ---------- Recordatorios por WhatsApp ----------
const ckDe = r => (r && r.checklist && typeof r.checklist === 'object') ? r.checklist : {};
function msgRecordatorio(r, cuando) {
  const dir = st.aj.direccion || '';
  const base = location.origin + location.pathname.replace(/[^/]*$/, '');
  const lineas = [
    `Hola ${r.nombre}! Te recordamos tu turno de ${cuando} en la quinta: ${whenTxt(r)}.`,
    dir ? `Dirección: ${dir} (mapa: https://maps.google.com/?q=${encodeURIComponent(dir)})` : '',
    saldo(r) > 0 ? `Saldo a pagar: ${money(saldo(r))}.` : '',
    Number(r.deposito) > 0 && r.deposito_estado === 'pendiente' ? `Depósito de garantía: ${money(r.deposito)} (se devuelve al día siguiente si la casa queda en orden).` : '',
    `Reglamento: ${base}reglamento.html`,
    '¡Los esperamos!'
  ];
  return lineas.filter(Boolean).join('\n');
}
function renderRecordar(t) {
  const man = addDays(t, 1);
  const rs = live().filter(r => r.estado === 'confirmada' && (r.fecha === t || r.fecha === man)).sort((a, b) => ini(a) < ini(b) ? -1 : 1);
  if (!rs.length) { $('#recordar').innerHTML = ''; return; }
  $('#recordar').innerHTML = `<div class="recbox"><h3>Hoy y mañana</h3><p>${st.aj.direccion ? 'Mandales el recordatorio con la dirección, el saldo y el reglamento.' : (isAdmin() ? 'Cargá la dirección de la quinta en «Familia y quintas» para que vaya en el recordatorio.' : 'Recordatorios para mandar.')}</p>${rs.map(r => {
    const cuando = r.fecha === t ? 'hoy' : 'mañana';
    const wa = canWrite() ? waCliente(r.telefono, msgRecordatorio(r, cuando)) : '';
    const env = ckDe(r).recordatorio;
    return `<div class="devrow"><div><b>${esc(r.nombre)}</b> · ${esc(cuando)}<small>${esc(whenTxt(r))}${saldo(r) > 0 ? ' · debe ' + money(saldo(r)) : ''}</small>${env ? `<span class="sent">Recordatorio enviado el ${esc(short(env))}</span>` : ''}</div>
      <div class="acts2">${wa ? `<a class="wa2" href="${esc(wa)}" target="_blank" rel="noopener" data-rec="${esc(r.id)}">${env ? 'Reenviar' : 'Recordatorio'}</a>` : (canWrite() && !r.telefono ? '<small>Sin teléfono</small>' : '')}<button type="button" class="ret" data-r="${esc(r.id)}">Abrir</button></div></div>`;
  }).join('')}</div>`;
}
$('#recordar').onclick = e => {
  const a = e.target.closest('[data-rec]');
  if (a) { const r = st.r.find(x => x.id === a.dataset.rec); if (r) guardarCk(r.id, { ...ckDe(r), recordatorio: today() }, true); return; }
  const b = e.target.closest('button[data-r]'); if (b) { const r = st.r.find(x => x.id === b.dataset.r); if (r) openR(r); }
};

// ---------- Checklist de entrega y devolución ----------
const CK = window.CHECKLIST || [];
st.ckTab = 'entrega';
function openCk(r) {
  $('#ckBox').hidden = !r;
  if (!r) return;
  st.ck = JSON.parse(JSON.stringify(ckDe(r)));
  st.ckTab = r.fecha <= today() && ckDe(r).entrega ? 'devolucion' : 'entrega';
  renderCk();
}
function renderCk() {
  const tab = st.ckTab, d = st.ck[tab] || {}, items = d.items || {}, w = canWrite();
  document.querySelectorAll('[data-ck]').forEach(b => b.setAttribute('aria-pressed', b.dataset.ck === tab));
  $('#ckList').innerHTML = CK.map(([k, txt]) => `<label class="ckitem"><input type="checkbox" data-it="${esc(k)}" ${items[k] ? 'checked' : ''} ${w ? '' : 'disabled'}><span>${esc(txt)}</span></label>`).join('');
  $('#ck_nota').value = d.nota || ''; $('#ck_nota').disabled = !w;
  const n = CK.filter(([k]) => items[k]).length;
  $('#ckEstado').textContent = n === CK.length ? `✓ ${tab === 'entrega' ? 'Entrega' : 'Devolución'} completa${d.at ? ' (' + short(d.at) + ')' : ''}.` : `${n} de ${CK.length} revisados.` + (tab === 'devolucion' ? ' Si falta o se rompió algo, anotalo y retené el depósito.' : '');
}
let ckT;
async function guardarCk(id, ck, avisar) {
  const r = st.r.find(x => x.id === id); if (r) r.checklist = ck;
  const { error } = await sb.from('reservas').update({ checklist: ck }).eq('id', id);
  if (error) toast(/checklist/.test(error.message || '') ? 'Falta correr el SQL del checklist en Supabase.' : 'No se pudo guardar el checklist.');
  else if (avisar) render();
}
function ckCambio() {
  const tab = st.ckTab, d = st.ck[tab] = st.ck[tab] || { items: {} };
  d.items = d.items || {};
  document.querySelectorAll('#ckList [data-it]').forEach(i => { d.items[i.dataset.it] = i.checked; });
  d.nota = $('#ck_nota').value.trim(); d.at = today();
  renderCkEstado();
  clearTimeout(ckT); const id = st.editR, ck = JSON.parse(JSON.stringify(st.ck));
  ckT = setTimeout(() => guardarCk(id, ck), 500);
}
function renderCkEstado() {
  const d = st.ck[st.ckTab] || {}, items = d.items || {}, n = CK.filter(([k]) => items[k]).length;
  $('#ckEstado').textContent = n === CK.length ? `✓ ${st.ckTab === 'entrega' ? 'Entrega' : 'Devolución'} completa.` : `${n} de ${CK.length} revisados.` + (st.ckTab === 'devolucion' ? ' Si falta o se rompió algo, anotalo y retené el depósito.' : '');
}
$('#ckList').addEventListener('change', ckCambio);
$('#ck_nota').addEventListener('input', ckCambio);
$('#ckBox').addEventListener('click', e => { const b = e.target.closest('[data-ck]'); if (!b) return; st.ckTab = b.dataset.ck; renderCk(); });

// ---------- Plata: gastos y ganancia ----------
const CATS = ['Jardinero', 'Piletero', 'Limpieza', 'Luz', 'Agua', 'Gas', 'Internet', 'Impuestos (ABL, inmobiliario)', 'Mantenimiento y arreglos', 'Productos (cloro, limpieza)', 'Compras (muebles, camas, vajilla)', 'Publicidad', 'Otros'];
st.py = now.getFullYear(); st.pm = now.getMonth(); st.gastos = []; st.pagosMes = []; st.delG = null;
const mesKey = (y, m) => y + '-' + pad(m + 1);
async function loadPlata() {
  const desde = iso(new Date(st.py, st.pm - 5, 1)), hasta = iso(new Date(st.py, st.pm + 1, 0));
  const [g, p] = await Promise.all([
    sb.from('gastos').select('*').gte('fecha', desde).order('fecha'),
    sb.from('pagos').select('fecha,concepto,monto').gte('fecha', desde).order('fecha')
  ]);
  if (g.error) { $('#pFigs').innerHTML = `<div class="note">${/gastos/.test(g.error.message || '') ? 'Falta correr el SQL de gastos en Supabase.' : 'No se pudieron traer los gastos.'}</div>`; st.gastos = []; }
  else st.gastos = g.data.filter(x => x.fecha <= hasta);
  st.pagosMes = p.error ? [] : p.data.filter(x => x.fecha <= hasta);
  renderPlata();
}
function numsMes(y, m) {
  const k = mesKey(y, m);
  const fact = live().filter(r => r.estado === 'confirmada' && r.fecha.slice(0, 7) === k).reduce((s, r) => s + (Number(r.total) || 0), 0);
  const cobr = st.pagosMes.filter(x => x.fecha.slice(0, 7) === k && (x.concepto === 'sena' || x.concepto === 'saldo')).reduce((s, x) => s + Number(x.monto), 0);
  const gast = st.gastos.filter(x => x.fecha.slice(0, 7) === k).reduce((s, x) => s + Number(x.monto), 0);
  return { fact, cobr, gast, gan: fact - gast };
}
function renderPlata() {
  $('#pMes').textContent = 'Plata · ' + MES[st.pm] + ' ' + st.py;
  const n = numsMes(st.py, st.pm);
  $('#pFigs').innerHTML = [['Facturado', money(n.fact), ''], ['Cobrado (pagos cargados)', money(n.cobr), ''], ['Gastos', money(n.gast), ''], ['Ganancia', money(n.gan), n.gan < 0 ? 'neg' : 'gan']]
    .map(([l, v, c]) => `<div class="pfig ${c}"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  const meses = [...Array(6)].map((_, i) => { const d = new Date(st.py, st.pm - 5 + i, 1); return [d.getFullYear(), d.getMonth()]; });
  const vals = meses.map(([y, m]) => numsMes(y, m)), max = Math.max(1, ...vals.flatMap(v => [v.fact, v.gast]));
  $('#pBars').innerHTML = meses.map(([y, m], i) => { const v = vals[i];
    return `<div class="barrow"><span>${M3[m]}</span><div class="b"><i class="f" style="width:${v.fact / max * 100}%"></i><i class="g" style="width:${v.gast / max * 100}%"></i><small>${money(v.fact)} − ${money(v.gast)} = <b>${money(v.gan)}</b></small></div></div>`; }).join('')
    + '<div class="barkey"><span><i style="background:var(--band)"></i>Facturado</span><span><i style="background:#e0663a"></i>Gastos</span></div>';
  const k = mesKey(st.py, st.pm), gm = st.gastos.filter(x => x.fecha.slice(0, 7) === k);
  const qn = Object.fromEntries(st.q.map(q => [q.id, q.nombre]));
  $('#gList').innerHTML = gm.length ? gm.map(g => `<div class="gasto"><div><b>${esc(g.categoria)}</b> · ${money(g.monto)}${g.fijo ? ' <span class="tag">Fijo</span>' : ''}<small>${esc(short(g.fecha))} · ${esc(qn[g.quinta_id] || 'General')}${g.nota ? ' · ' + esc(g.nota) : ''}</small></div>
    <div class="acts2">${g.archivo ? `<button type="button" data-gver="${esc(g.id)}">Ver</button>` : ''}<button type="button" data-gdel="${esc(g.id)}">${st.delG === g.id ? '¿Seguro?' : 'Quitar'}</button></div></div>`).join('')
    : '<p class="pagos-vacio">Todavía no hay gastos cargados en este mes.</p>';
  $('#g_c').innerHTML = CATS.map(c => `<option>${esc(c)}</option>`).join('');
  $('#g_q').innerHTML = '<option value="">General (todas)</option>' + st.q.map(q => `<option value="${esc(q.id)}">${esc(q.nombre)}</option>`).join('');
  if (!$('#g_f').value || $('#g_f').value.slice(0, 7) !== k) $('#g_f').value = k === today().slice(0, 7) ? today() : k + '-01';
}
const pMove = d => { st.pm += d; if (st.pm < 0) { st.pm = 11; st.py--; } if (st.pm > 11) { st.pm = 0; st.py++; } loadPlata(); };
$('#pPrev').onclick = () => pMove(-1); $('#pNext').onclick = () => pMove(1);
$('#pHoy').onclick = () => { st.py = now.getFullYear(); st.pm = now.getMonth(); loadPlata(); };
$('#fG').onsubmit = async ev => {
  ev.preventDefault();
  const monto = +$('#g_m').value || 0, f = $('#g_file').files[0];
  if (!monto) { toast('Poné el monto.'); return; }
  const b = $('#g_add'); b.disabled = true; b.textContent = f ? 'Subiendo…' : 'Guardando…';
  try {
    let archivo = '';
    if (f) {
      const { blob, ext, type } = await achicar(f);
      archivo = `gastos/${$('#g_f').value}-${Date.now()}.${ext}`;
      const up = await sb.storage.from('comprobantes').upload(archivo, blob, { contentType: type });
      if (up.error) throw up.error;
    }
    const { error } = await sb.from('gastos').insert({ fecha: $('#g_f').value, categoria: $('#g_c').value, monto, quinta_id: $('#g_q').value || null,
      fijo: $('#g_fijo').checked, nota: $('#g_n').value.trim(), archivo });
    if (error) throw error;
    $('#g_m').value = ''; $('#g_n').value = ''; $('#g_file').value = ''; $('#g_fijo').checked = false;
    toast('Gasto agregado'); loadPlata();
  } catch (e) { toast('No se pudo guardar el gasto.'); }
  finally { b.disabled = false; b.textContent = '+ Agregar gasto'; }
};
$('#gFijos').onclick = async () => {
  const prev = new Date(st.py, st.pm - 1, 1), kp = mesKey(prev.getFullYear(), prev.getMonth()), k = mesKey(st.py, st.pm);
  const fijos = st.gastos.filter(g => g.fijo && g.fecha.slice(0, 7) === kp);
  const ya = st.gastos.filter(g => g.fecha.slice(0, 7) === k);
  const nuevos = fijos.filter(g => !ya.some(x => x.categoria === g.categoria && x.nota === g.nota && (x.quinta_id || '') === (g.quinta_id || '')))
    .map(g => ({ fecha: k + '-' + g.fecha.slice(8, 10), categoria: g.categoria, monto: g.monto, quinta_id: g.quinta_id, fijo: true, nota: g.nota }));
  if (!fijos.length) { toast(`No hay gastos fijos cargados en ${MES[prev.getMonth()]}.`); return; }
  if (!nuevos.length) { toast('Los gastos fijos de este mes ya están cargados.'); return; }
  const fixDia = nuevos.map(n => { const ult = new Date(st.py, st.pm + 1, 0).getDate(); if (+n.fecha.slice(8) > ult) n.fecha = k + '-' + pad(ult); return n; });
  const { error } = await sb.from('gastos').insert(fixDia);
  toast(error ? 'No se pudieron copiar.' : `Copiados ${nuevos.length} gastos fijos. Revisá si cambió algún monto.`); loadPlata();
};
$('#gList').onclick = async e => {
  const v = e.target.closest('[data-gver]');
  if (v) { const g = st.gastos.find(x => x.id === v.dataset.gver); if (!g) return; const win = window.open('', '_blank'); if (win) win.opener = null;
    const { data, error } = await sb.storage.from('comprobantes').createSignedUrl(g.archivo, 600);
    if (error || !data) { if (win) win.close(); toast('No se pudo abrir.'); return; } if (win) win.location = data.signedUrl; else location.href = data.signedUrl; return; }
  const d = e.target.closest('[data-gdel]'); if (!d) return;
  const g = st.gastos.find(x => x.id === d.dataset.gdel); if (!g) return;
  if (st.delG !== g.id) { st.delG = g.id; renderPlata(); return; }
  st.delG = null;
  if (g.archivo) await sb.storage.from('comprobantes').remove([g.archivo]);
  const { error } = await sb.from('gastos').delete().eq('id', g.id);
  toast(error ? 'No se pudo quitar.' : 'Gasto quitado'); loadPlata();
};

// ---------- Arranque ----------
sb.auth.onAuthStateChange((event, session) => { setTimeout(() => enter(session), 0); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// Exponer para pruebas locales.
window.__quintas = { st, render, enter };
})();
