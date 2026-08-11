'use strict';

const https = require('https');

async function send(to, message, config) {
  const apiKey = process.env[config.sms_api_key_env_var_name];
  if (!apiKey) throw new Error(`Env var ${config.sms_api_key_env_var_name} not set`);

  const payload = JSON.stringify({
    from: config.sms_from_number,
    to,
    text: message
  });

  const url = new URL(`${config.sms_api_base_url}/messages`);

  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: url.hostname,
      path: url.pathname,
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve({ success: true, provider: 'telnyx', to });
        } else {
          reject(new Error(`Telnyx error ${res.statusCode}: ${data}`));
        }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

module.exports = { send };
