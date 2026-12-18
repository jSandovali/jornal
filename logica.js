// Cálculos de la app. Sin pantalla ni almacenamiento, para poder probarlos aparte.
// Los montos son enteros. Las fechas son textos 'AAAA-MM-DD' en hora local.

export const MONTO_MAXIMO = 9_999_999_999;

export function estadoVacio() {
  return { version: 1, tarifas: [], deudaInicial: 0, dias: {}, abonos: [], ultimaCopia: null };
}

// ---------- Fechas ----------

export function aISO(d) {
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mes}-${dia}`;
}

export function aFecha(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d);
}

export function sumarDias(iso, n) {
  const d = aFecha(iso);
  d.setDate(d.getDate() + n);
  return aISO(d);
}

export function esFecha(v) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && aISO(aFecha(v)) === v;
}

// ---------- Montos ----------

function conPuntos(digitos) {
  return digitos.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatear(n) {
  return (n < 0 ? '−' : '') + '$' + conPuntos(String(Math.abs(n)));
}

// '' -> null (no escribió nada), '0' -> 0, '25.000' -> 25000, '25.000,50' -> 25000
export function leerMonto(texto) {
  const digitos = String(texto).split(',')[0].replace(/\D/g, '');
  return digitos === '' ? null : Math.min(Number(digitos), MONTO_MAXIMO);
}

export function formatearEscritura(texto) {
  const n = leerMonto(texto);
  return n === null ? '' : conPuntos(String(n));
}

// ---------- Cambios (devuelven un estado nuevo) ----------

// El pago diario vigente en una fecha. Antes de la primera tarifa se usa la primera.
export function tarifaEn(estado, fecha) {
  let vigente = estado.tarifas[0];
  for (const t of estado.tarifas) if (t.desde <= fecha) vigente = t;
  return vigente ? vigente.monto : null;
}

export function fijarTarifa(estado, monto, desde) {
  const tarifas = estado.tarifas
    .filter((t) => t.desde !== desde)
    .concat({ desde, monto })
    .sort((a, b) => (a.desde < b.desde ? -1 : 1));
  return { ...estado, tarifas };
}

// Cada día guarda su propio "esperado", así un aumento no altera los días anteriores.
export function guardarDia(estado, fecha, { esperado, pagado }) {
  return { ...estado, dias: { ...estado.dias, [fecha]: { esperado, pagado } } };
}

export function borrarDia(estado, fecha) {
  const { [fecha]: _, ...dias } = estado.dias;
  return { ...estado, dias };
}

export function guardarAbono(estado, abono) {
  const existe = estado.abonos.some((a) => a.id === abono.id);
  const abonos = existe
    ? estado.abonos.map((a) => (a.id === abono.id ? abono : a))
    : [...estado.abonos, abono];
  return { ...estado, abonos };
}

export function borrarAbono(estado, id) {
  return { ...estado, abonos: estado.abonos.filter((a) => a.id !== id) };
}

// ---------- Deuda ----------

// Positivo: te deben. Negativo: te pagaron por adelantado.
export function deudaTotal(estado) {
  let deuda = estado.deudaInicial;
  for (const d of Object.values(estado.dias)) deuda += d.esperado - d.pagado;
  for (const a of estado.abonos) deuda -= a.monto;
  return deuda;
}

// Todo en orden, del más antiguo al más nuevo, con la deuda que quedó después de cada uno.
export function movimientos(estado) {
  const dias = Object.entries(estado.dias).map(([fecha, d]) => ({ tipo: 'dia', fecha, ...d }));
  const abonos = estado.abonos.map((a) => ({ tipo: 'abono', ...a }));
  const orden = (a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0);
  // sort es estable: en la misma fecha, primero el día y después sus abonos.
  let deuda = estado.deudaInicial;
  return [...dias, ...abonos].sort(orden).map((m) => {
    deuda += m.tipo === 'dia' ? m.esperado - m.pagado : -m.monto;
    return { ...m, deuda };
  });
}

// Meses del más nuevo al más antiguo, y dentro de cada uno lo mismo.
export function porMes(estado) {
  const meses = new Map();
  for (const m of movimientos(estado).reverse()) {
    const clave = m.fecha.slice(0, 7);
    if (!meses.has(clave)) meses.set(clave, { mes: clave, esperado: 0, recibido: 0, lista: [] });
    const mes = meses.get(clave);
    mes.lista.push(m);
    mes.esperado += m.tipo === 'dia' ? m.esperado : 0;
    mes.recibido += m.tipo === 'dia' ? m.pagado : m.monto;
  }
  return [...meses.values()];
}

// ---------- Validación de datos guardados y copias ----------

const esMonto = (n) => Number.isInteger(n) && n >= 0 && n <= MONTO_MAXIMO;

// Devuelve un estado limpio, o null si los datos no son de esta app o están dañados.
export function validar(datos) {
  if (!datos || typeof datos !== 'object' || datos.version !== 1) return null;
  const { tarifas, deudaInicial, dias, abonos, ultimaCopia } = datos;
  if (!Array.isArray(tarifas) || !Array.isArray(abonos)) return null;
  if (!dias || typeof dias !== 'object' || Array.isArray(dias) || !esMonto(deudaInicial)) return null;
  if (!tarifas.every((t) => t && esFecha(t.desde) && esMonto(t.monto) && t.monto > 0)) return null;
  if (!Object.entries(dias).every(([f, d]) => esFecha(f) && d && esMonto(d.esperado) && esMonto(d.pagado))) return null;
  if (!abonos.every((a) => a && typeof a.id === 'string' && esFecha(a.fecha) && esMonto(a.monto) && a.monto > 0)) return null;
  if (new Set(abonos.map((a) => a.id)).size !== abonos.length) return null;
  if (tarifas.length === 0 && (Object.keys(dias).length > 0 || abonos.length > 0)) return null;
  return {
    version: 1,
    tarifas: tarifas
      .map(({ desde, monto }) => ({ desde, monto }))
      .sort((a, b) => (a.desde < b.desde ? -1 : 1)),
    deudaInicial,
    dias: Object.fromEntries(
      Object.entries(dias).map(([f, { esperado, pagado }]) => [f, { esperado, pagado }]),
    ),
    abonos: abonos.map(({ id, fecha, monto }) => ({ id, fecha, monto })),
    ultimaCopia: esFecha(ultimaCopia) ? ultimaCopia : null,
  };
}
