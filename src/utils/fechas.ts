const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** «1 dic»: el día como lo escribe el reporte por correo (hora de la Ciudad de México). */
export function diaCorto(ms: number): string {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'numeric' })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  )
  return `${Number(partes.day)} ${MESES_CORTOS[Number(partes.month) - 1]}`
}
