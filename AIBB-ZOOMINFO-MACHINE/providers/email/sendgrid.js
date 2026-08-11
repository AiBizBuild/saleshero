'use strict';

const https = require('https');

async function send(to, subject, body, config) {
  const apiKey = process.env[config.email_api_key_env_var_name];
  if (!apiKey) throw new Error(`Env var ${config.email_api_key_env_var_name} not set`);

  const payload = JSON.stringify({
    personalizations: [{ to: [{ email: to }] }],
    from: { email: config.sender_email, name: config.sender_name },
    subject,
    content: [{ type: 'text/plain', value: body }]
  });

  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'api.sendgrid.com',
      path: '/v3/mail/send',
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
          resolve({ success: true, provider: 'sendgrid', to });
        } else {
          reject(new Error(`SendGrid error ${res.statusCode}: ${data}`));
        }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

module.exports = { send };
