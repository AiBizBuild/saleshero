'use strict';

/**
 * run-pipeline.js
 *
 * Orchestrates all pipeline stages for a given client.
 * Stops immediately and reports clearly if any stage fails.
 *
 * Usage:
 *   node scripts/run-pipeline.js --client=aibb /path/to/zoominfo.csv [--dry-run]
 *   node scripts/run-pipeline.js --client=aibb /path/to/zoominfo.csv --live
 */

const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const SCRIPTS = path.join(__dirname);

function parseArgs() {
  const args = process.argv.slice(2);
  let clientName = null;
  let csvPath = null;
  let live = false;
  let dryRun = false;

  for (const arg of args) {
    if (arg.startsWith('--client=')) clientName = arg.split('=')[1];
    else if (arg === '--live') live = true;
    else if (arg === '--dry-run') dryRun = true;
    else if (!arg.startsWith('--')) csvPath = arg;
  }

  if (!clientName) { console.error('Error: --client=<name> is required'); process.exit(1); }
  if (!csvPath) { console.error('Error: ZoomInfo CSV path is required'); process.exit(1); }

  const mode = live ? '--live' : '--dry-run';
  return { clientName, csvPath, mode, live };
}

function loadConfig(clientName) {
  const cfgPath = path.join(__dirname, '..', 'config', 'clients', `${clientName}.json`);
  if (!fs.existsSync(cfgPath)) {
    console.error(`Error: No config found for client "${clientName}"`);
    console.error(`  Expected: ${cfgPath}`);
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
}

function runStage(label, scriptName, extraArgs = []) {
  const scriptPath = path.join(SCRIPTS, scriptName);
  const fullArgs = [scriptPath, ...extraArgs];

  console.log(`\n${'─'.repeat(60)}`);
  console.log(`▶ STAGE: ${label}`);
  console.log(`  Script: ${scriptName}`);
  console.log(`  Args:   ${extraArgs.join(' ')}`);
  console.log(`${'─'.repeat(60)}`);

  const startMs = Date.now();
  try {
    execFileSync(process.execPath, fullArgs, { stdio: 'inherit' });
    const elapsed = ((Date.now() - startMs) / 1000).toFixed(1);
    console.log(`✓ ${label} completed in ${elapsed}s`);
  } catch (err) {
    const elapsed = ((Date.now() - startMs) / 1000).toFixed(1);
    console.error(`\n✗ STAGE FAILED: ${label} (after ${elapsed}s)`);
    console.error(`  Exit code: ${err.status}`);
    console.error(`  Pipeline halted. Fix the error above and re-run.`);
    process.exit(err.status || 1);
  }
}

async function run() {
  const { clientName, csvPath, mode, live } = parseArgs();
  const config = loadConfig(clientName);

  const banner = live
    ? 'LIVE MODE — real emails and SMS will be sent'
    : 'DRY-RUN MODE — no emails or SMS will be sent';

  console.log('\n' + '='.repeat(60));
  console.log('  AIBB ZOOMINFO PIPELINE');
  console.log(`  Client:  ${clientName} (${config.sender_name})`);
  console.log(`  CSV:     ${csvPath}`);
  console.log(`  Output:  ${config.output_folder_name}/`);
  console.log(`  ${banner}`);
  console.log('='.repeat(60));

  // Stages 1-4: pure data transforms — always write output files.
  // --dry-run only suppresses network sends in stages 5-6.
  const dataArgs = [`--client=${clientName}`];
  const sendArgs = [`--client=${clientName}`, mode];

  runStage('1. Import ZoomInfo', 'import-zoominfo.js', [csvPath, ...dataArgs]);
  runStage('2. Score Leads',     'score-leads.js',      dataArgs);
  runStage('3. Qualify Leads',   'qualify-leads.js',    dataArgs);
  runStage('4. Write Outreach',  'write-outreach.js',   dataArgs);
  runStage('5. Send Email',      'send-outreach.js',    sendArgs);
  runStage('6. Send SMS',        'send-sms.js',         sendArgs);

  console.log('\n' + '='.repeat(60));
  console.log('  PIPELINE COMPLETE');
  console.log(`  Output folder: ${config.output_folder_name}/`);
  console.log('='.repeat(60) + '\n');
}

run().catch(err => { console.error('[run-pipeline] Fatal:', err.message); process.exit(1); });
