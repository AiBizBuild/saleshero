'use strict';

const https = require('https');

async function send(to, subject, body, config) {
  const apiKey = process.env[config.email_api_key_env_var_name];
  if (!apiKey) throw new Error(`Env var ${config.email_api_key_env_var_name} not set`);

  const payload = JSON.stringify({
    from: `${config.sender_name} <${config.sender_email}>`,
    to: [to],
    subject,
    text: body
  });

  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'api.resend.com',
      path: '/emails',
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
          resolve({ success: true, provider: 'resend', to });
        } else {
          reject(new Error(`Resend error ${res.statusCode}: ${data}`));
        }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

module.exports = { send };
