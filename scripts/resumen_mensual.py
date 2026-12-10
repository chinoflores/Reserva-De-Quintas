"""Resumen mensual de las quintas.

Lo corre la tarea automática de GitHub el día 1 de cada mes (o a mano, desde Actions).
Lee la base de Supabase, arma dos Excel (resumen del mes y copia completa), junta los
comprobantes del mes en un zip y manda todo por mail.

Variables (se cargan como Secrets en GitHub, nunca en el código):
  SUPABASE_SECRET_KEY   clave secreta de Supabase (sb_secret_...)
  GMAIL_USER            la cuenta de Gmail que manda el mail
  GMAIL_APP_PASSWORD    contraseña de aplicación de esa cuenta
  MAIL_TO               a quién le llega (varios separados por coma)
Opcionales: SUPABASE_URL, MES (AAAA-MM; vacío = mes anterior), DRY_RUN=1 (no manda,
guarda los archivos en ./salida), SMTP_HOST/SMTP_PORT/SMTP_SSL (para pruebas).
"""
import datetime as dt
import io
import json
import os
import smtplib
import sys
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from collections import Counter, defaultdict
from email.message import EmailMessage
from html import escape

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment

URL = os.environ.get("SUPABASE_URL", "https://cpxfnlzswylrixxfhdtw.supabase.co").strip().rstrip("/")
# .strip(): al pegar un Secret es fácil que se cuele un Enter o un espacio al final.
KEY = os.environ.get("SUPABASE_SECRET_KEY", "").strip()
GMAIL_USER = os.environ.get("GMAIL_USER", "").strip()
GMAIL_PASS = os.environ.get("GMAIL_APP_PASSWORD", "").replace(" ", "").strip()
MAIL_TO = os.environ.get("MAIL_TO", "").strip()
DRY = os.environ.get("DRY_RUN") == "1"
MAX_ADJUNTOS = 18 * 1024 * 1024  # Gmail acepta 25 MB; dejamos margen.

MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
         "septiembre", "octubre", "noviembre", "diciembre"]
EST = {"consulta": "Consulta", "confirmada": "Confirmada", "cancelada": "Cancelada"}
DEP = {"pendiente": "Sin cobrar", "cobrado": "Cobrado", "devuelto": "Devuelto", "retenido": "Retenido"}
CONC = {"sena": "Seña", "saldo": "Saldo", "deposito": "Depósito", "devolucion": "Devolución depósito", "otro": "Otro"}
MED = {"transferencia": "Transferencia", "mercadopago": "Mercado Pago", "efectivo": "Efectivo", "otro": "Otro"}


def hoy_ar():
    return (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=3)).date()


def mes_objetivo():
    m = os.environ.get("MES", "").strip()
    if m:
        y, mm = map(int, m.split("-"))
        return y, mm
    h = hoy_ar().replace(day=1) - dt.timedelta(days=1)
    return h.year, h.month


# ---------- Supabase ----------
def _get(path, binary=False):
    """GET a Supabase con la clave secreta. Prueba primero solo con 'apikey' y, si el
    servidor la rechaza, repite agregando 'Authorization'."""
    last, last_msg = None, ""
    for headers in ({"apikey": KEY}, {"apikey": KEY, "Authorization": f"Bearer {KEY}"}):
        req = urllib.request.Request(URL + path, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
                return data if binary else json.loads(data)
        except urllib.error.HTTPError as e:
            last = e
            try:
                detalle = e.read().decode("utf-8", "replace")[:300]
            except Exception:
                detalle = ""
            last_msg = f"Supabase respondió {e.code} en {path.split('?')[0]}: {detalle}"
            if e.code not in (401, 403):
                print(last_msg)
                raise
    print(last_msg)
    if last.code == 401:
        print("→ La clave secreta no es válida: puede estar mal copiada, incompleta o haber sido borrada en Supabase.")
    raise last


def tabla(nombre, orden="id"):
    filas, desde, paso = [], 0, 1000
    while True:
        q = urllib.parse.urlencode({"select": "*", "order": orden, "offset": desde, "limit": paso})
        lote = _get(f"/rest/v1/{nombre}?{q}")
        filas += lote
        if len(lote) < paso:
            return filas
        desde += paso


def archivo(path):
    return _get("/storage/v1/object/comprobantes/" + urllib.parse.quote(path), binary=True)


# ---------- Utilidades ----------
def f(s):
    return dt.date.fromisoformat(s) if s else None


def fin(r):
    return r.get("fecha_fin") or r["fecha"]


def plata(n):
    return "$ " + f"{int(round(float(n or 0))):,}".replace(",", ".")


def corto(s):
    d = f(s)
    return f"{d.day}/{d.month}" if d else ""


def hoja(wb, titulo, cabecera, filas, anchos, primera=False):
    ws = wb.active if primera else wb.create_sheet()
    ws.title = titulo
    ws.append(cabecera)
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="1D6B3C")
        c.alignment = Alignment(vertical="center")
    for fila in filas:
        ws.append(fila)
        # Un nombre que empiece con «=» no se tiene que ejecutar como fórmula al abrir el Excel.
        for c in ws[ws.max_row]:
            if isinstance(c.value, str) and c.value[:1] in "=+-@":
                c.data_type = "s"
    for i, w in enumerate(anchos):
        ws.column_dimensions[ws.cell(1, i + 1).column_letter].width = w
    for col in ws.iter_cols(min_row=2):
        for c in col:
            if isinstance(c.value, dt.date):
                c.number_format = "dd/mm/yyyy"
            elif isinstance(c.value, (int, float)) and abs(c.value) >= 1000:
                c.number_format = "#,##0"
    ws.freeze_panes = "A2"
    return ws


def fila_turno(r, qn):
    return [qn.get(r["quinta_id"], ""), f(r["fecha"]), (r.get("hora_inicio") or "")[:5], f(fin(r)),
            (r.get("hora_fin") or "")[:5], r.get("nombre", ""), r.get("telefono", ""), r.get("dni", ""),
            r.get("personas") or 0, float(r.get("total") or 0), float(r.get("pagado") or 0),
            max(float(r.get("total") or 0) - float(r.get("pagado") or 0), 0), EST.get(r.get("estado"), r.get("estado")),
            float(r.get("deposito") or 0), DEP.get(r.get("deposito_estado"), r.get("deposito_estado") or ""),
            r.get("deposito_nota", ""), r.get("origen", ""), "Página web" if r.get("creado_por") == "web" else r.get("creado_por", ""),
            r.get("notas", "")]


CAB_TURNOS = ["Quinta", "Desde", "Hora", "Hasta", "Hora", "Nombre", "Teléfono", "DNI", "Personas", "Total", "Pagado",
              "Saldo", "Estado", "Depósito", "Depósito: estado", "Depósito: nota", "Cómo nos encontró", "Cargado por", "Notas"]
ANCHO_TURNOS = [16, 12, 7, 12, 7, 24, 16, 12, 9, 12, 12, 12, 12, 12, 16, 26, 20, 20, 40]


def main():
    if not KEY:
        sys.exit("Falta SUPABASE_SECRET_KEY")
    # Chequeos de la clave sin mostrarla.
    if "•" in KEY or "*" in KEY:
        sys.exit("La clave tiene puntitos o asteriscos: se copió la versión oculta. Copiala con el botón de copiar de Supabase.")
    if KEY.startswith("sb_publishable_"):
        sys.exit("Esa es la clave PÚBLICA (sb_publishable_). Hace falta la SECRETA, la que empieza con sb_secret_.")
    if not (KEY.startswith("sb_secret_") or KEY.startswith("eyJ")):
        sys.exit("La clave no tiene el formato esperado: tiene que empezar con sb_secret_.")
    print(f"Clave secreta con formato correcto ({len(KEY)} caracteres).")
    y, m = mes_objetivo()
    ini = dt.date(y, m, 1)
    fin_mes = (ini.replace(day=28) + dt.timedelta(days=4)).replace(day=1) - dt.timedelta(days=1)
    nombre_mes = f"{MESES[m - 1]} {y}"
    print(f"Armando el resumen de {nombre_mes}…")

    quintas = tabla("quintas", "orden")
    reservas = tabla("reservas", "fecha")
    pagos = tabla("pagos", "fecha")
    try:
        familia = tabla("members", "created_at")
    except Exception:
        familia = []
    try:
        gastos = tabla("gastos", "fecha")
    except Exception:
        gastos = []
    qn = {q["id"]: q["nombre"] for q in quintas}
    res_id = {r["id"]: r for r in reservas}

    en_mes = [r for r in reservas if f(r["fecha"]) <= fin_mes and f(fin(r)) >= ini]
    activos = [r for r in en_mes if r.get("estado") != "cancelada"]
    conf = [r for r in activos if r.get("estado") == "confirmada"]
    empiezan = [r for r in conf if ini <= f(r["fecha"]) <= fin_mes]
    pag_mes = [p for p in pagos if ini <= f(p["fecha"]) <= fin_mes]

    dias = defaultdict(set)
    for r in conf:
        d = max(f(r["fecha"]), ini)
        while d <= min(f(fin(r)), fin_mes):
            dias[r["quinta_id"]].add(d)
            d += dt.timedelta(days=1)

    facturado = sum(float(r.get("total") or 0) for r in empiezan)
    cobrado = sum(float(p["monto"]) for p in pag_mes if p["concepto"] in ("sena", "saldo"))
    dep_in = sum(float(p["monto"]) for p in pag_mes if p["concepto"] == "deposito")
    dep_out = sum(float(p["monto"]) for p in pag_mes if p["concepto"] == "devolucion")
    falta = [(r, float(r.get("total") or 0) - float(r.get("pagado") or 0)) for r in empiezan
             if float(r.get("total") or 0) - float(r.get("pagado") or 0) > 0]
    web = [r for r in reservas if r.get("creado_por") == "web" and r.get("created_at", "")[:7] == f"{y}-{m:02d}"]
    web_ok = [r for r in web if r.get("estado") == "confirmada"]
    canal = Counter((r.get("origen") or "Sin dato") for r in empiezan)
    medios = Counter()
    for p in pag_mes:
        if p["concepto"] in ("sena", "saldo"):
            medios[MED.get(p["medio"], p["medio"])] += float(p["monto"])
    dep_en_mano = sum(float(r.get("deposito") or 0) for r in reservas
                      if r.get("deposito_estado") == "cobrado" and r.get("estado") != "cancelada")

    gas_mes = [g for g in gastos if ini <= f(g["fecha"]) <= fin_mes]
    total_gastos = sum(float(g["monto"]) for g in gas_mes)
    por_cat = Counter()
    for g in gas_mes:
        por_cat[g["categoria"]] += float(g["monto"])

    filas_resumen = [
        ["Turnos confirmados en el mes", len(conf)],
        *[[f"Días ocupados · {qn.get(q, '')}", len(s)] for q, s in dias.items()],
        ["Facturado (turnos que empiezan en el mes)", facturado],
        ["Cobrado en el mes (señas y saldos)", cobrado],
        *[[f"   · {k}", v] for k, v in medios.most_common()],
        ["Falta cobrar de turnos del mes", sum(x for _, x in falta)],
        ["Gastos del mes", total_gastos],
        *[[f"   · {k}", v] for k, v in por_cat.most_common()],
        ["Ganancia (facturado − gastos)", facturado - total_gastos],
        ["Depósitos cobrados en el mes", dep_in],
        ["Depósitos devueltos en el mes", dep_out],
        ["Depósitos en mano hoy (para devolver)", dep_en_mano],
        ["Consultas recibidas por la página", len(web)],
        ["   · de esas, confirmadas", len(web_ok)],
        *[[f"Clientes por {k}", v] for k, v in canal.most_common()],
    ]

    # Excel del mes
    wb = Workbook()
    ws = hoja(wb, "Resumen", [f"Resumen de {nombre_mes}", ""], filas_resumen, [46, 16], primera=True)
    hoja(wb, "Turnos del mes", CAB_TURNOS, [fila_turno(r, qn) for r in sorted(en_mes, key=lambda r: r["fecha"])], ANCHO_TURNOS)
    hoja(wb, "Pagos del mes", ["Fecha", "Turno de", "Turno del", "Qué es", "Cómo", "Monto", "Comprobante", "Nota"],
         [[f(p["fecha"]), res_id.get(p["reserva_id"], {}).get("nombre", ""), f(res_id.get(p["reserva_id"], {}).get("fecha")),
           CONC.get(p["concepto"], p["concepto"]), MED.get(p["medio"], p["medio"]), float(p["monto"]),
           "Sí (en el zip)" if p.get("archivo") else "No", p.get("nota", "")] for p in pag_mes],
         [12, 24, 12, 18, 16, 12, 16, 30])
    hoja(wb, "Gastos del mes", ["Fecha", "Qué", "Monto", "Quinta", "Fijo", "Detalle"],
         [[f(g["fecha"]), g["categoria"], float(g["monto"]), qn.get(g.get("quinta_id"), "General"), "Sí" if g.get("fijo") else "No", g.get("nota", "")] for g in gas_mes],
         [12, 26, 12, 18, 6, 30])
    b_mes = io.BytesIO(); wb.save(b_mes)

    # Copia completa
    wb2 = Workbook()
    hoja(wb2, "Turnos", CAB_TURNOS, [fila_turno(r, qn) for r in reservas], ANCHO_TURNOS, primera=True)
    hoja(wb2, "Pagos", ["Fecha", "Turno de", "Turno del", "Qué es", "Cómo", "Monto", "Archivo", "Nota", "Cargado por"],
         [[f(p["fecha"]), res_id.get(p["reserva_id"], {}).get("nombre", ""), f(res_id.get(p["reserva_id"], {}).get("fecha")),
           CONC.get(p["concepto"], p["concepto"]), MED.get(p["medio"], p["medio"]), float(p["monto"]),
           p.get("archivo", ""), p.get("nota", ""), p.get("creado_por", "")] for p in pagos],
         [12, 24, 12, 18, 16, 12, 40, 30, 24])
    hoja(wb2, "Gastos", ["Fecha", "Qué", "Monto", "Quinta", "Fijo", "Detalle", "Archivo"],
         [[f(g["fecha"]), g["categoria"], float(g["monto"]), qn.get(g.get("quinta_id"), "General"), "Sí" if g.get("fijo") else "No", g.get("nota", ""), g.get("archivo", "")] for g in gastos],
         [12, 26, 12, 18, 6, 30, 30])
    hoja(wb2, "Quintas", ["Quinta", "Estado", "Orden"], [[q["nombre"], q["estado"], q["orden"]] for q in quintas], [24, 14, 8])
    if familia:
        hoja(wb2, "Familia", ["Nombre", "Mail", "Permiso"], [[x.get("nombre", ""), x["email"], x["role"]] for x in familia], [20, 32, 14])
    b_all = io.BytesIO(); wb2.save(b_all)

    # Comprobantes del mes
    b_zip, n_comp, fallidos = io.BytesIO(), 0, []
    with zipfile.ZipFile(b_zip, "w", zipfile.ZIP_DEFLATED) as z:
        for g in gas_mes:
            if not g.get("archivo"):
                continue
            ext = g["archivo"].rsplit(".", 1)[-1]
            nom = "".join(c for c in f"Gasto {g['fecha']} {g['categoria']} {int(float(g['monto']))}.{ext}" if c.isalnum() or c in " .-_áéíóúÁÉÍÓÚñÑ").strip()
            try:
                z.writestr(nom, archivo(g["archivo"]))
                n_comp += 1
            except Exception as e:
                fallidos.append(f"{nom} ({e})")
        for p in pag_mes:
            if not p.get("archivo"):
                continue
            r = res_id.get(p["reserva_id"], {})
            ext = p["archivo"].rsplit(".", 1)[-1]
            nom = f"{p['fecha']} {CONC.get(p['concepto'], p['concepto'])} {r.get('nombre', '')} {int(float(p['monto']))}.{ext}"
            nom = "".join(c for c in nom if c.isalnum() or c in " .-_áéíóúÁÉÍÓÚñÑ").strip()
            try:
                z.writestr(nom, archivo(p["archivo"]))
                n_comp += 1
            except Exception as e:
                fallidos.append(f"{nom} ({e})")

    adjuntos = [(f"Resumen {nombre_mes}.xlsx", b_mes.getvalue()),
                (f"Copia completa {hoy_ar().isoformat()}.xlsx", b_all.getvalue())]
    nota_zip = ""
    if n_comp:
        tam = len(b_zip.getvalue())
        if sum(len(a[1]) for a in adjuntos) + tam <= MAX_ADJUNTOS:
            adjuntos.append((f"Comprobantes {nombre_mes}.zip", b_zip.getvalue()))
            nota_zip = f"{n_comp} comprobantes adjuntos en el zip."
        else:
            nota_zip = f"Los {n_comp} comprobantes pesan {tam // 1048576} MB y no entran en un mail: siguen guardados en la app."
    if fallidos:
        nota_zip += f" No se pudieron bajar {len(fallidos)}."

    # Mail
    filas_html = "".join(
        f"<tr><td style='padding:6px 12px 6px 0;border-bottom:1px solid #e3e9e5'>{escape(str(a))}</td>"
        f"<td style='padding:6px 0;border-bottom:1px solid #e3e9e5;text-align:right;font-weight:600'>"
        f"{escape(plata(b) if isinstance(b, float) else str(b))}</td></tr>" for a, b in filas_resumen)
    pend = "".join(f"<li>{escape(r['nombre'])} ({corto(r['fecha'])}): {plata(x)}</li>" for r, x in falta)
    html = f"""<div style="font-family:Arial,sans-serif;color:#10231a;max-width:560px">
<h2 style="color:#1d6b3c;margin:0 0 4px">Quintas · {escape(nombre_mes.capitalize())}</h2>
<p style="margin:0 0 16px;color:#56695e">Resumen automático del mes.</p>
<table style="border-collapse:collapse;width:100%;font-size:15px">{filas_html}</table>
{f'<h3 style="margin:20px 0 6px">Falta cobrar</h3><ul>{pend}</ul>' if pend else ''}
<p style="margin-top:20px;font-size:14px;color:#56695e">Adjuntos: el Excel del mes y una <b>copia completa</b> de todas las reservas y pagos (guardala: es el respaldo). {escape(nota_zip)}</p>
</div>"""

    msg = EmailMessage()
    msg["Subject"] = f"Quintas · Resumen de {nombre_mes}"
    msg["From"] = GMAIL_USER or "quintas@localhost"
    msg["To"] = ", ".join(x.strip() for x in (MAIL_TO or msg["From"]).split(",") if x.strip())
    msg.set_content(f"Resumen de {nombre_mes}.\n\n" + "\n".join(f"{a}: {plata(b) if isinstance(b, float) else b}" for a, b in filas_resumen))
    msg.add_alternative(html, subtype="html")
    for nombre, datos in adjuntos:
        tipo = ("application", "zip") if nombre.endswith(".zip") else ("application", "vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        msg.add_attachment(datos, maintype=tipo[0], subtype=tipo[1], filename=nombre)

    if DRY:
        os.makedirs("salida", exist_ok=True)
        for nombre, datos in adjuntos:
            open(os.path.join("salida", nombre), "wb").write(datos)
        open(os.path.join("salida", "mail.html"), "w").write(html)
        print("Prueba en seco: archivos en ./salida")
    host = os.environ.get("SMTP_HOST", "smtp.gmail.com")
    if not DRY or os.environ.get("SMTP_HOST"):
        port = int(os.environ.get("SMTP_PORT", "465"))
        if os.environ.get("SMTP_SSL", "1") == "1":
            with smtplib.SMTP_SSL(host, port) as s:
                s.login(GMAIL_USER, GMAIL_PASS)
                s.send_message(msg)
        else:
            with smtplib.SMTP(host, port) as s:
                s.send_message(msg)
        print(f"Mail enviado a {msg['To']}")
    print(f"Listo: {len(conf)} turnos, {plata(facturado)} facturado, {n_comp} comprobantes.")


if __name__ == "__main__":
    main()
