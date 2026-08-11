'use strict';

/**
 * send-sms.js
 *
 * Sends SMS via the configured SMS provider adapter.
 * DEFAULTS TO DRY-RUN. Pass --live to actually send.
 * Logs every attempt to sms_log.csv in the client's output folder.
 */

const fs = require('fs');
const path = require('path');
const { parseCSV } = require('../lib/csv');
const { loadSmsProvider } = require('../providers/load-provider');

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

function appendSmsLog(logPath, entry) {
  const isNew = !fs.existsSync(logPath);
  const keys = ['timestamp', 'business_name', 'phone', 'status', 'provider', 'mode', 'error'];
  if (isNew) fs.writeFileSync(logPath, keys.join(',') + '\n', 'utf8');
  const row = keys.map(k => `"${(entry[k] || '').toString().replace(/"/g, '""')}"`).join(',');
  fs.appendFileSync(logPath, row + '\n', 'utf8');
}

async function run() {
  const { clientName, dryRun } = parseArgs();
  const config = loadConfig(clientName);
  const outputDir = path.join(__dirname, '..', config.output_folder_name);
  const inputPath = path.join(outputDir, 'outreach_ready.csv');
  const logPath = path.join(outputDir, 'sms_log.csv');

  if (!fs.existsSync(inputPath)) {
    console.error(`[send-sms] Input not found: ${inputPath}`);
    console.error('  Run write-outreach.js first.');
    process.exit(1);
  }

  const leads = parseCSV(fs.readFileSync(inputPath, 'utf8'));
  const smsProvider = loadSmsProvider(config);

  console.log(`[send-sms] Client: ${clientName} | Provider: ${config.sms_provider} | Mode: ${dryRun ? 'DRY-RUN' : 'LIVE'}`);
  console.log(`  ${leads.length} SMS queued`);

  fs.mkdirSync(outputDir, { recursive: true });

  if (dryRun) {
    console.log('\n[send-sms] DRY-RUN — no SMS sent. Preview:\n');
    for (const lead of leads) {
      if (!lead.phone) { console.log(`  SKIP (no phone): ${lead.business_name}`); continue; }
      console.log(`  → To: ${lead.phone} (${lead.business_name})`);
      console.log(`    Message: ${lead.sms_body.slice(0, 100)}...`);
      appendSmsLog(logPath, {
        timestamp: new Date().toISOString(),
        business_name: lead.business_name,
        phone: lead.phone,
        status: 'DRY_RUN',
        provider: config.sms_provider,
        mode: 'dry-run',
        error: ''
      });
    }
    console.log(`\n[send-sms] Dry-run complete. Log written to ${logPath}`);
    return;
  }

  let sent = 0, failed = 0;
  for (const lead of leads) {
    if (!lead.phone) { console.log(`  SKIP (no phone): ${lead.business_name}`); continue; }
    try {
      await smsProvider.send(lead.phone, lead.sms_body, config);
      console.log(`  ✓ SMS sent to ${lead.phone} (${lead.business_name})`);
      appendSmsLog(logPath, {
        timestamp: new Date().toISOString(),
        business_name: lead.business_name,
        phone: lead.phone, status: 'SENT',
        provider: config.sms_provider, mode: 'live', error: ''
      });
      sent++;
      await new Promise(r => setTimeout(r, 300));
    } catch (err) {
      console.error(`  ✗ Failed to ${lead.phone}: ${err.message}`);
      appendSmsLog(logPath, {
        timestamp: new Date().toISOString(),
        business_name: lead.business_name,
        phone: lead.phone, status: 'FAILED',
        provider: config.sms_provider, mode: 'live', error: err.message
      });
      failed++;
    }
  }

  console.log(`\n[send-sms] Complete. Sent: ${sent} | Failed: ${failed}`);
  console.log(`  Log → ${logPath}`);
}

run().catch(err => { console.error('[send-sms] Fatal:', err.message); process.exit(1); });
