/**
 * Utilidades para Parseo y Formato de Precios en Moneda Argentina (ARS)
 * Soporta formatos de tua.ar: "$7.028,00", "$28.568,96", "$ 7000", "12500.50", etc.
 */

export function parseArgentinePrice(val) {
  if (typeof val === 'number') {
    return isNaN(val) ? 0 : val
  }
  if (!val) return 0

  let str = String(val).trim()
  const isNegative = str.startsWith('-')
  // Remover símbolo de pesos, monedas (ARS, USD, etc.) y caracteres no numéricos conservando dígitos, puntos y comas
  str = str.replace(/[^0-9.,]/g, '').trim()
  if (!str) return 0

  // Si contiene coma decimal (formato estándar argentino: 7.028,00)
  if (str.includes(',')) {
    // Quitar puntos de miles y reemplazar coma por punto
    str = str.split('.').join('').replace(',', '.')
  } else {
    // Si no tiene coma pero tiene puntos (ej: 7.000)
    const dotCount = (str.match(/\./g) || []).length
    if (dotCount > 1) {
      str = str.split('.').join('')
    } else if (dotCount === 1) {
      const parts = str.split('.')
      // Si la parte tras el punto tiene 3 dígitos, era separador de miles (ej: 7.000)
      if (parts[1].length === 3) {
        str = parts.join('')
      }
    }
  }

  // Quitar cualquier carácter que no sea dígito o punto decimal
  str = str.replace(/[^0-9.]/g, '')

  const num = parseFloat(str)
  if (isNaN(num)) return 0
  return isNegative ? -num : num
}

export function formatArgentinePrice(val) {
  const num = typeof val === 'number' ? val : parseArgentinePrice(val)
  return `$${num.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
