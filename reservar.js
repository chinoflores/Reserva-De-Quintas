// Página pública: disponibilidad, precios y pedido de turno.
(() => {
'use strict';
const CFG = window.APP_CONFIG, PUB = CFG.publico || {};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const MES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const DIA = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const largo = s => { const d = parse(s); return DIA[d.getDay()] + ' ' + d.getDate() + ' de ' + MES[d.getMonth()]; };
const now = new Date(), HOY = iso(now), MAXD = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 365));
const st = { quintas: [], ocupados: new Set(), q: null, y: now.getFullYear(), m: now.getMonth(), sel: null };

// Textos y WhatsApp
$('#titulo').textContent = PUB.titulo || 'Quinta';
$('#bajada').textContent = PUB.bajada || '';
const PR = window.PRECIOS || {}, PRE = PR.meses || [], FER = new Set(PR.feriados || []), DEPM = PR.deposito || 0;
const plata = n => '$' + Number(n).toLocaleString('es-AR');
const corto = n => '$' + (n % 1000 === 0 ? n / 1000 + 'k' : Number(n).toLocaleString('es-AR'));
const DIAS_FINDE = [0, 5, 6];
function precioDia(k) {
  const t = PRE.find(p => p.mes === k.slice(0, 7)); if (!t) return null;
  const finde = DIAS_FINDE.includes(parse(k).getDay()) || FER.has(k);
  return { monto: finde ? t.finde : t.semana, finde, feriado: FER.has(k) };
}
const minPrecio = PRE.length ? Math.min(...PRE.map(p => p.semana)) : 0;
$('#horario').textContent = (PUB.horario || '') + (minPrecio ? ' · desde ' + plata(minPrecio) : '');
if (PRE.length) {
  $('#precios').hidden = false;
  const fer = m => [...FER].filter(f => f.startsWith(m)).map(f => parse(f).getDate()).join(', ');
  $('#tarifas').innerHTML = PRE.map(p => `<div class="tarifa"><h3>${esc(p.nombre)}</h3>
    <div class="row"><span>Lunes a jueves</span><b>${esc(plata(p.semana))}</b></div>
    <div class="row"><span>Viernes, sábado, domingo y feriados${fer(p.mes) ? ' <i style="font-style:normal;white-space:nowrap">(' + esc(fer(p.mes)) + ')</i>' : ''}</span><b>${esc(plata(p.finde))}</b></div></div>`).join('');
  if (DEPM) { $('#iDep').hidden = true; $('#depnote').hidden = false; $('#depnote').textContent = `Además se deja un depósito de garantía de ${plata(DEPM)}, que se devuelve al día siguiente si la casa queda ordenada y sin roturas.`; }
  $('#iPrecio').textContent = 'Desde ' + plata(minPrecio) + ' por día';
  $('#iPrecioTxt').textContent = 'Mirá la tabla de precios. Para otras fechas u horarios, consultanos.';
}
$('#iHorario').textContent = PUB.horario || 'Turno de 10 a 19 h';
const depTxt = PUB.deposito ?? 'Junto con la seña se deja un depósito de $100.000. Se devuelve al día siguiente si la casa queda ordenada y sin roturas.';
$('#iDep').hidden = !depTxt || !!(PRE.length && DEPM); $('#iDepTxt').textContent = depTxt;
$('#serv').innerHTML = (PUB.servicios || []).map(s => `<span>${esc(s)}</span>`).join('');
const waNum = String(PUB.whatsapp || '').replace(/\D/g, '');
const wa = txt => 'https://wa.me/' + waNum + '?text=' + encodeURIComponent(txt);
if (waNum) { $('#waTop').hidden = false; $('#waTop').href = wa(`Hola! Vi la página de la ${PUB.titulo || 'quinta'} y quería hacer una consulta.`); }

// Galería
function gallery() {
  const fotos = (PUB.fotos || {})[st.q?.orden] || (PUB.fotos || {})[1] || [];
  $('#fotos').hidden = !fotos.length;
  $('#gal').innerHTML = fotos.map(([src, alt], i) => `<button type="button" data-i="${i}" aria-label="Ver foto: ${esc(alt)}"><img src="${esc(src)}" alt="${esc(alt)}" loading="${i < 3 ? 'eager' : 'lazy'}"></button>`).join('');
  $('#gal').onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; const [src, alt] = fotos[+b.dataset.i]; $('#lbImg').src = src; $('#lbImg').alt = alt; $('#lbTxt').textContent = alt; $('#lb').hidden = false; };
}
const step = dir => { const g = $('#gal'); g.scrollBy({ left: dir * g.clientWidth * 0.8, behavior: 'smooth' }); };
$('#gPrev').onclick = () => step(-1); $('#gNext').onclick = () => step(1);
$('#lbX').onclick = () => $('#lb').hidden = true;
$('#lb').onclick = e => { if (e.target.id === 'lb') $('#lb').hidden = true; };
document.addEventListener('keydown', e => { if (e.key === 'Escape') $('#lb').hidden = true; if (e.key === 'ArrowLeft' && $('#lb').hidden) step(-1); if (e.key === 'ArrowRight' && $('#lb').hidden) step(1); });

// Calendario
function renderCal() {
  $('#tabs').hidden = st.quintas.length < 2;
  $('#tabs').innerHTML = st.quintas.map(q => `<button type="button" data-q="${esc(q.id)}" aria-pressed="${st.q && q.id === st.q.id}">${esc(q.nombre)}</button>`).join('');
  $('#mes').textContent = MES[st.m] + ' ' + st.y;
  $('#mPrev').disabled = st.y === now.getFullYear() && st.m === now.getMonth();
  const last = parse(MAXD); $('#mNext').disabled = st.y === last.getFullYear() && st.m === last.getMonth();
  const first = new Date(st.y, st.m, 1), off = (first.getDay() + 6) % 7, dim = new Date(st.y, st.m + 1, 0).getDate();
  let h = '<span></span>'.repeat(off);
  for (let d = 1; d <= dim; d++) {
    const k = iso(new Date(st.y, st.m, d));
    if (k < HOY || k > MAXD || !st.q) { h += `<span class="d">${d}</span>`; continue; }
    const occ = st.ocupados.has(st.q.id + '|' + k);
    h += occ ? `<span class="d ocupado" aria-label="${d}, ocupado">${d}<small>Ocupado</small></span>`
             : `<button type="button" class="d libre ${st.sel === k ? 'sel' : ''}" data-d="${k}" aria-label="${esc(largo(k))}, libre">${d}<small>${precioDia(k) ? esc(corto(precioDia(k).monto)) : 'Libre'}</small></button>`;
  }
  $('#days').innerHTML = h;
}
$('#mPrev').onclick = () => { st.m--; if (st.m < 0) { st.m = 11; st.y--; } renderCal(); };
$('#mNext').onclick = () => { st.m++; if (st.m > 11) { st.m = 0; st.y++; } renderCal(); };
$('#tabs').onclick = e => { const b = e.target.closest('[data-q]'); if (!b) return; st.q = st.quintas.find(q => q.id === b.dataset.q); st.sel = null; pickedTxt(); gallery(); renderCal(); };
$('#days').onclick = e => {
  const b = e.target.closest('[data-d]'); if (!b) return;
  st.sel = b.dataset.d; pickedTxt(); renderCal(); $('#fErr').hidden = true;
  if (window.matchMedia('(max-width:899px)').matches) $('#pedir').scrollIntoView({ behavior: 'smooth', block: 'start' });
  setTimeout(() => $('#f_n').focus({ preventScroll: true }), 400);
};
function pickedTxt() {
  const p = $('#picked');
  if (!st.sel) { p.className = 'picked none'; p.textContent = 'Elegí un día libre en el calendario'; $('#price').hidden = true; return; }
  p.className = 'picked';
  const pr = precioDia(st.sel), el = $('#price');
  el.hidden = false;
  el.innerHTML = pr ? `<b>${esc(plata(pr.monto))}</b> el día${pr.feriado ? ' (feriado)' : ''}${DEPM ? ` · más ${esc(plata(DEPM))} de depósito que se devuelve` : ''}` : 'Precio a consultar para esta fecha.';
  p.textContent = largo(st.sel).replace(/^./, c => c.toUpperCase()) + (st.quintas.length > 1 ? ' · ' + st.q.nombre : '');
}

// Datos
const sb = window.supabase ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }) : null;
async function load() {
  renderCal();
  if (!sb) { $('#calMsg').textContent = 'No se pudo cargar el calendario. Probá de nuevo en un rato.'; return; }
  const [q, o] = await Promise.all([sb.rpc('quintas_publicas'), sb.rpc('dias_ocupados', { desde: HOY, hasta: MAXD })]);
  if (q.error || o.error) { $('#calMsg').textContent = 'No se pudo cargar el calendario. Probá de nuevo en un rato' + (waNum ? ' o escribinos por WhatsApp.' : '.'); return; }
  st.quintas = q.data || [];
  st.ocupados = new Set((o.data || []).map(r => r.quinta_id + '|' + r.fecha));
  st.q = st.quintas[0] || null;
  if (!st.q) { $('#calLead').textContent = 'En este momento no estamos tomando reservas.'; $('#pedir').hidden = true; }
  gallery(); renderCal();
}

// Pedido
$('#f_h').onchange = () => { $('#f_hoL').hidden = $('#f_h').value !== 'otro'; };
const ERR = {
  ocupado: 'Ese día se acaba de ocupar. Elegí otro, por favor.',
  fecha_invalida: 'Elegí un día del calendario.',
  nombre_invalido: 'Escribí tu nombre y apellido.',
  telefono_invalido: 'Revisá el número de WhatsApp: tiene que tener la característica, por ejemplo 11 5555-1234.',
  limite: 'Recibimos varios pedidos desde este número. Escribinos por WhatsApp y lo vemos.',
  quinta_invalida: 'Esa quinta no está disponible ahora.'
};
$('#f').onsubmit = async ev => {
  ev.preventDefault();
  const err = t => { $('#fErr').textContent = t; $('#fErr').hidden = false; };
  if ($('#f_web').value) return; // casilla trampa para robots
  if (!st.sel) { err('Primero elegí un día libre en el calendario.'); $('#disponibilidad').scrollIntoView({ behavior: 'smooth' }); return; }
  const nombre = $('#f_n').value.trim(), tel = $('#f_t').value.trim();
  if (nombre.length < 3) return err(ERR.nombre_invalido);
  if (tel.replace(/\D/g, '').length < 8) return err(ERR.telefono_invalido);
  const otro = $('#f_h').value === 'otro';
  if (otro && !$('#f_ho').value.trim()) return err('Contanos qué horario necesitás.');
  if (!$('#f_ok').checked) return err('Para enviar el pedido tenés que aceptar el reglamento.');
  $('#fBtn').disabled = true; $('#fBtn').textContent = 'Enviando…'; $('#fErr').hidden = true;
  const args = { p_quinta: st.q.id, p_fecha: st.sel, p_nombre: nombre, p_telefono: tel, p_dni: $('#f_dni').value.trim(),
    p_personas: +$('#f_p').value || 0, p_motivo: $('#f_m').value, p_origen: $('#f_o').value,
    p_horario: otro ? $('#f_ho').value.trim() : '', p_mensaje: ['Aceptó el reglamento.', $('#f_msg').value.trim()].filter(Boolean).join(' ') };
  const { error } = sb ? await sb.rpc('solicitar_turno', args) : { error: { message: 'sin_conexion' } };
  $('#fBtn').disabled = false; $('#fBtn').textContent = 'Enviar pedido';
  if (error) {
    const code = Object.keys(ERR).find(k => (error.message || '').includes(k));
    if (code === 'ocupado') { st.ocupados.add(st.q.id + '|' + st.sel); st.sel = null; pickedTxt(); renderCal(); }
    return err(code ? ERR[code] : 'No se pudo enviar. Revisá tu conexión y probá de nuevo.');
  }
  const cuando = largo(args.p_fecha);
  const quien = PUB.contacto ? `${PUB.contacto} te va a escribir` : 'Te vamos a escribir';
  $('#doneTxt').textContent = `Pediste el ${cuando}${otro ? ' (' + args.p_horario + ')' : ', de 10 a 19 h'}. ${quien} al ${tel} para confirmarte y coordinar la seña.`;
  if (waNum) {
    $('#waDone').hidden = false;
    $('#waDone').href = wa(`Hola! Soy ${nombre}. Acabo de pedir el ${cuando}${otro ? ' (' + args.p_horario + ')' : ''} desde la página${args.p_personas ? ', somos ' + args.p_personas : ''}. ¿Cómo seguimos con la seña?`);
  }
  $('#f').hidden = true; $('#done').hidden = false;
  $('#pedir').scrollIntoView({ behavior: 'smooth', block: 'start' });
};
$('#otro').onclick = () => { $('#f').reset(); $('#f_hoL').hidden = true; st.sel = null; pickedTxt(); renderCal(); $('#done').hidden = true; $('#f').hidden = false; $('#disponibilidad').scrollIntoView({ behavior: 'smooth' }); };

load();
})();
