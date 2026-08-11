'use strict';

/**
 * import-zoominfo.js
 *
 * Reads a ZoomInfo CSV export, dedupes, validates, and outputs two files:
 *   leads_ready_to_score.csv  — valid leads
 *   zoominfo_skipped.csv      — invalid rows with a reason column
 *
 * Usage:
 *   node scripts/import-zoominfo.js --client=aibb /path/to/zoominfo_export.csv [--dry-run]
 *
 * COLUMN MAPPING — adjust these keys to match the actual ZoomInfo export headers.
 * ZoomInfo column names vary by export type (Companies, Contacts, Combined).
 * These are best-guess defaults based on standard ZoomInfo field names.
 */
const COLUMN_MAP = {
  // ZoomInfo header name              → internal field name
  'Company Name':                       'business_name',
  'Website':                            'website',
  'First Name':                         'first_name',
  'Last Name':                          'last_name',
  'Job Title':                          'title',
  'Email Address':                      'email',
  'Direct Phone Number':                'phone',
  'HQ Phone':                           'phone_hq',
  'City':                               'city',
  'State':                              'state',
  'Industry':                           'industry',

  // --- LIKELY ALTERNATES (comment/uncomment as needed after seeing real export) ---
  // 'Company':                         'business_name',
  // 'Contact First Name':              'first_name',
  // 'Contact Last Name':               'last_name',
  // 'Title':                           'title',
  // 'Email':                           'email',
  // 'Phone':                           'phone',
  // 'Mobile Phone Number':             'phone',
  // 'Headquarters Phone':              'phone_hq',
  // 'Company City':                    'city',
  // 'Company State':                   'state',
  // 'Primary Industry':                'industry',
  // 'Web Address':                     'website',
};

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseArgs() {
  const args = process.argv.slice(2);
  let csvPath = null;
  let clientName = null;
  let dryRun = false;

  for (const arg of args) {
    if (arg.startsWith('--client=')) clientName = arg.split('=')[1];
    else if (arg === '--dry-run') dryRun = true;
    else if (!arg.startsWith('--')) csvPath = arg;
  }

  if (!clientName) { console.error('Error: --client=<name> is required'); process.exit(1); }
  if (!csvPath) { console.error('Error: CSV path argument is required'); process.exit(1); }
  return { csvPath, clientName, dryRun };
}

function loadConfig(clientName) {
  const cfgPath = path.join(__dirname, '..', 'config', 'clients', `${clientName}.json`);
  if (!fs.existsSync(cfgPath)) {
    console.error(`Error: No config found for client "${clientName}" at ${cfgPath}`);
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
}

function parseCSVLine(line) {
  const fields = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

async function readCSV(csvPath) {
  const lines = [];
  const rl = readline.createInterface({ input: fs.createReadStream(csvPath) });
  for await (const line of rl) lines.push(line);
  return lines;
}

function mapRow(headers, rawFields) {
  const raw = {};
  headers.forEach((h, i) => { raw[h] = (rawFields[i] || '').trim(); });

  const mapped = {};
  for (const [csvHeader, internalName] of Object.entries(COLUMN_MAP)) {
    if (raw[csvHeader] !== undefined) mapped[internalName] = raw[csvHeader];
  }

  for (const [h, v] of Object.entries(raw)) {
    if (!Object.keys(COLUMN_MAP).includes(h)) mapped[`_raw_${h}`] = v;
  }

  if (!mapped.phone && mapped.phone_hq) mapped.phone = mapped.phone_hq;

  return mapped;
}

function validate(row) {
  if (!row.business_name) return 'missing business_name';
  if (!row.email && !row.phone) return 'missing both email and phone';
  if (row.email && !EMAIL_RE.test(row.email)) return `invalid email format: ${row.email}`;
  if (!row.website && !row.phone) return 'missing both website and phone';
  return null;
}

async function run() {
  const { csvPath, clientName, dryRun } = parseArgs();
  const config = loadConfig(clientName);
  const outputDir = path.join(__dirname, '..', config.output_folder_name);

  if (!fs.existsSync(csvPath)) {
    console.error(`Error: CSV file not found: ${csvPath}`);
    process.exit(1);
  }

  console.log(`[import-zoominfo] Client: ${clientName} | File: ${csvPath} | Dry-run: ${dryRun}`);

  const lines = await readCSV(csvPath);
  if (lines.length < 2) { console.error('Error: CSV is empty or has only headers'); process.exit(1); }

  const headers = parseCSVLine(lines[0]);
  const rows = lines.slice(1).filter(l => l.trim());

  const seen = new Set();
  const valid = [];
  const skipped = [];

  for (let i = 0; i < rows.length; i++) {
    const fields = parseCSVLine(rows[i]);
    const mapped = mapRow(headers, fields);
    const reason = validate(mapped);

    if (reason) {
      skipped.push({ ...mapped, skip_reason: reason });
      continue;
    }

    const dedupe_key = `${(mapped.business_name || '').toLowerCase()}|${(mapped.email || '').toLowerCase()}`;
    if (seen.has(dedupe_key)) {
      skipped.push({ ...mapped, skip_reason: 'duplicate (business_name+email)' });
      continue;
    }
    seen.add(dedupe_key);
    valid.push(mapped);
  }

  console.log(`  Total rows: ${rows.length} | Valid: ${valid.length} | Skipped: ${skipped.length}`);

  if (dryRun) {
    console.log('[import-zoominfo] Dry-run mode — no files written.');
    console.log('  Sample valid row:', valid[0] || '(none)');
    return;
  }

  fs.mkdirSync(outputDir, { recursive: true });

  const toCSV = (rows) => {
    if (!rows.length) return '';
    const keys = Object.keys(rows[0]).filter(k => !k.startsWith('_raw_'));
    const header = keys.join(',');
    const dataLines = rows.map(r =>
      keys.map(k => `"${(r[k] || '').replace(/"/g, '""')}"`).join(',')
    );
    return [header, ...dataLines].join('\n');
  };

  const validPath = path.join(outputDir, 'leads_ready_to_score.csv');
  const skippedPath = path.join(outputDir, 'zoominfo_skipped.csv');

  fs.writeFileSync(validPath, toCSV(valid), 'utf8');
  fs.writeFileSync(skippedPath, toCSV(skipped), 'utf8');

  console.log(`[import-zoominfo] Done.`);
  console.log(`  Valid leads  → ${validPath}`);
  console.log(`  Skipped rows → ${skippedPath}`);
}

run().catch(err => { console.error('[import-zoominfo] Fatal:', err.message); process.exit(1); });
