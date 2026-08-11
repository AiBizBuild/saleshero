'use strict';

/**
 * Shared CSV utilities — RFC 4180 compliant, handles quoted multi-line fields.
 */

function parseCSV(content) {
  const rows = [];
  let i = 0;
  const len = content.length;

  function parseField() {
    if (content[i] === '"') {
      i++; // skip opening quote
      let val = '';
      while (i < len) {
        if (content[i] === '"') {
          if (content[i + 1] === '"') { val += '"'; i += 2; } // escaped quote
          else { i++; break; } // closing quote
        } else {
          val += content[i++];
        }
      }
      return val;
    } else {
      let val = '';
      while (i < len && content[i] !== ',' && content[i] !== '\n' && content[i] !== '\r') {
        val += content[i++];
      }
      return val.trim();
    }
  }

  function parseRow() {
    const fields = [];
    while (i < len && content[i] !== '\n' && content[i] !== '\r') {
      fields.push(parseField());
      if (i < len && content[i] === ',') i++; // skip comma
    }
    if (content[i] === '\r') i++;
    if (content[i] === '\n') i++;
    return fields;
  }

  // Parse header row
  if (i >= len) return [];
  const headerFields = parseRow();
  const headers = headerFields.map(h => h.trim());

  // Parse data rows
  while (i < len) {
    if (content[i] === '\r' || content[i] === '\n') { i++; continue; }
    const fields = parseRow();
    if (fields.every(f => !f)) continue; // skip blank rows
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = fields[idx] || ''; });
    rows.push(obj);
  }

  return rows;
}

function toCSV(rows) {
  if (!rows.length) return '';
  const keys = Object.keys(rows[0]).filter(k => !k.startsWith('_raw_'));
  const header = keys.join(',');
  const lines = rows.map(r =>
    keys.map(k => {
      const val = (r[k] || '').toString().replace(/"/g, '""');
      return `"${val}"`;
    }).join(',')
  );
  return [header, ...lines].join('\n');
}

module.exports = { parseCSV, toCSV };
