// Keep physical line numbers, even when one quoted field spans several lines.
export function parseCSV(source, file) {
  const input = source.replace(/^\uFEFF/, '')
  const rows = []
  let fields = [], field = '', line = 1, start = 1, quoted = false, closed = false
  function finishField() {
    fields.push(field)
    field = ''
    closed = false
  }
  function finishRow() {
    finishField()
    rows.push({ fields, line: start })
    fields = []
  }
  for (let i = 0; i < input.length; i++) {
    const c = input[i]
    if (quoted) {
      if (c === '"') {
        if (input[i + 1] === '"') { field += '"'; i++ }
        else { quoted = false; closed = true }
      } else {
        field += c
        if (c === '\n' || (c === '\r' && input[i + 1] !== '\n')) line++
      }
    } else if (c === ',') {
      finishField()
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && input[i + 1] === '\n') i++
      finishRow()
      start = ++line
    } else if (c === '"' && !field && !closed) {
      quoted = true
    } else {
      if (c === '"' || closed) throw Error(`${file}:${line} 따옴표 위치가 잘못되었습니다.`)
      field += c
    }
  }
  if (quoted) throw Error(`${file}:${start} 닫히지 않은 따옴표입니다.`)
  if (closed || field || fields.length) finishRow()
  return rows
}
