// Excel, LibreOffice and Sheets run a cell that starts like this, also inside quotes. The four last
// characters are the full-width forms of `=+-@`, which Excel reads the same way.
const FORMULA_START = /^(?:[\t\r\n]|\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20])/

function csvField(value: string): string {
  const text = FORMULA_START.test(value) ? `'${value}` : value
  return `"${text.replaceAll('"', '""')}"`
}

/** Every field is quoted, and one that a spreadsheet would run as a formula starts with `'`. */
export function toCsv(rows: string[][]): string {
  // Excel opens a file without a BOM in the system code page and garbles é and ü.
  return '\uFEFF' + rows.map((row) => row.map(csvField).join(',')).join('\r\n')
}
