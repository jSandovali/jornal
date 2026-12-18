import * as L from './logica.js';

const CLAVE = 'jornal';
const $ = L.formatear;
const app = document.getElementById('app');
const aviso = document.getElementById('aviso');

// ---------- Datos guardados en el teléfono ----------

function cargar() {
  const texto = localStorage.getItem(CLAVE);
  if (!texto) return L.estadoVacio();
  let datos = null;
  try { datos = L.validar(JSON.parse(texto)); } catch { /* se trata abajo como dañado */ }
  if (datos) return datos;
  localStorage.setItem(`${CLAVE}-danado-${Date.now()}`, texto);
  setTimeout(() => avisar('No se pudieron leer tus datos. Recupéralos con tu última copia.'));
  return L.estadoVacio();
}

// Guarda y redibuja. Devuelve false si el teléfono no pudo guardar.
function aplicar(nuevo) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(nuevo));
  } catch {
    avisar('No se pudo guardar. Libera espacio en el iPhone y vuelve a intentarlo.');
    return false;
  }
  estado = nuevo;
  dibujar();
  return true;
}

// Como aplicar, pero ofrece volver atrás.
function aplicarConDeshacer(nuevo, mensaje) {
  const antes = estado;
  if (aplicar(nuevo)) avisar(mensaje, () => aplicar(antes));
}

let estado = cargar();
let hoy = L.aISO(new Date());
let fecha = hoy;             // día que muestra la tarjeta
let editando = false;        // true al corregir un día ya guardado
let borrador = '';           // lo escrito y aún sin guardar
let acordado = null;         // pago acordado distinto solo para ese día
let seguirEnSafari = false;
const mesesAbiertos = new Map();

// ---------- Piezas de pantalla ----------

function el(etiqueta, props, ...hijos) {
  const n = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (typeof v === 'function') n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...hijos.flat().filter((h) => h !== null && h !== undefined && h !== false));
  return n;
}

const boton = (texto, clase, onclick) => el('button', { type: 'button', class: `boton ${clase}`, onclick }, texto);

const TRAZOS = {
  izquierda: 'M15 5l-7 7 7 7',
  derecha: 'M9 5l7 7-7 7',
  ajustes: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
};
function dibujo(nombre) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', TRAZOS[nombre]);
  svg.append(p);
  return svg;
}
const botonIcono = (nombre, etiqueta, onclick, disabled) =>
  el('button', { type: 'button', class: 'icono', 'aria-label': etiqueta, disabled, onclick }, dibujo(nombre));

// Campo de dinero: teclado numérico y puntos de miles mientras se escribe.
function campoMonto({ id, etiqueta, valor = '', ayuda, autofocus, alCambiar }) {
  const error = el('p', { class: 'error', id: `${id}-error`, role: 'alert' });
  const input = el('input', {
    id, type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: '0',
    value: valor, autofocus, 'aria-describedby': `${id}-error${ayuda ? ` ${id}-ayuda` : ''}`,
  });
  const caja = el('div', { class: 'caja' }, el('span', { 'aria-hidden': 'true' }, '$'), input);
  const marcar = (mensaje) => {
    error.textContent = mensaje;
    caja.classList.toggle('con-error', mensaje !== '');
    input.setAttribute('aria-invalid', String(mensaje !== ''));
  };
  const poner = (texto) => { input.value = texto; marcar(''); alCambiar?.(texto); };
  input.addEventListener('input', () => {
    // Conserva el cursor en su sitio aunque se muevan los puntos.
    const aLaDerecha = input.value.slice(input.selectionEnd).replace(/\D/g, '').length;
    const nuevo = L.formatearEscritura(input.value);
    let pos = nuevo.length;
    for (let c = 0; pos > 0 && c < aLaDerecha;) if (nuevo[--pos] !== '.') c++;
    if (nuevo[pos - 1] === '.') pos--;
    poner(nuevo);
    input.setSelectionRange(pos, pos);
  });
  return {
    nodo: el('div', { class: 'campo' },
      el('label', { for: id }, etiqueta), caja, error,
      ayuda && el('p', { class: 'suave chico', id: `${id}-ayuda` }, ayuda)),
    input,
    poner,
    leer: () => L.leerMonto(input.value),
    fallar: (mensaje) => { marcar(mensaje); input.focus(); },
  };
}

// ---------- Textos de fechas ----------

const enEspanol = (opciones) => {
  const f = new Intl.DateTimeFormat('es-CL', opciones);
  return (iso) => f.format(L.aFecha(iso));
};
const fechaLarga = enEspanol({ weekday: 'long', day: 'numeric', month: 'long' });
const fechaConAno = enEspanol({ day: 'numeric', month: 'long', year: 'numeric' });
const soloDia = enEspanol({ weekday: 'long', day: 'numeric' });
const mesYAno = enEspanol({ month: 'long', year: 'numeric' });
const mayuscula = (t) => t[0].toUpperCase() + t.slice(1);

function nombreDia(iso) {
  if (iso === hoy) return 'Hoy';
  if (iso === L.sumarDias(hoy, -1)) return 'Ayer';
  return mayuscula(soloDia(iso));
}

// ---------- Pantalla principal ----------

function dibujar() {
  if (estado.tarifas.length === 0) app.replaceChildren(faltaInstalar() ? vistaInstalar() : vistaInicio());
  else app.replaceChildren(vistaDeuda(), vistaDia(), vistaHistorial());
}

function vistaDeuda() {
  const deuda = L.deudaTotal(estado);
  const incompletos = Object.values(estado.dias).filter((d) => d.pagado < d.esperado).length;
  const monto = $(Math.abs(deuda));
  let detalle = 'Estás al día.';
  if (deuda < 0) detalle = 'Se descontará de tus próximos pagos.';
  else if (deuda > 0 && incompletos === 0) detalle = 'De antes de usar la app.';
  else if (deuda > 0) detalle = incompletos === 1 ? '1 día con pago incompleto' : `${incompletos} días con pago incompleto`;
  else if (Object.keys(estado.dias).length === 0) detalle = 'Registra tu primer día para empezar la cuenta.';
  return el('section', { class: 'deuda-total' },
    el('div', { class: 'barra' },
      el('h1', null, deuda < 0 ? 'Te pagaron por adelantado' : 'Te deben'),
      botonIcono('ajustes', 'Ajustes', abrirAjustes)),
    el('div', { class: 'deuda' },
      el('p', { class: `monto${monto.length > 11 ? ' largo' : ''}`, id: 'deuda' }, monto),
      el('p', { class: 'suave' }, detalle),
      deuda > 0 && boton('Registrar abono', 'contorno', () => abrirAbono())));
}

function irA(nueva) {
  fecha = nueva > hoy ? hoy : nueva;
  editando = false;
  borrador = '';
  acordado = null;
  dibujar();
}

function vistaDia() {
  const guardado = estado.dias[fecha];
  const selector = el('input', {
    type: 'date', value: fecha, max: hoy, 'aria-label': `Elegir día. Ahora: ${fechaLarga(fecha)}`,
    onclick: (e) => { try { e.target.showPicker(); } catch { /* el iPhone lo abre solo */ } },
    onchange: (e) => {
      if (!L.esFecha(e.target.value)) return;
      if (e.target.value > hoy) avisar('Ese día todavía no llega. Te dejamos en hoy.');
      irA(e.target.value);
    },
  });
  return el('section', { class: 'tarjeta', 'aria-label': 'Registro del día' },
    el('div', { class: 'dia' },
      botonIcono('izquierda', 'Día anterior', () => irA(L.sumarDias(fecha, -1))),
      el('div', { class: 'dia-fecha' },
        el('strong', null, nombreDia(fecha)),
        el('span', { class: 'suave chico' }, fecha >= L.sumarDias(hoy, -1) ? fechaLarga(fecha) : fechaConAno(fecha)),
        selector),
      botonIcono('derecha', 'Día siguiente', () => irA(L.sumarDias(fecha, 1)), fecha === hoy)),
    guardado && !editando ? resumenDia(guardado) : formularioDia(guardado));
}

function comparar({ esperado, pagado }) {
  if (pagado < esperado) return { clase: 'falta', texto: `Faltó ${$(esperado - pagado)}` };
  if (pagado > esperado) return { clase: 'listo', texto: `Extra ${$(pagado - esperado)}` };
  return { clase: 'listo', texto: 'Completo' };
}

function resumenDia(d) {
  const { clase, texto } = comparar(d);
  return el('div', null,
    el('div', { class: 'resumen' },
      el('p', { class: `monto ${clase}` }, texto),
      el('p', { class: 'suave' }, `Te pagaron ${$(d.pagado)} de ${$(d.esperado)}`)),
    el('div', { class: 'pie' },
      boton('Corregir', '', () => {
        editando = true;
        borrador = L.formatearEscritura(String(d.pagado));
        acordado = d.esperado;
        dibujar();
        document.getElementById('pagado').focus();
      }),
      boton('Borrar día', 'peligro', () => aplicarConDeshacer(L.borrarDia(estado, fecha), 'Día borrado.'))));
}

function formularioDia(guardado) {
  const esperado = () => acordado ?? L.tarifaEn(estado, fecha);
  const deudaSinEsteDia = L.deudaTotal(estado) - (guardado ? guardado.esperado - guardado.pagado : 0);
  const efecto = el('p', { class: 'efecto suave', 'aria-live': 'polite' });

  function explicar() {
    const pagado = L.leerMonto(borrador);
    if (pagado === null) { efecto.textContent = ''; return; }
    const falta = esperado() - pagado;
    const total = deudaSinEsteDia + falta;
    const queda = total < 0
      ? `No te deben nada y quedan ${$(-total)} por adelantado.`
      : total === 0 ? 'No te deben nada.' : `En total te deben ${$(total)}.`;
    const parte = falta > 0 ? `Faltan ${$(falta)}.` : falta < 0 ? `Son ${$(-falta)} de más, que bajan la deuda.` : 'Pago completo.';
    efecto.replaceChildren(el('b', { class: falta > 0 ? 'falta' : 'listo' }, parte), ` ${queda}`);
  }

  const pagado = campoMonto({
    id: 'pagado',
    etiqueta: fecha === hoy ? '¿Cuánto te pagaron hoy?' : '¿Cuánto te pagaron ese día?',
    valor: borrador,
    alCambiar: (t) => { borrador = t; explicar(); },
  });
  explicar();

  const guardar = (e) => {
    e.preventDefault();
    const monto = pagado.leer();
    if (monto === null) { pagado.fallar('Escribe un monto. Si no te pagaron, toca «Nada».'); return; }
    const nuevo = L.guardarDia(estado, fecha, { esperado: esperado(), pagado: monto });
    const anterior = { editando, borrador, acordado };
    editando = false; borrador = ''; acordado = null;
    // Si no se pudo guardar, lo escrito sigue en pantalla.
    if (aplicar(nuevo)) avisar('Pago guardado.');
    else ({ editando, borrador, acordado } = anterior);
  };

  return el('form', { onsubmit: guardar, novalidate: true },
    el('div', { class: 'acordado' },
      el('p', { class: 'suave' }, `Debían pagarte ${$(esperado())}`),
      boton('Cambiar', 'al-borde chico', abrirAcordado)),
    pagado.nodo,
    el('div', { class: 'atajos' },
      boton('Completo', 'contorno', () => pagado.poner(L.formatearEscritura(String(esperado())))),
      boton('Nada', 'contorno', () => pagado.poner('0'))),
    efecto,
    el('button', { class: 'boton principal' }, 'Guardar pago'),
    editando && el('div', { class: 'pie' }, boton('Cancelar', '', () => irA(fecha))));
}

// ---------- Historial ----------

function vistaHistorial() {
  const meses = L.porMes(estado);
  return el('section', { class: 'historial' },
    el('h2', null, 'Historial'),
    meses.length === 0 && el('p', { class: 'suave' }, 'Aquí verás cada día que registres y cómo va cambiando la deuda.'),
    meses.map((m, i) => el('details', {
      class: 'mes',
      open: mesesAbiertos.get(m.mes) ?? i === 0,
      ontoggle: (e) => mesesAbiertos.set(m.mes, e.target.open),
    },
      el('summary', null,
        el('div', null,
          el('h3', null, mayuscula(mesYAno(`${m.mes}-01`))),
          el('p', { class: 'suave chico' }, `Recibiste ${$(m.recibido)} de ${$(m.esperado)}`)),
        dibujo('derecha')),
      el('ul', null, m.lista.map((mov) => el('li', null, fila(mov)))))),
    estado.deudaInicial > 0 && el('p', { class: 'suave chico' }, `La cuenta empezó con una deuda anterior de ${$(estado.deudaInicial)}.`));
}

function fila(m) {
  const esDia = m.tipo === 'dia';
  const { clase, texto } = esDia ? comparar(m) : { clase: 'listo', texto: `Abono ${$(m.monto)}` };
  const abrir = esDia
    ? () => { irA(m.fecha); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    : () => abrirAbono(m);
  return el('button', { type: 'button', class: 'fila', onclick: abrir },
    el('span', null,
      el('b', null, mayuscula(soloDia(m.fecha))),
      el('span', { class: 'suave chico' }, esDia ? `${$(m.pagado)} de ${$(m.esperado)}` : 'Pago de deuda')),
    el('span', null,
      el('b', { class: clase }, texto),
      el('span', { class: 'suave chico' }, m.deuda < 0 ? `A favor de ellos ${$(-m.deuda)}` : `Deuda ${$(m.deuda)}`)));
}

// ---------- Hojas ----------

function abrirHoja(titulo, accion, alGuardar, ...cuerpo) {
  const hoja = el('dialog', { class: 'hoja', 'aria-label': titulo, onclose: () => hoja.remove() });
  hoja.append(el('form', {
    novalidate: true,
    onsubmit: (e) => { e.preventDefault(); if (alGuardar() !== false) hoja.close(); },
  },
    el('header', null,
      boton('Cancelar', 'al-borde', () => hoja.close()),
      el('h2', null, titulo),
      el('button', { class: 'boton al-borde' }, accion)),
    el('div', { class: 'cuerpo' }, cuerpo)));
  document.body.append(hoja);
  hoja.showModal();
  return hoja;
}

function confirmar(titulo, texto, accion, alAceptar) {
  const d = el('dialog', { class: 'confirmar', 'aria-label': titulo, onclose: () => d.remove() },
    el('h2', null, titulo),
    el('p', { class: 'suave' }, texto),
    boton(accion, 'principal peligro', () => { d.close(); alAceptar(); }),
    boton('Cancelar', '', () => d.close()));
  document.body.append(d);
  d.showModal();
}

function abrirAcordado() {
  const c = campoMonto({
    id: 'acordado',
    etiqueta: 'Pago acordado de este día',
    valor: L.formatearEscritura(String(acordado ?? L.tarifaEn(estado, fecha))),
    ayuda: 'Solo cambia este día. Para cambiar tu pago de siempre, entra en Ajustes.',
    autofocus: true,
  });
  abrirHoja('Este día', 'Aceptar', () => {
    const monto = c.leer();
    if (monto === null) { c.fallar('Escribe cuánto debían pagarte.'); return false; }
    acordado = monto;
    dibujar();
  }, c.nodo);
}

function abrirAbono(abono) {
  const deuda = L.deudaTotal(estado) + (abono?.monto ?? 0);
  const monto = campoMonto({
    id: 'abono',
    etiqueta: '¿Cuánto te abonaron?',
    valor: abono ? L.formatearEscritura(String(abono.monto)) : '',
    ayuda: 'Solo lo que te dieron aparte del pago del día.',
    autofocus: true,
  });
  const error = el('p', { class: 'error', role: 'alert' });
  const dia = el('input', { id: 'abono-fecha', type: 'date', value: abono?.fecha ?? hoy, max: hoy });
  const hoja = abrirHoja(abono ? 'Corregir abono' : 'Registrar abono', 'Guardar', () => {
    const n = monto.leer();
    if (!n) { monto.fallar('Escribe un monto mayor que cero.'); return false; }
    if (!L.esFecha(dia.value) || dia.value > hoy) {
      error.textContent = 'Elige un día que ya haya pasado, o el de hoy.';
      dia.focus();
      return false;
    }
    const id = abono?.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (!aplicar(L.guardarAbono(estado, { id, fecha: dia.value, monto: n }))) return false;
    avisar('Abono guardado.');
  },
    monto.nodo,
    deuda > 0 && el('div', { class: 'atajos' },
      boton(`Toda la deuda: ${$(deuda)}`, 'contorno', () => monto.poner(L.formatearEscritura(String(deuda))))),
    el('div', { class: 'campo seccion' },
      el('label', { for: 'abono-fecha' }, 'Día'), el('div', { class: 'caja' }, dia), error),
    abono && el('div', { class: 'seccion' },
      boton('Borrar abono', 'peligro al-borde', () => {
        hoja.close();
        aplicarConDeshacer(L.borrarAbono(estado, abono.id), 'Abono borrado.');
      })));
}

function abrirAjustes() {
  const tarifaActual = L.tarifaEn(estado, hoy);
  const tarifa = campoMonto({
    id: 'tarifa',
    etiqueta: 'Pago diario acordado',
    valor: L.formatearEscritura(String(tarifaActual)),
    ayuda: 'Un cambio se aplica desde hoy. Los días ya registrados quedan igual.',
  });
  const inicial = campoMonto({
    id: 'inicial',
    etiqueta: 'Deuda anterior',
    valor: estado.deudaInicial ? L.formatearEscritura(String(estado.deudaInicial)) : '',
    ayuda: 'Lo que ya te debían antes de empezar a usar la app.',
  });
  const hoja = abrirHoja('Ajustes', 'Guardar', () => {
    const monto = tarifa.leer();
    if (!monto) { tarifa.fallar('Escribe un monto mayor que cero.'); return false; }
    let nuevo = { ...estado, deudaInicial: inicial.leer() ?? 0 };
    if (monto !== tarifaActual) nuevo = L.fijarTarifa(nuevo, monto, hoy);
    if (!aplicar(nuevo)) return false;
    avisar('Ajustes guardados.');
  },
    tarifa.nodo,
    inicial.nodo,
    el('div', { class: 'seccion' },
      el('h3', null, 'Copia de seguridad'),
      el('p', { class: 'suave' },
        'Tus datos están solo en este iPhone. Guarda una copia de vez en cuando por si lo pierdes o borras la app. ',
        estado.ultimaCopia ? `Última copia: ${fechaConAno(estado.ultimaCopia)}.` : 'Aún no tienes ninguna.'),
      el('div', { class: 'atajos' },
        boton('Guardar copia', 'contorno', async () => { if (await guardarCopia()) hoja.close(); }),
        boton('Recuperar copia', 'contorno', () => elegirCopia(() => hoja.close())))),
    el('div', { class: 'seccion' },
      boton('Borrar todos los datos', 'peligro al-borde', () => confirmar(
        '¿Borrar todos los datos?',
        `Se borrarán ${contenido(estado)}. No se puede deshacer.`,
        'Borrar todo',
        () => { hoja.close(); if (aplicar(L.estadoVacio())) irA(hoy); },
      ))));
}

// ---------- Copias ----------

function contenido(e) {
  const d = Object.keys(e.dias).length;
  const a = e.abonos.length;
  return `${d} ${d === 1 ? 'día' : 'días'} y ${a} ${a === 1 ? 'abono' : 'abonos'}`;
}

async function guardarCopia() {
  const copia = { ...estado, ultimaCopia: hoy };
  const archivo = new File([JSON.stringify(copia, null, 2)], `jornal-copia-${hoy}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo] });
    } catch (e) {
      if (e.name !== 'AbortError') avisar('No se pudo crear la copia. Vuelve a intentarlo.');
      return false;
    }
  } else {
    const url = URL.createObjectURL(archivo);
    el('a', { href: url, download: archivo.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  if (aplicar({ ...estado, ultimaCopia: hoy })) avisar('Copia creada.');
  return true;
}

function elegirCopia(alTerminar) {
  const input = el('input', { type: 'file', accept: '.json,application/json' });
  input.addEventListener('change', async () => {
    let datos = null;
    try { datos = L.validar(JSON.parse(await input.files[0].text())); } catch { /* se avisa abajo */ }
    if (!datos || datos.tarifas.length === 0) {
      avisar('Ese archivo no es una copia de Jornal. Elige uno que empiece con «jornal-copia».');
      return;
    }
    const recuperar = () => { alTerminar?.(); if (aplicar(datos)) { irA(hoy); avisar('Copia recuperada.'); } };
    if (estado.tarifas.length === 0) recuperar();
    else {
      confirmar('¿Reemplazar tus datos?',
        `La copia tiene ${contenido(datos)}. Reemplazará lo que hay ahora: ${contenido(estado)}.`,
        'Reemplazar datos', recuperar);
    }
  });
  input.click();
}

// ---------- Primer uso ----------

// En iPhone, Safari y la app instalada guardan sus datos por separado:
// conviene instalar antes de registrar algo.
function faltaInstalar() {
  return !seguirEnSafari && /iPhone|iPad|iPod/.test(navigator.userAgent)
    && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches;
}

function vistaInstalar() {
  return el('section', { class: 'inicio' },
    el('h1', null, 'Primero, instala Jornal en tu iPhone'),
    el('p', { class: 'suave' }, 'Así funciona sin internet y tus datos quedan bien guardados.'),
    el('ol', { class: 'pasos' },
      el('li', null, 'En Safari, toca el botón Compartir. Si no lo ves, está dentro del botón con tres puntos.'),
      el('li', null, 'Baja y elige «Agregar a Inicio».'),
      el('li', null, 'Toca «Agregar» y abre Jornal desde su ícono.')),
    boton('Seguir sin instalar', 'contorno', () => { seguirEnSafari = true; dibujar(); }));
}

function vistaInicio() {
  const tarifa = campoMonto({ id: 'tarifa-inicial', etiqueta: 'Pago diario acordado' });
  const inicial = campoMonto({
    id: 'deuda-inicial', etiqueta: '¿Ya te deben algo? (opcional)',
    ayuda: 'Si la cuenta empieza en cero, déjalo vacío.',
  });
  return el('form', {
    class: 'inicio', novalidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      const monto = tarifa.leer();
      if (!monto) { tarifa.fallar('Escribe un monto mayor que cero.'); return; }
      navigator.storage?.persist?.();
      aplicar(L.fijarTarifa({ ...estado, deudaInicial: inicial.leer() ?? 0 }, monto, hoy));
      window.scrollTo(0, 0);
    },
  },
    el('h1', null, '¿Cuánto te deben pagar por día?'),
    el('p', { class: 'suave' }, 'Cada día anotas lo que recibiste y Jornal suma lo que falta.'),
    tarifa.nodo,
    inicial.nodo,
    el('button', { class: 'boton principal' }, 'Empezar'),
    boton('Recuperar una copia', '', () => elegirCopia()));
}

// ---------- Avisos ----------

let relojAviso;
function avisar(mensaje, deshacer) {
  clearTimeout(relojAviso);
  const quitar = () => { aviso.replaceChildren(); aviso.hidePopover?.(); };
  aviso.replaceChildren(
    el('span', null, mensaje),
    ...(deshacer ? [boton('Deshacer', '', () => { quitar(); deshacer(); })] : []));
  // Se vuelve a mostrar para quedar por encima de cualquier hoja abierta.
  aviso.hidePopover?.();
  aviso.showPopover?.();
  relojAviso = setTimeout(quitar, deshacer ? 8000 : 4000);
}

// ---------- Arranque ----------

// La app puede quedar abierta de un día para otro.
function revisarFecha() {
  const ahora = L.aISO(new Date());
  if (ahora === hoy) return;
  const mirabaHoy = fecha === hoy;
  hoy = ahora;
  // Si había algo escrito sin guardar, se queda en el día al que pertenece.
  if (mirabaHoy && borrador === '') irA(hoy);
  else dibujar();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) revisarFecha(); });
setInterval(revisarFecha, 30_000);
window.addEventListener('storage', (e) => { if (e.key === CLAVE) { estado = cargar(); dibujar(); } });

dibujar();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* sin modo sin conexión */ });
