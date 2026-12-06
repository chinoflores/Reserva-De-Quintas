// Precios de la página pública. Se cambian acá sin tocar nada más.
// Precio por día (turno de 10 a 19). 'finde' = viernes, sábado, domingo y feriados.
// Un mes que no está en la lista aparece como «Precio a consultar».
window.PRECIOS = {
  meses: [
    { mes: '2026-12', nombre: 'Diciembre', semana: 200000, finde: 300000 },
    { mes: '2027-01', nombre: 'Enero',     semana: 300000, finde: 400000 }
  ],

  // Feriados y días no laborables que se cobran como fin de semana (año-mes-día).
  feriados: ['2026-12-07', '2026-12-08', '2026-12-25', '2027-01-01'],

  // Depósito de garantía (se devuelve).
  deposito: 100000
};
