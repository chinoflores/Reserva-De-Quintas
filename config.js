// Configuración de la app. Estos dos datos son públicos por diseño:
// lo que protege las reservas son los permisos (RLS) de la base.
window.APP_CONFIG = {
  supabaseUrl: 'https://cpxfnlzswylrixxfhdtw.supabase.co',
  supabaseKey: 'sb_publishable_UC_Z_299tSC-00p9We9GFA_kxW1-4nz',

  // Turnos que aparecen como botones rápidos al cargar una reserva.
  // Se pueden cambiar acá sin tocar nada más. Formato: [desde, hasta, nombre]
  turnos: [
    ['10:00', '14:00', 'Mañana'],
    ['14:00', '18:00', 'Tarde'],
    ['10:00', '18:00', 'Día completo'],
    ['19:00', '23:00', 'Noche']
  ],

  // Quién figura como contacto cuando alguien no tiene acceso.
  adminNombre: 'Lucas'
};
