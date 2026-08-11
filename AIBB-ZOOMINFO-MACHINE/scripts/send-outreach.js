'use strict';

/**
 * send-outreach.js
 *
 * Sends emails via the configured email provider adapter.
 * DEFAULTS TO DRY-RUN. Pass --live to actually send.
 */

const fs = require('fs');
const path = require('path');
const { parseCSV } = require('../lib/csv');
const { loadEmailProvider } = require('../providers/load-provider');

function parseArgs() {
  const args = process.argv.slice(2);
  let clientName = null;
  let live = false;
  for (const arg of args) {
    if (arg.startsWith('--client=')) clientName = arg.split('=')[1];
    else if (arg === '--live') live = true;
  }
  if (!clientName) { console.error('Error: --client=<name> is required'); process.exit(1); }
  return { clientName, dryRun: !live };
}

function loadConfig(clientName) {
  const cfgPath = path.join(__dirname, '..', 'config', 'clients', `${clientName}.json`);
  if (!fs.existsSync(cfgPath)) { console.error(`No config for client "${clientName}"`); process.exit(1); }
  return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
}

async function run() {
  const { clientName, dryRun } = parseArgs();
  const config = loadConfig(clientName);
  const outputDir = path.join(__dirname, '..', config.output_folder_name);
  const inputPath = path.join(outputDir, 'outreach_ready.csv');

  if (!fs.existsSync(inputPath)) {
    console.error(`[send-outreach] Input not found: ${inputPath}`);
    console.error('  Run write-outreach.js first.');
    process.exit(1);
  }

  const leads = parseCSV(fs.readFileSync(inputPath, 'utf8'));
  const emailProvider = loadEmailProvider(config);

  console.log(`[send-outreach] Client: ${clientName} | Provider: ${config.email_provider} | Mode: ${dryRun ? 'DRY-RUN' : 'LIVE'}`);
  console.log(`  ${leads.length} emails queued`);

  if (dryRun) {
    console.log('\n[send-outreach] DRY-RUN — no emails sent. Preview:\n');
    for (const lead of leads) {
      if (!lead.email) { console.log(`  SKIP (no email): ${lead.business_name}`); continue; }
      console.log(`  → To: ${lead.email}`);
      console.log(`    Subject: ${lead.email_subject}`);
      console.log(`    Body preview: ${lead.email_body.slice(0, 80).replace(/\n/g, ' ')}...`);
      console.log('');
    }
    console.log('[send-outreach] Dry-run complete. Pass --live to send for real.');
    return;
  }

  let sent = 0, failed = 0;
  for (const lead of leads) {
    if (!lead.email) { console.log(`  SKIP (no email): ${lead.business_name}`); continue; }
    try {
      await emailProvider.send(lead.email, lead.email_subject, lead.email_body, config);
      console.log(`  ✓ Sent to ${lead.email} (${lead.business_name})`);
      sent++;
      await new Promise(r => setTimeout(r, 300));
    } catch (err) {
      console.error(`  ✗ Failed to ${lead.email}: ${err.message}`);
      failed++;
    }
  }

  console.log(`\n[send-outreach] Complete. Sent: ${sent} | Failed: ${failed}`);
}

run().catch(err => { console.error('[send-outreach] Fatal:', err.message); process.exit(1); });
