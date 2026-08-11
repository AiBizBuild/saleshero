'use strict';

const https = require('https');
const querystring = require('querystring');

async function send(to, message, config) {
  const authToken = process.env[config.sms_api_key_env_var_name];
  const accountSid = process.env[`${config.sms_api_key_env_var_name}_SID`] || process.env['TWILIO_ACCOUNT_SID'];
  if (!authToken) throw new Error(`Env var ${config.sms_api_key_env_var_name} not set`);
  if (!accountSid) throw new Error(`Env var ${config.sms_api_key_env_var_name}_SID or TWILIO_ACCOUNT_SID not set`);

  const payload = querystring.stringify({
    From: config.sms_from_number,
    To: to,
    Body: message
  });

  const credentials = Buffer.from(`${accountSid}:${authToken}`).toString('base64');

  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'api.twilio.com',
      path: `/2010-04-01/Accounts/${accountSid}/Messages.json`,
      method: 'POST',
      headers: {
        'Authorization': `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve({ success: true, provider: 'twilio', to });
        } else {
          reject(new Error(`Twilio error ${res.statusCode}: ${data}`));
        }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

module.exports = { send };
