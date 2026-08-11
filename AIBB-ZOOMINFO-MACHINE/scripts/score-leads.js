'use strict';

/**
 * score-leads.js — scores each lead's website 0-100 for AI-visibility signals.
 *
 * Signals checked (total 100 pts):
 *   llms.txt present                     +20
 *   JSON-LD / schema markup              +20
 *   FAQ schema                           +10
 *   Meta description present             +10
 *   Open Graph tags                      +10
 *   robots.txt allows major AI crawlers  +15
 *   Basic content structure (headings)   +15
 *
 * Bot-challenge pages (CAPTCHA/redirect walls) are marked UNSCANNABLE,
 * never scored as zero-signal legitimate sites.
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const { parseCSV, toCSV } = require('../lib/csv');

const BOT_CHALLENGE_INDICATORS = [
  'cf-browser-verification', 'cloudflare', 'captcha', 'challenge-platform',
  'g-recaptcha', 'hcaptcha', 'access denied', 'bot detection', 'ddos-guard',
  'please enable javascript', 'checking your browser'
];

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

function fetch(url, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    const req = lib.get(url, {
      timeout: timeoutMs,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AIVisibilityScanner/1.0)',
        'Accept': 'text/html,text/plain,*/*'
      }
    }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        const next = res.headers.location.startsWith('http')
          ? res.headers.location
          : new URL(res.headers.location, url).href;
        resolve(fetch(next, timeoutMs));
        return;
      }
      let data = '';
      res.on('data', chunk => { data += chunk; if (data.length > 200000) req.destroy(); });
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
  });
}

function isBotChallenge(body) {
  const lower = (body || '').toLowerCase();
  return BOT_CHALLENGE_INDICATORS.some(sig => lower.includes(sig));
}

function normalizeUrl(website) {
  let url = website.trim();
  if (!url) return null;
  if (!url.startsWith('http')) url = 'https://' + url;
  try { new URL(url); return url; } catch { return null; }
}

function scoreHtml(html) {
  let score = 0;
  const lower = html.toLowerCase();
  if (lower.includes('"@type"') || lower.includes("'@type'") ||
      lower.includes('application/ld+json')) score += 20;
  if (lower.includes('"faqpage"') || lower.includes('"question"') ||
      lower.includes('faqpage')) score += 10;
  if (/<meta\s+name=["']description["']/i.test(html)) score += 10;
  if (lower.includes('og:title') || lower.includes('og:description')) score += 10;
  if (/<h[1-3][\s>]/i.test(html)) score += 15;
  return score;
}

async function scoreWebsite(website) {
  const url = normalizeUrl(website);
  if (!url) return { ai_score: 0, score_notes: 'invalid URL', scan_status: 'INVALID_URL' };

  let html = '';
  let robotsAllowsAI = false;

  try {
    const res = await fetch(url);
    if (res.status >= 400) return { ai_score: 0, score_notes: `HTTP ${res.status}`, scan_status: 'HTTP_ERROR' };
    if (isBotChallenge(res.body)) return { ai_score: 0, score_notes: 'bot challenge / CAPTCHA detected', scan_status: 'UNSCANNABLE' };
    html = res.body;
  } catch (err) {
    return { ai_score: 0, score_notes: err.message, scan_status: 'FETCH_ERROR' };
  }

  let hasLlmsTxt = false;
  try {
    const base = new URL(url).origin;
    const llmsRes = await fetch(`${base}/llms.txt`);
    if (llmsRes.status === 200 && llmsRes.body.length > 10) hasLlmsTxt = true;
  } catch { /* not present */ }

  try {
    const base = new URL(url).origin;
    const robotsRes = await fetch(`${base}/robots.txt`);
    if (robotsRes.status === 200) {
      const robotsLower = robotsRes.body.toLowerCase();
      const blocksAI = robotsLower.includes('gptbot') && robotsLower.includes('disallow: /');
      const blocksClaudeBot = robotsLower.includes('claudebot') && robotsLower.includes('disallow: /');
      robotsAllowsAI = !blocksAI && !blocksClaudeBot;
    } else {
      robotsAllowsAI = true;
    }
  } catch { robotsAllowsAI = true; }

  let score = scoreHtml(html);
  if (hasLlmsTxt) score += 20;
  if (robotsAllowsAI) score += 15;

  const notes = [];
  if (hasLlmsTxt) notes.push('llms.txt');
  if (robotsAllowsAI) notes.push('AI crawlers allowed');

  return {
    ai_score: Math.min(score, 100),
    score_notes: notes.join('; ') || 'no notable signals',
    scan_status: 'OK'
  };
}

async function run() {
  const { clientName, dryRun } = parseArgs();
  const config = loadConfig(clientName);
  const outputDir = path.join(__dirname, '..', config.output_folder_name);
  const inputPath = path.join(outputDir, 'leads_ready_to_score.csv');

  if (!fs.existsSync(inputPath)) {
    console.error(`[score-leads] Input not found: ${inputPath}`);
    console.error('  Run import-zoominfo.js first.');
    process.exit(1);
  }

  const leads = parseCSV(fs.readFileSync(inputPath, 'utf8'));
  console.log(`[score-leads] Scoring ${leads.length} leads for client: ${clientName}`);

  const results = [];
  for (let i = 0; i < leads.length; i++) {
    const lead = leads[i];
    const site = lead.website || '';
    process.stdout.write(`  [${i + 1}/${leads.length}] ${lead.business_name} (${site || 'no website'})...`);

    if (dryRun || !site) {
      const fakeScore = dryRun ? Math.floor(Math.random() * 70) + 10 : 0;
      results.push({ ...lead, ai_score: fakeScore, score_notes: dryRun ? 'dry-run simulated' : 'no website', scan_status: dryRun ? 'DRY_RUN' : 'NO_WEBSITE' });
      console.log(` score=${fakeScore} [${dryRun ? 'DRY_RUN' : 'NO_WEBSITE'}]`);
      continue;
    }

    const scored = await scoreWebsite(site);
    results.push({ ...lead, ...scored });
    console.log(` score=${scored.ai_score} [${scored.scan_status}]`);
    await new Promise(r => setTimeout(r, 500));
  }

  if (dryRun) {
    console.log('[score-leads] Dry-run — scores simulated, no file written.');
    console.log('  Sample:', results[0]);
    return results;
  }

  fs.mkdirSync(outputDir, { recursive: true });
  const outPath = path.join(outputDir, 'leads_scored.csv');
  fs.writeFileSync(outPath, toCSV(results), 'utf8');
  console.log(`[score-leads] Done. → ${outPath}`);
  return results;
}

run().catch(err => { console.error('[score-leads] Fatal:', err.message); process.exit(1); });
