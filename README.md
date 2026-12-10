# Reservas de las quintas

App web instalable para que la familia vea y cargue los turnos de las quintas.
Se publica gratis con GitHub Pages y guarda los datos en Supabase.

- **Página:** https://chinoflores.github.io/Reserva-De-Quintas/
- **Datos:** proyecto de Supabase `cpxfnlzswylrixxfhdtw`
- **Ingreso:** con cuenta de Google, solo para los mails cargados en la pantalla «Familia».

## Puesta en marcha (una sola vez)

### 1. Crear la base en Supabase
1. Abrí `supabase/schema.sql` y cambiá `TU_MAIL@gmail.com` por tu mail de Google.
2. En Supabase entrá en **SQL Editor → New query**, pegá el archivo entero y tocá **Run**.
   Se crean las tablas, los permisos y las dos quintas de ejemplo, y quedás como administrador.
   Si lo corrés de nuevo no se borra nada.

### 2. Activar «Entrar con Google»
**En Google Cloud** (console.cloud.google.com, con tu cuenta de Google):
1. Creá un proyecto nuevo llamado `Quintas`.
2. Andá a **Google Auth Platform** (o «APIs y servicios → Pantalla de consentimiento de OAuth»):
   - Nombre de la app: `Reservas de las quintas`. Mail de asistencia: el tuyo.
   - Público: **Externo**.
   - En **Público**, tocá **Publicar app** para pasarla a *En producción*. Si queda en «Prueba», solo pueden entrar los mails que agregues como testers.
3. En **Clientes** (o «Credenciales»), creá un **ID de cliente de OAuth** de tipo **Aplicación web**:
   - Orígenes de JavaScript autorizados: `https://chinoflores.github.io`
   - URI de redireccionamiento autorizados: `https://cpxfnlzswylrixxfhdtw.supabase.co/auth/v1/callback`
4. Copiá el **ID de cliente** y el **Secreto del cliente**.

**En Supabase:**
1. **Authentication → Sign In / Providers → Google**: activalo y pegá el ID y el secreto.
2. **Authentication → URL Configuration**:
   - Site URL: `https://chinoflores.github.io/Reserva-De-Quintas/`
   - Redirect URLs: agregá `https://chinoflores.github.io/Reserva-De-Quintas/`

### 3. Publicar la página
En GitHub, dentro del repo: **Settings → Pages → Build and deployment**:
Source **Deploy from a branch**, rama **main**, carpeta **/ (root)**, **Save**.
En uno o dos minutos la página queda en la dirección de arriba. Cada cambio que se sube a `main` se publica solo.

### 4. Sumar a la familia
Entrá a la app, tocá **Familia y quintas** y agregá el mail de Google de cada uno con su permiso:
- **Administrador:** todo, más manejar esta lista.
- **Puede cargar:** crea, edita y borra turnos.
- **Solo mirar:** ve el calendario.

Quitar a alguien es inmediato. Siempre queda al menos un administrador: la base no deja sacar al último.

### 5. Página pública para clientes
1. En Supabase → SQL Editor, corré `supabase/02-pagina-publica.sql`.
2. En `config.js`, dentro de `publico`, completá `whatsapp` (ej. `5491155551234`) y `contacto` (el nombre de quien atiende).
3. El link para clientes es `https://chinoflores.github.io/Reserva-De-Quintas/reservar.html`.

La página muestra solo libre u ocupado por día. Un día se ocupa cuando hay un turno **confirmado** entre las 10 y las 19; las consultas sin seña no lo ocupan. Los pedidos entran en la app familiar como «Consulta» con la etiqueta «Pedido web». Solo se muestran las quintas en estado «Alquilando».

Las fotos están en `fotos/` y se eligen en `config.js` (`publico.fotos`, según el número de orden de cada quinta).

### 6. Depósito de garantía
Corré `supabase/03-deposito.sql` en el SQL Editor. Cada turno nuevo arranca con $100.000 de depósito (se cambia en `config.js` → `deposito`, y para los pedidos web en la última línea del SQL).
En la app, el depósito va aparte del precio: no suma a lo facturado. Cuando un turno ya pasó y el depósito figura como «Cobrado», aparece en «Depósitos para devolver» con los botones **Devuelto** y **Retener**.

### 7. Turnos de varios días
Corré `supabase/04-varios-dias.sql`. Cada turno tiene «desde» y «hasta» con día y hora, así que sirve tanto para un turno de 10 a 19 como para una estadía de un mes.
La página pública marca ocupado cada día cuyo horario de 10 a 19 toca un turno confirmado.

### 8. Pagos y comprobantes
Corré `supabase/05-pagos.sql`. En cada turno se registran los pagos (seña, saldo, depósito, devolución) con su medio (efectivo, transferencia, Mercado Pago) y, si hay, la foto o PDF del comprobante. Las fotos se achican solas (unos 200 KB cada una) y se guardan en un espacio privado de Supabase (1 GB gratis). Registrar una seña suma a lo pagado y confirma el turno; registrar el depósito lo marca como cobrado.

### 9. Resumen mensual por mail
El día 1 de cada mes a las 9, la tarea «Resumen mensual» manda un mail con el Excel del mes anterior, una copia completa de reservas y pagos (el respaldo) y un zip con los comprobantes del mes.
1. Corré `supabase/06-resumen-mensual.sql` (da permiso de solo lectura a la tarea).
2. En GitHub → Settings → Secrets and variables → Actions, cargá: `SUPABASE_SECRET_KEY`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `MAIL_TO`.
3. Probalo en Actions → Resumen mensual → Run workflow (podés poner un mes, ej. `2026-12`).

### 10. Manual
`ayuda.html` (botón «Ayuda» en la app) e `imprimir.html` (una hoja A4 para la heladera). Las capturas de `ayuda/` son con datos de ejemplo.

### 11. Reglamento, checklist, recordatorios y gastos
Corré `supabase/07-gastos-checklist.sql`.
- `reglamento.html`: reglamento de la casa. En la página de reservas hay que tildar «Acepto» para mandar el pedido.
- Checklist de entrega y devolución en cada turno (la lista está en `checklist.js`).
- Recuadro «Hoy y mañana» con el recordatorio por WhatsApp. La dirección se carga en «Familia y quintas» y se guarda en la base (no en el código, que es público).
- Pestaña «Plata»: gastos (fijos y variables), facturado y ganancia por mes. El resumen mensual también los incluye.

### 12. Avisos al celular (Web Push, sin apps extra)
1. Corré `supabase/09-web-push.sql`. Al final muestra la clave **AVISO_SECRET** y si quedó programado el resumen de las 9.
2. Supabase → Edge Functions → nueva función **avisos** con el código de `supabase/functions/avisos/index.ts`, y con **Verify JWT desactivado**.
3. Secretos de la función: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (mailto:…) y `AVISO_SECRET`. La clave pública VAPID también está en `app.js` (`VAPID_PUBLIC`); la privada nunca va al repo.
4. Cada persona abre la app, toca **Activar avisos** → Permitir → **Probar aviso**.
Avisa al instante cuando entra un pedido web y todos los días a las 9 si hay turnos mañana, depósitos para devolver o consultas sin responder. Solo a quienes pueden cargar (administrador y editores).

### 13. Ponerla en el celular
- **Android (Chrome):** abrir el link → tres puntitos → «Agregar a la pantalla principal» o «Instalar app».
- **iPhone (Safari):** abrir el link → botón compartir → «Agregar a inicio».

## Cambios comunes
- **Turnos rápidos** (Mañana, Tarde…): se editan en `config.js`, en la lista `turnos`.
- **Nombre o color de una quinta:** desde la app, en «Familia y quintas».

## Seguridad
- La clave `sb_publishable_…` de `config.js` es pública por diseño. Nunca subas acá la clave `sb_secret_…` ni la contraseña de la base.
- Los permisos viven en la base (Row Level Security): quien no está en la lista no ve ningún dato, aunque tenga el link.

## Archivos
- `index.html`: pantallas y estilos.
- `app.js`: lógica (ingreso, calendario, turnos, familia).
- `config.js`: dirección de Supabase, clave pública y turnos rápidos.
- `supabase/schema.sql`: tablas, permisos y datos iniciales.
- `supabase/02-pagina-publica.sql`: funciones que usa la página pública.
- `supabase/03-deposito.sql`: depósito de garantía.
- `supabase/04-varios-dias.sql`: turnos y estadías de varios días.
- `supabase/05-pagos.sql`: pagos y comprobantes.
- `precios.js`: precios por mes y feriados de la página pública.
- `ayuda.html`, `imprimir.html`, `ayuda/`: manual de uso.
- `scripts/resumen_mensual.py`, `.github/workflows/resumen-mensual.yml`: resumen mensual por mail.
- `supabase/06-resumen-mensual.sql`: permiso de lectura para el resumen.
- `supabase/07-gastos-checklist.sql`: gastos, checklist y ajustes privados.
- `supabase/09-web-push.sql`, `supabase/functions/avisos/`: avisos al celular (Web Push).
- `reglamento.html`, `checklist.js`: reglamento y lista de entrega/devolución.
- `reservar.html`, `fotos/`: página para clientes.
- `privacidad.html`: política de privacidad (la pide Google).
- `.github/workflows/mantener-activa.yml`: tarea que evita que Supabase pause la base.
- `manifest.webmanifest`, `sw.js`, `icons/`: lo que la hace instalable como app.
