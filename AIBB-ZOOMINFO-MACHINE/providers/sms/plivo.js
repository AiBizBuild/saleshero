'use strict';

const https = require('https');

async function send(to, message, config) {
  const authToken = process.env[config.sms_api_key_env_var_name];
  const authId = process.env[`${config.sms_api_key_env_var_name}_ID`] || process.env['PLIVO_AUTH_ID'];
  if (!authToken) throw new Error(`Env var ${config.sms_api_key_env_var_name} not set`);
  if (!authId) throw new Error(`Env var ${config.sms_api_key_env_var_name}_ID or PLIVO_AUTH_ID not set`);

  const payload = JSON.stringify({
    src: config.sms_from_number.replace('+', ''),
    dst: to.replace('+', ''),
    text: message
  });

  const url = new URL(`${config.sms_api_base_url}/Account/${authId}/Message/`);
  const credentials = Buffer.from(`${authId}:${authToken}`).toString('base64');

  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: url.hostname,
      path: url.pathname,
      method: 'POST',
      headers: {
        'Authorization': `Basic ${credentials}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve({ success: true, provider: 'plivo', to });
        } else {
          reject(new Error(`Plivo error ${res.statusCode}: ${data}`));
        }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

module.exports = { send };
