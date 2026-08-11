'use strict';

/**
 * write-outreach.js
 *
 * Reads qualified leads, renders email + SMS templates, and writes
 * outreach_ready.csv. owner_name and contact info carry through reliably.
 */

const fs = require('fs');
const path = require('path');
const { parseCSV, toCSV } = require('../lib/csv');

function parseArgs() {
  const args = process.argv.slice(2);
  let clientName = null;
  let dryRun = false;
  for (const arg of args) {
    if (arg.startsWith('--client=')) clientName = arg.split('=')[1];
    else if (arg === '--dry-run') dryRun = true;
  }
  if (!clientName) { console.error('Error: --client=<name> is required'); process.exit(1); }
  return { clientName, dryRun };
}

function loadConfig(clientName) {
  const cfgPath = path.join(__dirname, '..', 'config', 'clients', `${clientName}.json`);
  if (!fs.existsSync(cfgPath)) { console.error(`No config for client "${clientName}"`); process.exit(1); }
  return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
}

function renderTemplate(templateText, vars) {
  return templateText.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] || `[${key}]`);
}

async function run() {
  const { clientName, dryRun } = parseArgs();
  const config = loadConfig(clientName);
  const outputDir = path.join(__dirname, '..', config.output_folder_name);
  const inputPath = path.join(outputDir, 'leads_qualified.csv');

  if (!fs.existsSync(inputPath)) {
    console.error(`[write-outreach] Input not found: ${inputPath}`);
    console.error('  Run qualify-leads.js first.');
    process.exit(1);
  }

  const leads = parseCSV(fs.readFileSync(inputPath, 'utf8'));
  console.log(`[write-outreach] Building outreach for ${leads.length} qualified leads | client: ${clientName}`);

  const emailTemplatePath = path.join(__dirname, '..', config.email_template_path);
  const smsTemplatePath = path.join(__dirname, '..', config.sms_template_path);

  const emailTemplate = fs.existsSync(emailTemplatePath)
    ? fs.readFileSync(emailTemplatePath, 'utf8')
    : 'Hi {{first_name}}, {{business_name}} scored {{ai_score}}/100.';

  const smsTemplate = fs.existsSync(smsTemplatePath)
    ? fs.readFileSync(smsTemplatePath, 'utf8')
    : 'Hi {{first_name}}, {{business_name}} AI score: {{ai_score}}/100.';

  const outreach = leads.map(lead => {
    const first_name = lead.first_name || lead.owner_first_name || 'there';
    const last_name = lead.last_name || lead.owner_last_name || '';
    const owner_name = [first_name, last_name].filter(Boolean).join(' ');

    const vars = {
      first_name, last_name, owner_name,
      business_name: lead.business_name || '',
      email: lead.email || '',
      phone: lead.phone || '',
      website: lead.website || '',
      city: lead.city || '',
      state: lead.state || '',
      industry: lead.industry || '',
      ai_score: lead.ai_score || '0',
      sender_name: config.sender_name,
      sender_email: config.sender_email,
    };

    let emailSubject = `Quick question about ${vars.business_name}`;
    let emailBody = renderTemplate(emailTemplate, vars);
    const subjectMatch = emailBody.match(/^Subject:\s*(.+)\n/);
    if (subjectMatch) {
      emailSubject = subjectMatch[1].trim();
      emailBody = emailBody.replace(/^Subject:\s*.+\n\n?/, '').trim();
    }

    return {
      business_name: vars.business_name,
      owner_name, first_name, last_name,
      email: vars.email,
      phone: vars.phone,
      website: vars.website,
      city: vars.city,
      state: vars.state,
      industry: vars.industry,
      ai_score: vars.ai_score,
      scan_status: lead.scan_status || '',
      email_subject: emailSubject,
      email_body: emailBody,
      sms_body: renderTemplate(smsTemplate, vars).trim(),
    };
  });

  if (dryRun) {
    console.log('[write-outreach] Dry-run — no files written.');
    if (outreach[0]) {
      console.log('  Sample outreach row:');
      console.log(`    To: ${outreach[0].email} | Owner: ${outreach[0].owner_name}`);
      console.log(`    Subject: ${outreach[0].email_subject}`);
      console.log(`    SMS: ${outreach[0].sms_body.slice(0, 80)}...`);
    }
    return;
  }

  fs.mkdirSync(outputDir, { recursive: true });
  const outPath = path.join(outputDir, 'outreach_ready.csv');
  fs.writeFileSync(outPath, toCSV(outreach), 'utf8');
  console.log(`[write-outreach] Done. → ${outPath} (${outreach.length} rows)`);
}

run().catch(err => { console.error('[write-outreach] Fatal:', err.message); process.exit(1); });
