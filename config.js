// Configuración de la app. Estos dos datos son públicos por diseño:
// lo que protege las reservas son los permisos (RLS) de la base.
window.APP_CONFIG = {
  supabaseUrl: 'https://cpxfnlzswylrixxfhdtw.supabase.co',
  supabaseKey: 'sb_publishable_UC_Z_299tSC-00p9We9GFA_kxW1-4nz',

  // Turnos que aparecen como botones rápidos al cargar una reserva en la app familiar.
  // Formato: [desde, hasta, nombre]. Otros horarios se cargan a mano.
  turnos: [
    ['10:00', '19:00', 'Turno']
  ],

  // Depósito de garantía que se propone al cargar un turno nuevo en la app familiar.
  // (Los pedidos que llegan por la página web toman el monto que tiene la base: $100.000.)
  deposito: 100000,

  // Quién figura como contacto cuando alguien no tiene acceso a la app familiar.
  adminNombre: 'Lucas',

  // ---------- Página pública (reservar.html) ----------
  publico: {
    titulo: 'Quinta en Beccar',
    bajada: 'Pileta, quincho con parrilla y jardín para pasar el día con tu gente.',
    horario: 'Turno de 10 a 19 h',
    // Texto del depósito de garantía en la página. Vacío = no se muestra.
    deposito: 'Junto con la seña se deja un depósito de $100.000. Se devuelve al día siguiente si la casa queda ordenada y sin roturas.',

    // WhatsApp de quien atiende: código de país + 9 + característica sin 0 + número sin 15.
    // Ejemplo para 11 5555-1234: '5491155551234'. Vacío = no se muestra el botón.
    whatsapp: '5491132824134',
    // Nombre de quien atiende, tal como lo verá el cliente (ej. 'Roberto'). Vacío = "Te vamos a escribir".
    contacto: 'Victor',

    servicios: ['Pileta', 'Quincho con ventanales', 'Parrilla', 'Cocina', 'Baño con ducha', 'Jardín', 'Luces para la noche'],

    // Fotos de cada quinta, según su número de orden (1 = la primera de la lista).
    fotos: {
      1: [
        ['fotos/pileta-noche.jpg', 'La pileta de noche, con las luces del quincho'],
        ['fotos/pileta-jardin.jpg', 'Pileta y jardín con palmeras'],
        ['fotos/pileta-quincho.jpg', 'La pileta frente al quincho'],
        ['fotos/pileta-palmeras.jpg', 'Pileta con escalera y solárium'],
        ['fotos/galeria.jpg', 'Galería cerrada con ventanales a la pileta'],
        ['fotos/parrilla.jpg', 'Parrilla bajo techo'],
        ['fotos/quincho-cocina.jpg', 'Quincho con cocina y ventiladores'],
        ['fotos/quincho-entrada.jpg', 'Quincho'],
        ['fotos/galeria-puertas.jpg', 'Galería'],
        ['fotos/bano.jpg', 'Baño con ducha']
      ]
    }
  }
};
