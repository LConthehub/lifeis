// Spanish (US). Free recipes and the one-time unlock: the recipe limit, the note for features after the trial, and Settings > Unlocking Life Is.
// The English words are the keys (see ../../lang.js). Plural entries are keyed by the English plural form.
export default {
  // ---- Free recipes (pages/Recipes.jsx, components/PaidGate.jsx) ----
  '{n} free recipes left': { one: 'Te queda {n} receta gratis', other: 'Te quedan {n} recetas gratis' },
  'Free recipes': 'Recetas gratis',
  'You have your {free} free recipes. All of them stay yours to open, change and cook. Unlock for {price}, once, to add more, or delete one to make room.': 'Ya tienes tus {free} recetas gratis. Todas siguen siendo tuyas para abrir, cambiar y cocinar. Desbloquea por {price}, una sola vez, para agregar más, o borra una para hacer espacio.',
  'This file has {n} new recipes. Life Is keeps {free} free. Unlock first to bring them all in.': { one: 'Este archivo tiene {n} receta nueva. Life Is guarda {free} gratis. Desbloquea primero para traerlas todas.', other: 'Este archivo tiene {n} recetas nuevas. Life Is guarda {free} gratis. Desbloquea primero para traerlas todas.' },
  // The sentence the core writes when a save would go over the free recipes ({1} the limit, {2} the price).
  'Life Is keeps {1} recipes free, and this would be more. Nothing was added. Your recipes are all still here to open, change and cook. Unlocking Life Is ({2}, once) takes the limit off, or delete one to make room.': 'Life Is guarda {1} recetas gratis, y esto serían más. No se agregó nada. Todas tus recetas siguen aquí para abrir, cambiar y cocinar. Desbloquear Life Is ({2}, una sola vez) quita el límite, o borra una para hacer espacio.',

  // ---- Features that are part of the unlock once the trial has ended (components/PaidGate.jsx) ----
  'Part of the unlock': 'Parte del desbloqueo',
  '{feature} is part of the unlock. Your trial has ended. Everything you entered is still here.': '{feature} es parte del desbloqueo. Tu prueba terminó. Todo lo que anotaste sigue aquí.',
  'Cooking mode': 'El modo de cocina',
  'Printing recipes': 'Imprimir recetas',
  'Keeping prices': 'Guardar precios',
  'Setting prep reminders': 'Poner recordatorios de preparación',
  'Scanning groceries': 'Escanear las compras',
  'A budget for the trip': 'El presupuesto para la compra',
  'Adding up a trip': 'Sumar una compra',
  'Sorting by store': 'Ordenar por tienda',
  'Keeping coupons and deals': 'Guardar cupones y ofertas',
  'Printing the week': 'Imprimir la semana',
  'Importing from a photo or a book page': 'Importar desde una foto o una página de libro',

  // ---- Settings > Unlocking Life Is ----
  'Free for good:': 'Gratis para siempre:',
  '{free} recipes, the week, groceries, pantry, allergy check and backups.': '{free} recetas, la semana, las compras, la despensa, la revisión de alergias y las copias de seguridad.',
  '{price}, once:': '{price}, una sola vez:',
  'more recipes, color themes, cooking mode, scanning, belongings, upkeep, projects, calendar and money, as they are in Life Is today. No subscription.': 'más recetas, temas de color, el modo de cocina, escanear, tus cosas, el mantenimiento, los proyectos, el calendario y el dinero, como están hoy en Life Is. Sin suscripción.',
  'Also printing, plan 2 weeks, leftovers, prep reminders, recipes from a file or photo, store prices, preserving, the house manual, home services, keys, recalls, routines, garden, plans, mail, media, shared costs, savings pots, and tags outside recipes.': 'También imprimir, planear 2 semanas, las sobras, los recordatorios de preparación, las recetas desde un archivo o una foto, los precios de las tiendas, las conservas, el manual de la casa, los servicios de la casa, las llaves, los retiros de productos, las rutinas, el jardín, los planes, el correo, los medios, los gastos compartidos, los ahorros y las etiquetas fuera de las recetas.',
  'Try the unlock free for {days} days:': 'Prueba el desbloqueo gratis durante {days} días:',
  'all of it but the extra recipes and themes.': 'todo menos las recetas y los temas adicionales.',
  'The days start when you first add something there.': 'Los días empiezan cuando agregas algo ahí por primera vez.',
  'After that you can still read what you added, but adding or changing in those parts needs the unlock.': 'Después puedes seguir leyendo lo que agregaste, pero agregar o cambiar en esas partes necesita el desbloqueo.',
  "You're never charged automatically.": 'Nunca se te cobra automáticamente.',
  'Your free trial has ended.': 'Tu prueba gratis terminó.',
  'You can still read what you added, but adding or changing in those parts needs the unlock.': 'Puedes seguir leyendo lo que agregaste, pero agregar o cambiar en esas partes necesita el desbloqueo.',
  'Paid through {store}. No account needed, and Life Is sends nothing about you. Already bought it, on this phone or another? Restore it.': 'Se paga por {store}. No necesitas una cuenta, y Life Is no envía nada sobre ti. ¿Ya lo compraste, en este teléfono o en otro? Recupéralo.',

  // ---- Starting the free trial, on the iPhone only (components/TrialWords.jsx, TrialStartDialog.jsx, AccessNote.jsx) ----
  'Start your free trial?': '¿Empezar tu prueba gratis?',
  'Start free trial': 'Empezar prueba gratis',
  'This is part of the trial or the unlock. Your change waits here while you choose.': 'Esto es parte de la prueba o del desbloqueo. Tu cambio espera aquí mientras eliges.',
  'Try the unlock free for {days} days, from when you tap Start free trial.': 'Prueba el desbloqueo gratis durante {days} días, desde que tocas Empezar prueba gratis.',
  'It covers belongings, upkeep, the house manual, home services, keys, recalls, routines, garden, projects, plans, calendar, mail, media, money, shared costs, savings pots, and tags outside recipes.': 'Cubre tus cosas, el mantenimiento, el manual de la casa, los servicios de la casa, las llaves, los retiros de productos, las rutinas, el jardín, los proyectos, los planes, el calendario, el correo, los medios, el dinero, los gastos compartidos, los ahorros y las etiquetas fuera de las recetas.',
  'In the kitchen it covers cooking mode, printing, plan 2 weeks, leftovers, prep reminders, scanning, adding recipes from a file or photo, store prices and preserving.': 'En la cocina cubre el modo de cocina, imprimir, planear 2 semanas, las sobras, los recordatorios de preparación, escanear, agregar recetas desde un archivo o una foto, los precios de las tiendas y las conservas.',
  'After {days} days, adding or changing in those parts needs the unlock: {price}, once. The trial never turns into a charge.': 'Después de {days} días, agregar o cambiar en esas partes necesita el desbloqueo: {price}, una sola vez. La prueba nunca se convierte en un cobro.',
  'Everything you entered can still be read and backed up. Finishing things still works.': 'Todo lo que anotaste se puede seguir leyendo y respaldando. Terminar cosas sigue funcionando.',
  'The kitchen basics are yours for good: your first {free} recipes, the week, groceries and the pantry. The trial does not add more recipes or themes.': 'Lo básico de la cocina es tuyo para siempre: tus primeras {free} recetas, la semana, las compras y la despensa. La prueba no agrega más recetas ni temas.',
  'The App Store asks you to confirm, for $0. Nothing about you is sent by Life Is.': 'La App Store te pide confirmar, por $0. Life Is no envía nada sobre ti.',
  'Your free trial started {day}.': 'Tu prueba gratis empezó el {day}.',
  'The trial did not start. Try again in a few minutes.': 'La prueba no empezó. Inténtalo de nuevo en unos minutos.',
  'The trial did not start. Tap Start free trial when you are ready.': 'La prueba no empezó. Toca Empezar prueba gratis cuando quieras.',
  'This is waiting for approval in the App Store. The trial starts once it is approved.': 'Esto espera aprobación en la App Store. La prueba empieza cuando se apruebe.',
  'This is waiting for approval in the App Store. Life Is unlocks once it is approved.': 'Esto espera aprobación en la App Store. Life Is se desbloquea cuando se apruebe.',
  'No unlock was found for this account. Your free trial was, and it keeps its first day.': 'No se encontró un desbloqueo para esta cuenta. Tu prueba gratis sí, y conserva su primer día.',
  'Free to try for {n} days, once you start the trial. Recipes, the week, groceries and your pantry are yours for good.': 'Gratis para probar durante {n} días, desde que empiezas la prueba. Las recetas, la semana, las compras y tu despensa son tuyas para siempre.',
  'Free to try for {n} days, once you start the trial. The kitchen basics are yours for good.': 'Gratis para probar durante {n} días, desde que empiezas la prueba. Lo básico de la cocina es tuyo para siempre.',
  'Not saved yet. This part needs the free trial or the unlock. Try again to choose, or open Settings.': 'Aún no se guardó. Esta parte necesita la prueba gratis o el desbloqueo. Inténtalo de nuevo para elegir, o abre Ajustes.',
  'The free trial starts there too, for $0.': 'La prueba gratis también empieza ahí, por $0.',
  // What the iPhone's pay screen answers when something goes wrong (ios/App/App/LifeIsBilling.swift).
  'The App Store could not be reached just now.': 'No se pudo llegar a la App Store en este momento.',
  'The App Store does not list this purchase yet.': 'La App Store todavía no ofrece esta compra.',
  'The purchase did not go through.': 'La compra no se completó.',
  'A purchase is already open.': 'Ya hay una compra abierta.',
};
