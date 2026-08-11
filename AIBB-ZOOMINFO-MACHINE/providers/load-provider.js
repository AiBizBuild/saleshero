'use strict';

const path = require('path');

function loadEmailProvider(config) {
  const name = config.email_provider;
  try {
    return require(path.join(__dirname, 'email', `${name}.js`));
  } catch {
    throw new Error(`Unknown email provider "${name}". Add providers/email/${name}.js to support it.`);
  }
}

function loadSmsProvider(config) {
  const name = config.sms_provider;
  try {
    return require(path.join(__dirname, 'sms', `${name}.js`));
  } catch {
    throw new Error(`Unknown SMS provider "${name}". Add providers/sms/${name}.js to support it.`);
  }
}

module.exports = { loadEmailProvider, loadSmsProvider };
