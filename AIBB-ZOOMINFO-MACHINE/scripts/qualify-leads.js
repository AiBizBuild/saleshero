'use strict';

/**
 * qualify-leads.js
 *
 * Filters scored leads to real prospects.
 * Rejects: directory/aggregator sites, missing contact info, score >= threshold.
 */

const DIRECTORY_DOMAINS = [
  'yelp.com', 'yellowpages.com', 'manta.com', 'bbb.org', 'angieslist.com',
  'angi.com', 'houzz.com', 'thumbtack.com', 'bark.com', 'homeadvisor.com',
  'facebook.com', 'linkedin.com', 'instagram.com', 'twitter.com', 'x.com',
  'mapquest.com', 'whitepages.com', 'superpages.com', 'bizbuysell.com',
  'merchantcircle.com', 'foursquare.com', 'citysearch.com', 'brownbook.net',
  'cylex.us', 'hotfrog.com', 'n49.com', 'dandb.com', 'bizapedia.com',
  'chamberofc.com', 'alignable.com', 'nextdoor.com', 'crunchbase.com',
];

const fs = require('fs');
const path = require('path');
const { parseCSV, toCSV } = require('../lib/csv');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseArgs() {
  const args = process.argv.slice(2);
  let clientName = null;
  let dryRun = false;
  let scoreThreshold = 60;
  for (const arg of args) {
    if (arg.startsWith('--client=')) clientName = arg.split('=')[1];
    else if (arg === '--dry-run') dryRun = true;
    else if (arg.startsWith('--score-threshold=')) scoreThreshold = parseInt(arg.split('=')[1], 10);
  }
  if (!clientName) { console.error('Error: --client=<name> is required'); process.exit(1); }
  return { clientName, dryRun, scoreThreshold };
}

function loadConfig(clientName) {
  const cfgPath = path.join(__dirname, '..', 'config', 'clients', `${clientName}.json`);
  if (!fs.existsSync(cfgPath)) { console.error(`No config for client "${clientName}"`); process.exit(1); }
  return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
}

function isDirectory(website) {
  if (!website) return false;
  try {
    const host = new URL(website.startsWith('http') ? website : 'https://' + website).hostname
      .replace(/^www\./, '');
    return DIRECTORY_DOMAINS.some(d => host === d || host.endsWith('.' + d));
  } catch { return false; }
}

function qualify(lead, scoreThreshold) {
  const score = parseInt(lead.ai_score, 10);
  if (!lead.email && !lead.phone) return 'no email or phone';
  if (lead.email && !EMAIL_RE.test(lead.email)) return 'invalid email';
  if (!lead.website && !lead.phone) return 'no website and no phone';
  if (lead.website && isDirectory(lead.website)) return `directory/aggregator domain: ${lead.website}`;
  if (lead.scan_status === 'UNSCANNABLE') return 'UNSCANNABLE (bot-challenge page)';
  if (!isNaN(score) && score >= scoreThreshold) return `AI score ${score} >= threshold ${scoreThreshold} (already visible)`;
  return null;
}

async function run() {
  const { clientName, dryRun, scoreThreshold } = parseArgs();
  const config = loadConfig(clientName);
  const outputDir = path.join(__dirname, '..', config.output_folder_name);
  const inputPath = path.join(outputDir, 'leads_scored.csv');

  if (!fs.existsSync(inputPath)) {
    console.error(`[qualify-leads] Input not found: ${inputPath}`);
    console.error('  Run score-leads.js first.');
    process.exit(1);
  }

  const leads = parseCSV(fs.readFileSync(inputPath, 'utf8'));
  console.log(`[qualify-leads] Qualifying ${leads.length} leads | score threshold: <${scoreThreshold}`);

  const qualified = [];
  const rejected = [];

  for (const lead of leads) {
    const reason = qualify(lead, scoreThreshold);
    if (reason) rejected.push({ ...lead, reject_reason: reason });
    else qualified.push(lead);
  }

  console.log(`  Qualified: ${qualified.length} | Rejected: ${rejected.length}`);

  if (dryRun) {
    console.log('[qualify-leads] Dry-run — no files written.');
    console.log('  Sample qualified:', qualified[0] || '(none)');
    return;
  }

  fs.mkdirSync(outputDir, { recursive: true });
  const qualPath = path.join(outputDir, 'leads_qualified.csv');
  const rejPath = path.join(outputDir, 'leads_rejected.csv');
  fs.writeFileSync(qualPath, toCSV(qualified), 'utf8');
  fs.writeFileSync(rejPath, toCSV(rejected), 'utf8');

  console.log(`[qualify-leads] Done.`);
  console.log(`  Qualified → ${qualPath}`);
  console.log(`  Rejected  → ${rejPath}`);
}

run().catch(err => { console.error('[qualify-leads] Fatal:', err.message); process.exit(1); });
