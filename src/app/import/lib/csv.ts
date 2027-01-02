// Excel, LibreOffice and Sheets run a cell that starts like this, also inside quotes. The four last
// characters are the full-width forms of `=+-@`, which Excel reads the same way.
// Excel with Dutch settings splits this file on `;`. The quotes then do not hold, so a `;`, a tab or
// a line break inside a value also starts a cell. A signed number is safe and stays a number.
const FORMULA_START =
  /(^|[;\t\r\n])(?![+-]\d+(?:[.,]\d+)*(?:[;\t\r\n]|$))(?=(?:"|[^\S\t\r\n])*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20])/g

function csvField(value: string): string {
  const text = value.replace(FORMULA_START, "$1'")
  return `"${text.replaceAll('"', '""')}"`
}

/** Every field is quoted, and a `'` stands before each part that a spreadsheet would run. */
export function toCsv(rows: string[][]): string {
  // Excel opens a file without a BOM in the system code page and garbles é and ü.
  return '\uFEFF' + rows.map((row) => row.map(csvField).join(',')).join('\r\n')
}
