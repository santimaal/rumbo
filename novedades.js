// Lo nuevo de cada versión, lo más reciente primero. Tras actualizar se enseña una vez lo que no se había visto.
// La primera versión de la lista es la actual: tiene que coincidir con la caché de sw.js.
export const NOVEDADES = [
  {
    version: 48,
    cosas: [
      '🕐 Hora fija en los lugares: para lo que pasa a una hora concreta (un espectáculo, un reloj, algo que se mueve). Pon «:00» para cada hora en punto o «12:00, 18:30», y el plan del día te hace llegar al siguiente pase y te dice cuánto esperas.',
    ],
  },
  {
    version: 47,
    cosas: [
      '📍 La ubicación ya no se pide a cada rato: si diste permiso una vez, al abrir la app el punto azul sale solo, y al volver a la app no te vuelve a preguntar.',
    ],
  },
  {
    version: 46,
    cosas: [
      '📍 El mapa del viaje enseña dónde estás con un punto azul que se mueve contigo. Con el botón de la flecha (junto a los del mapa) se centra en ti; la primera vez pide permiso de ubicación.',
    ],
  },
  {
    version: 45,
    cosas: [
      '🔎 Buscador en cada viaje: escribe y salen los lugares que encajan (por nombre, dirección o nota) con el día en que están, también los de días ocultos. Al tocar uno te lleva a él.',
      'Arreglado: a veces, al entrar en un viaje, la pantalla salía vacía hasta hacer scroll.',
    ],
  },
  {
    version: 44,
    cosas: [
      '✅ En Ideas y en Añadir, lo que ya tienes en el viaje sale marcado con el día en que está («✓ Ya en tu viaje · Día 2»). Al tocarlo te lleva directo a él en el itinerario.',
      '🔎 En el buscador de Ideas también salen tus lugares guardados cuyo nombre encaja: para ver rápido si ya tienes algo sin buscar día por día.',
    ],
  },
  {
    version: 43,
    cosas: [
      '✨ Cabecera de cada día más clara: el día y su fecha arriba, y debajo, en botones, la ruta, la nota, comer cerca y la hora de salida.',
    ],
  },
  {
    version: 42,
    cosas: [
      '🕘 Horarios más seguros: si los servidores de OpenStreetMap no responden, la app los busca uno a uno en Nominatim, y si no hay conexión lo reintenta sola a los pocos minutos.',
    ],
  },
  {
    version: 41,
    cosas: [
      '🕑 Las horas de comer y cenar son las del país del viaje: en España se come a las 14 y se cena a las 21; en Praga, a las 12 y a las 18:30; en Italia, a las 13 y a las 20. Organizar, las horas de cada parada y las comidas que se proponen lo tienen en cuenta.',
    ],
  },
  {
    version: 40,
    cosas: [
      '🍽️ Un sitio para cenar (o comer) ya cuenta como la cena aunque la ruta llegue pronto: la app lo pone a su hora (cena hacia las 19:30) y te dice el tiempo libre de antes, en vez de proponerte buscar otro.',
      '🕗 Cada día puede empezar a otra hora: toca la hora (🕗 9:00) en la cabecera del día, por ejemplo para desayunar en el hotel y llegar pronto a algo. Las horas y Organizar cuentan desde ahí.',
    ],
  },
  {
    version: 39,
    cosas: [
      '✅ Organizar solo los días que quieras: en Organizar, «Solo los días que elija». Marcas los días y los demás se quedan como están, con su orden.',
    ],
  },
  {
    version: 38,
    cosas: [
      '📍 Durante el viaje, al abrirlo cada día solo ves el día de hoy, para que no estorben los demás. Con el 👁 de cada día los vuelves a ver, y no se esconden otra vez hasta el día siguiente.',
      '🗺️ En Google Maps, tocar un lugar abre ese local y no una lista: se busca con su calle (útil en cadenas con varios locales).',
    ],
  },
  {
    version: 37,
    cosas: [
      '🕘 Más horarios: los sitios que se quedaron sin horario se vuelven a buscar al abrir la app, y se reconoce el nombre corto del mapa («Sasy» para «SASY pizzeria napoletana»). Si un sitio sigue sin horario es que OpenStreetMap no lo tiene: puedes ponerlo tú en Editar lugar.',
    ],
  },
  {
    version: 36,
    cosas: [
      '👈 Ir atrás deslizando ya no te lleva a la portada sin querer ni deja un hueco en medio: si tu iPhone ya trae su propio gesto, Rumbo usa el suyo.',
      '🔔 En la campanita y en los avisos se ve a qué apartado se ha añadido un consejo: «ha añadido a 🍽️ Comida el consejo…».',
    ],
  },
  {
    version: 35,
    cosas: [
      '🔗 Arreglado: después de «Deshacer» en la campanita, un viaje compartido dejaba de estar compartido sin avisar, y al tocar un aviso se te ofrecía añadirlo otra vez y se duplicaba. Si ya te pasó, quédate con el que lleva la marca de compartido y borra la otra copia.',
    ],
  },
  {
    version: 34,
    cosas: [
      '📷 Las fotos salen mucho más rápido y sin fallar: se buscan todas de golpe a través del mapa y se van enseñando según llegan. Antes, si Wikidata se saturaba, no salía ninguna.',
    ],
  },
  {
    version: 33,
    cosas: [
      '📷 Aún más fotos: un nombre con otra terminación ya no se descarta (por ejemplo «Zámek Průhonice» y «Průhonický zámek»). Los lugares sin foto se vuelven a buscar solos.',
    ],
  },
  {
    version: 32,
    cosas: [
      '📷 Arreglado: muchos sitios conocidos (el Puente de Carlos, el Klementinum…) salían sin foto si su nombre estaba en el idioma del país. Ahora se buscan en todos los idiomas, y los que tenías sin foto se vuelven a buscar solos.',
    ],
  },
  {
    version: 31,
    cosas: [
      '📷 Más lugares con foto: bares, restaurantes y tiendas que no salen en Wikipedia cogen la foto que tengan enlazada en OpenStreetMap. También se buscan para los que ya tenías guardados sin foto.',
    ],
  },
  {
    version: 30,
    cosas: [
      '🕐 Organizar respeta los horarios de apertura: si llegas antes de que abra espera, y no te deja un museo para cuando ya cierra. Los miradores van antes de la puesta de sol y la comida a mediodía.',
      'El horario de cada lugar se puede poner o corregir al editarlo (por ejemplo «10:00-18:00» o «Mo-Fr 09:00-20:00; Sa 10:00-18:00»), y te dice cómo lo entiende ese día.',
      '⏳ En la ruta se ve si toca esperar a que abra un sitio.',
      '🔔 Los avisos de un viaje compartido cuentan solo lo que ha hecho esa persona, y si alguien abre el viaje sin cambiar nada no se avisa.',
      'En la 🔔 también salen tus cambios, como «Tú», con un filtro para ver todos, solo los tuyos o solo los de los demás.',
      '🍽️ En «Sin día», cada restaurante o café dice para qué es (desayuno, comida o cena). Al añadirlo con «Solo añadir los marcados», si ese día ya había uno para eso, ocupa su sitio y el otro pasa a «Sin día».',
    ],
  },
  {
    version: 29,
    cosas: [
      '🍽️ Cada restaurante puede ser para comer o para cenar (al editarlo, en «Para»). Si su nota empieza por «Comida» o «Cena», ya lo sabe, y al organizar lo respeta.',
      '📍 Organizar → «Solo añadir los marcados»: mete lo que marques en «Sin día» en el día y el sitio donde menos te desvías, sin tocar el orden que ya tienes.',
    ],
  },
  {
    version: 28,
    cosas: [
      '🗺️ Organizar hace rutas más cortas: ordena las visitas sabiendo dónde desayunas y dónde cenas, y pone la comida donde menos te desvías a la hora de comer. Ya no te manda a comer al otro lado para luego volver.',
      'Para aplicarlo a un viaje ya organizado: Organizar → Cada día por separado.',
    ],
  },
  {
    version: 27,
    cosas: [
      '🔔 En un viaje compartido, la campanita de arriba abre los cambios de los últimos 30 días: quién hizo qué y cuándo. Toca un cambio para verlo, y si fue un error, «Deshacer» lo quita sin tocar lo que se hizo después.',
      'Viendo solo un día, abrir «Sin día» ya no lo aparta de la pantalla.',
    ],
  },
  {
    version: 26,
    cosas: [
      'En «Sin día» vuelve a salir el número de cada lugar; la casilla para repartirlo va junto al nombre.',
      'Viendo un solo día, el mapa se centra en su ruta: el otro hotel solo sale si ese día pasas por él.',
      'Ver solo un día, ocultarlo o volver a verlos todos ya no te sube arriba del todo.',
      '💱 En el conversor, el botón ⇅ va entre los dos importes, que ocupan todo el ancho.',
    ],
  },
  {
    version: 25,
    cosas: [
      '✈︎ El trayecto del aeropuerto al hotel (y del hotel al aeropuerto el último día) sale aparte, con lo que se tarda en transporte público, en taxi y andando si está cerca, su enlace para ir y el botón para verlo en el mapa.',
      '☑️ En «Sin día» cada lugar tiene una casilla: al organizar solo se reparten los marcados y los demás se quedan como alternativas.',
      '🔔 En un viaje compartido, el aviso de un cambio tiene «Ver»: te lleva a lo que ha cambiado, lo resalta y te dice cómo estaba antes. Si son varios, salen en una lista. Tocar el aviso del móvil también te los enseña.',
      '🕓 «Cambios de los demás» guarda lo que han cambiado los otros en los últimos 30 días.',
      '🗺️ En «Qué ver» hay un mapa fijo arriba con el hotel: las ideas son puntos grises y las que eliges se ponen en color con su número.',
      '🎬 Cada lugar puede tener varios vídeos, y en «Qué ver» puedes poner los de una idea antes de añadirla.',
    ],
  },
  {
    version: 24,
    cosas: [
      '✏️ Cada lugar tiene un botón para editarlo: nombre, categoría, día, tiempo, enlace, nota y también dónde está (otra dirección u otra tienda de la cadena).',
      '📍 Si eliges una tienda de una cadena (Sephora, Zara…) y hay otra más cerca de tus paradas o del hotel, te lo dice y la cambias de un toque.',
      '🔎 Al buscar una cadena salen más tiendas y la más cercana al hotel va primero.',
      '🏷️ La categoría se pone sola con los datos del mapa. Hay categorías nuevas: iglesias, mercados, cervecerías y ocio nocturno.',
      '💱 El conversor se abre escribiendo en la moneda del país, y el botón ⇅ pasa el número a la otra moneda si empezaste en la que no era.',
    ],
  },
  {
    version: 23,
    cosas: [
      '🔔 Los avisos explican qué ha cambiado: el nombre nuevo del viaje, la fecha, el vuelo, el hotel, qué lugares y en qué día, o el texto de la nota.',
      'Al entrar, la app te pregunta una sola vez si quieres avisos; si dices «Ahora no», puedes activarlos luego en Ajustes → Avisos.',
    ],
  },
  {
    version: 22,
    cosas: [
      '🔔 Avisos en el centro de notificaciones: si alguien cambia un viaje compartido te llega, por ejemplo, «Marta ha añadido «Sephora» al día 1», aunque no tengas la app abierta.',
      'Actívalos en Ajustes → Avisos, o con «Sí» en un viaje compartido. En el iPhone hace falta tener Rumbo en la pantalla de inicio.',
      'Para que tu nombre salga en los avisos, ponlo en Ajustes.',
    ],
  },
  {
    version: 21,
    cosas: ['Arreglado: en «Qué ver», los botones ↗ de las fotos ya no se ponen encima de los botones de abajo.'],
  },
  {
    version: 20,
    cosas: [
      '🗑️ Los viajes borrados van a una papelera durante 7 días: desde la portada se pueden recuperar o borrar ya.',
      '☁️ Un viaje compartido se borra de la nube cuando lo han borrado del todo todos los que lo tienen.',
      'Si un viaje compartido ya no está en la nube, te queda como copia propia y te lo avisa.',
    ],
  },
  {
    version: 19,
    cosas: [
      '😋 En «Para probar», la × para quitar un plato va dentro de su etiqueta.',
      '⌨️ Al escribir, la barra de botones de abajo se esconde para no quedarse a media pantalla encima del teclado.',
    ],
  },
  {
    version: 18,
    cosas: ['🤏 La app ya no se amplía al pellizcar con dos dedos ni con doble toque; el mapa sí se sigue ampliando.'],
  },
  {
    version: 17,
    cosas: [
      '⏰ Cada parada avisa si llegas antes de que abra, cuando ya ha cerrado o con menos de una hora antes del cierre.',
      '📶 «Sin conexión» descarga el mapa, las rutas y las fotos del viaje para usarlo sin datos. Hazlo con wifi antes de salir; si cambias lugares, te pide volver a descargar.',
      '🧹 En Ajustes puedes ver cuánto ocupa Rumbo y borrar lo descargado.',
    ],
  },
  {
    version: 16,
    cosas: [
      '🍽️ «Comer cerca» encuentra todos los sitios de la zona, también en los centros con cientos de restaurantes, y con «Ver más» enseña los siguientes.',
      '🏨 Junto a cada sitio pone si queda cerca de una parada o del hotel.',
      '⌨️ Las ventanas ya no quedan debajo del teclado, y al abrirlas no sale el teclado solo (salvo en el conversor, que empieza en euros).',
      '🎯 El mapa tiene un botón para volver a centrar todas las rutas.',
    ],
  },
  {
    version: 15,
    cosas: [
      '📍 Durante el viaje la app se abre en el día de hoy y te dice qué toca ahora, cuál es la siguiente parada y a qué hora salir.',
      '🚇 En «Editar viaje» puedes elegir moverte en transporte público: rutas y tiempos con metro, tranvía y bus.',
      '✋ Al arrastrar una parada, arriba salen todos los días para soltarla en el que quieras, aunque no se vea.',
      '🤖 El asistente de IA organiza los viajes que crea igual que la app.',
    ],
  },
  {
    version: 14,
    cosas: [
      '🧭 Organizar reparte por las horas que ocupa cada visita, evita los días que cierra cada sitio y deja la comida a mediodía y la cena por la tarde.',
      '🌅 Los miradores se colocan para llegar antes del atardecer.',
      '🍽️ Si hay más restaurantes de los que caben, los que sobran quedan en «Sin día» como alternativas.',
      '👈 En la portada, desliza un viaje a la izquierda para borrarlo.',
      'Arreglado: al abrir «Vuelos y hotel» ya no salta el calendario solo.',
    ],
  },
  {
    version: 13,
    cosas: [
      '🎯 Junto al ojo de cada día, un botón para ver solo ese día (y su ruta en el mapa). «Ver todos» lo deshace.',
      '✋ Al cambiar vuelos u hoteles, tu itinerario se queda como está salvo que pidas reordenarlo, y reorganizar se puede deshacer.',
      '🚕 El traslado al aeropuerto se calcula en coche, y si la última noche duermes en un hotel del aeropuerto cuenta solo unos minutos.',
      'Arreglado: horas como «16:60» y avisos de «hora de cenar» cuando ya había un restaurante para cenar.',
    ],
  },
  {
    version: 12,
    cosas: [
      '🚕 El último día te dice a qué hora salir hacia el aeropuerto, y la víspera te avisa si es de madrugada.',
      '🌅 Cada día enseña la hora del atardecer.',
      '✅ Pendientes y 😋 platos para probar, compartidos, en Notas y consejos.',
      '💱 Conversor de moneda con el cambio del día en los destinos sin euro.',
      '🏨 Check-in, check-out y notas del alojamiento, en Vuelos y hotel.',
      '👉 En la portada, desliza un viaje a la derecha para borrarlo.',
      '📥 Si un enlace de viaje se te abre en el navegador, puedes llevarlo a la app con «Abrir enlace compartido».',
    ],
  },
  {
    version: 11,
    cosas: [
      'Los viajes compartidos juntan los cambios de los dos: si cada uno toca una cosa a la vez, se quedan ambas.',
      'Junto a «☁️ compartido» ves si tus cambios ya han llegado, y un aviso te dice quién ha cambiado qué. Pon tu nombre en Ajustes.',
      '👀 Ves cuándo la otra persona tiene el viaje abierto.',
      'Compartir enseña un código QR para pasar el viaje en persona.',
      'Un asistente de IA puede prepararte un viaje: con el conector de Rumbo lo crea con sus lugares y te da el enlace.',
    ],
  },
  {
    version: 10,
    cosas: ['Los viajes compartidos tienen enlace corto y se actualizan solos en los dos móviles.'],
  },
];
