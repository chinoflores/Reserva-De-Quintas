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
  $('#nueva').hidden = !canWrite();
  $('#hint').hidden = !canWrite();
  show('#app');
  route();
  await loadAll();
  subscribe();
}

async function loadAll() {
  const desde = iso(new Date(now.getFullYear() - 1, now.getMonth(), 1));
  const [q, r] = await Promise.all([
    sb.from('quintas').select('*').order('orden'),
    sb.from('reservas').select('*').gte('fecha', desde).order('fecha').order('hora_inicio')
  ]);
  if (q.error || r.error) { $('#msg').innerHTML = '<div class="note">No se pudieron traer los datos. Revisá la conexión.</div>'; return; }
  $('#msg').innerHTML = '';
  st.q = q.data; st.r = r.data;
  if (isAdmin()) await loadMembers();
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
  const fam = location.hash === '#familia' && isAdmin();
  $('#vCal').hidden = fam; $('#vFam').hidden = !fam;
  $('#tabCal').setAttribute('aria-current', fam ? 'false' : 'page');
  $('#tabFam').setAttribute('aria-current', fam ? 'page' : 'false');
}
window.addEventListener('hashchange', route);

function render() { renderFigs(); renderCal(); renderSide(); renderFam(); }

function renderFigs() {
  const a = iso(new Date(st.y, st.m, 1)), b = iso(new Date(st.y, st.m + 1, 0)), t = today();
  const mes = live().filter(r => r.fecha >= a && r.fecha <= b);
  const fact = mes.filter(r => r.estado === 'confirmada').reduce((s, r) => s + (Number(r.total) || 0), 0);
  const deb = live().filter(r => r.estado === 'confirmada' && r.fecha >= t).reduce((s, r) => s + saldo(r), 0);
  const cons = live().filter(r => r.estado === 'consulta' && r.fecha >= t).length;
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
  live().filter(r => !st.hide.has(r.quinta_id)).forEach(r => (byDay[r.fecha] = byDay[r.fecha] || []).push(r));
  const ord = r => (qById(r.quinta_id)?.orden ?? 99) * 10000 + mins(r.hora_inicio);
  let h = '';
  for (let i = 0; i < total; i++) {
    const d = new Date(st.y, st.m, 1 - off + i), k = iso(d), col = i % 7;
    const pills = (byDay[k] || []).sort((x, y) => ord(x) - ord(y)).map(r => {
      const q = qById(r.quinta_id);
      return `<span class="pill ${r.estado === 'consulta' ? 'consulta' : ''}" style="--c:${qColor(q)}" data-r="${esc(r.id)}" title="${esc(q?.nombre)} · ${esc(hm(r.hora_inicio))} a ${esc(hm(r.hora_fin))} · ${esc(r.nombre)}"><b>${esc(hShort(r.hora_inicio))}–${esc(hShort(r.hora_fin))}</b> ${esc(r.nombre)}</span>`;
    }).join('');
    h += `<div class="day ${d.getMonth() !== st.m ? 'out' : ''} ${col > 4 ? 'we' : ''} ${k === t ? 'today' : ''} ${k < t ? 'past' : ''}" data-d="${k}"><span class="n"><span>${d.getDate()}</span></span>${pills}</div>`;
  }
  $('#grid').innerHTML = h;
}

function renderSide() {
  const t = today();
  // Depósitos cobrados de turnos que ya pasaron (o son hoy): toca revisar la casa y devolver.
  const dev = live().filter(r => r.deposito_estado === 'cobrado' && Number(r.deposito) > 0 && r.fecha <= t).sort((a, b) => a.fecha < b.fecha ? -1 : 1);
  $('#devolver').innerHTML = dev.length ? `<div class="devbox"><h3>Depósitos para devolver</h3><p>Si la casa quedó en orden, devolvé el depósito y marcalo acá.</p>${dev.map(r => `
    <div class="devrow"><div><b>${esc(r.nombre)}</b> · ${money(r.deposito)}<small>Turno del ${esc(short(r.fecha))} · ${esc(qById(r.quinta_id)?.nombre || '')}${r.telefono ? ' · ' + esc(r.telefono) : ''}</small></div>
      ${canWrite() ? `<div class="acts2"><button type="button" class="ok2" data-dev="${esc(r.id)}">Devuelto</button><button type="button" class="ret" data-r="${esc(r.id)}">Retener</button></div>` : '<span></span>'}</div>`).join('')}</div>` : '';
  const up = live().filter(r => r.fecha >= t).sort((a, b) => (a.fecha + hm(a.hora_inicio)) < (b.fecha + hm(b.hora_inicio)) ? -1 : 1).slice(0, 10);
  $('#prox').innerHTML = up.length ? up.map(r => {
    const q = qById(r.quinta_id), sd = saldo(r);
    return `<button type="button" class="card" style="--c:${qColor(q)}" data-r="${esc(r.id)}">
      <span class="when">${esc(short(r.fecha))} · ${esc(hm(r.hora_inicio))} a ${esc(hm(r.hora_fin))}</span>${r.estado === 'consulta' ? '<span class="tag">Consulta</span>' : ''}${r.creado_por === 'web' ? '<span class="tag web">Pedido web</span>' : ''}
      <span class="line"><span>${esc(r.nombre)}</span>${sd > 0 ? `<span class="debe">Debe ${money(sd)}</span>` : (Number(r.total) ? '<span class="ok">Pagado</span>' : '')}</span>
      <small>${esc(q?.nombre || 'Sin quinta')}${r.personas ? ' · ' + esc(r.personas) + ' personas' : ''}${r.telefono ? ' · ' + esc(r.telefono) : ''}</small>
      ${r.estado === 'confirmada' && Number(r.deposito) > 0 && r.deposito_estado === 'pendiente' ? `<small class="debe">Falta cobrar el depósito de ${money(r.deposito)}</small>` : ''}</button>`;
  }).join('') : `<div class="empty">No hay turnos próximos.${canWrite() ? ' Tocá un día del calendario para cargar el primero.' : ''}</div>`;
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
  const a = $('#r_hi').value, b = $('#r_hf').value;
  $('#presets').innerHTML = CFG.turnos.map(([d, h, n], i) => `<button type="button" data-p="${i}" aria-pressed="${a === d && b === h}">${esc(n)} ${esc(hShort(d))} a ${esc(hShort(h))}</button>`).join('');
}
function calcForm() {
  const a = $('#r_hi').value, b = $('#r_hf').value;
  const dur = a && b && b > a ? (mins(b) - mins(a)) / 60 : 0;
  $('#r_dur').textContent = dur ? `Turno de ${String(dur).replace('.', ',')} ${dur === 1 ? 'hora' : 'horas'}` : 'Elegí el horario';
  $('#r_saldo').textContent = money(Math.max((+$('#r_tot').value || 0) - (+$('#r_pag').value || 0), 0));
  st.confirmOverlap = false; $('#r_w').hidden = true; $('#r_s').textContent = 'Guardar';
  $('#r_depnL').hidden = $('#r_depe').value !== 'retenido' && !$('#r_depn').value;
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
  calcForm(); $('#ovR').hidden = false;
}
const closeR = () => { $('#ovR').hidden = true; st.editR = null; };
async function saveR(ev) {
  ev.preventDefault(); if (!canWrite()) return;
  const o = { quinta_id: $('#r_q').value, fecha: $('#r_f').value, hora_inicio: $('#r_hi').value, hora_fin: $('#r_hf').value,
    nombre: $('#r_n').value.trim(), telefono: $('#r_t').value.trim(), dni: $('#r_dni').value.trim(),
    personas: +$('#r_p').value || 0, total: +$('#r_tot').value || 0, pagado: +$('#r_pag').value || 0,
    estado: $('#r_e').value, origen: $('#r_o').value, notas: $('#r_no').value.trim(),
    deposito: +$('#r_dep').value || 0, deposito_estado: $('#r_depe').value, deposito_nota: $('#r_depn').value.trim() };
  const w = $('#r_w'); const warn = t => { w.textContent = t; w.hidden = false; };
  if (!o.nombre || !o.fecha || !o.hora_inicio || !o.hora_fin) return warn('Completá nombre, día y horario.');
  if (o.hora_fin <= o.hora_inicio) return warn('La hora de fin tiene que ser después de la de inicio.');
  if (o.estado !== 'cancelada' && !st.confirmOverlap) {
    const c = live().find(r => r.id !== st.editR && r.quinta_id === o.quinta_id && r.fecha === o.fecha && mins(r.hora_inicio) < mins(o.hora_fin) && mins(o.hora_inicio) < mins(r.hora_fin));
    if (c) { st.confirmOverlap = true; $('#r_s').textContent = 'Guardar igual'; return warn(`Ojo: se pisa con ${c.nombre} (${hm(c.hora_inicio)} a ${hm(c.hora_fin)}). Si igual querés guardarlo, tocá «Guardar igual».`); }
  }
  $('#r_s').disabled = true;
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
    if (!window.XLSX) await loadScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
    const [q, r] = await Promise.all([
      sb.from('quintas').select('*').order('orden'),
      sb.from('reservas').select('*').order('fecha').order('hora_inicio')
    ]);
    if (q.error || r.error) throw new Error('datos');
    const qn = Object.fromEntries(q.data.map(x => [x.id, x.nombre]));
    const EST = { consulta: 'Consulta', confirmada: 'Confirmada', cancelada: 'Cancelada' };
    const DEP = { pendiente: 'Sin cobrar', cobrado: 'Cobrado', devuelto: 'Devuelto', retenido: 'Retenido' };
    const rows = r.data.map(x => ({
      'Quinta': qn[x.quinta_id] || '', 'Fecha': parse(x.fecha), 'Desde': hm(x.hora_inicio), 'Hasta': hm(x.hora_fin),
      'Nombre': x.nombre, 'Teléfono': x.telefono, 'DNI': x.dni, 'Personas': Number(x.personas) || 0,
      'Total': Number(x.total) || 0, 'Pagado': Number(x.pagado) || 0, 'Saldo': saldo(x),
      'Estado': EST[x.estado] || x.estado,
      'Depósito': Number(x.deposito) || 0, 'Depósito: estado': DEP[x.deposito_estado] || x.deposito_estado || '', 'Depósito: nota': x.deposito_nota || '',
      'Cómo nos encontró': x.origen, 'Notas': x.notas,
      'Cargado por': x.creado_por, 'Cargado el': x.created_at ? new Date(x.created_at) : ''
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows, { cellDates: true, dateNF: 'dd/mm/yyyy' });
    ws['!cols'] = [14, 12, 8, 8, 24, 16, 12, 10, 12, 12, 12, 12, 12, 14, 30, 20, 40, 26, 18].map(w => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws, 'Turnos');
    const ws2 = XLSX.utils.json_to_sheet(q.data.map(x => ({ 'Quinta': x.nombre, 'Estado': x.estado })));
    XLSX.utils.book_append_sheet(wb, ws2, 'Quintas');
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
  const rs = live().filter(r => r.fecha === d.dataset.d); if (rs.length) openR(rs[0]);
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
$('#prox').onclick = e => { const b = e.target.closest('[data-r]'); if (b) { const r = st.r.find(x => x.id === b.dataset.r); if (r) openR(r); } };
$('#qlist').onclick = e => { const b = e.target.closest('[data-eq]'); if (b) openQ(qById(b.dataset.eq)); };
$('#presets').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; const [d, h] = CFG.turnos[+b.dataset.p]; $('#r_hi').value = d; $('#r_hf').value = h; calcForm(); };
['#r_hi', '#r_hf', '#r_tot', '#r_pag', '#r_q', '#r_f', '#r_e', '#r_depe'].forEach(s => $(s).addEventListener('input', calcForm));
$('#fR').onsubmit = saveR; $('#r_x').onclick = closeR; $('#r_del').onclick = delR;
$('#fQ').onsubmit = saveQ; $('#q_x').onclick = () => $('#ovQ').hidden = true;
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeR(); $('#ovQ').hidden = true; } });
$('#ovR').addEventListener('click', e => { if (e.target.id === 'ovR') closeR(); });
$('#ovQ').addEventListener('click', e => { if (e.target.id === 'ovQ') $('#ovQ').hidden = true; });

// ---------- Arranque ----------
sb.auth.onAuthStateChange((event, session) => { setTimeout(() => enter(session), 0); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// Exponer para pruebas locales.
window.__quintas = { st, render, enter };
})();
