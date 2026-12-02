(() => {
  const { hostPort, launcherPort } = window.AILocalPorts ?? {};
  const validPort = value => Number.isInteger(value) && value >= 1024 && value <= 65535;
  const valid = validPort(hostPort) && validPort(launcherPort) && hostPort !== launcherPort;
  const hostUrl = valid ? 'http://127.0.0.1:' + hostPort : null;
  const launcherUrl = valid ? 'http://127.0.0.1:' + launcherPort : null;
  window.AILocalConnection = Object.freeze({
    hostUrl,
    launcherUrl,
    error: valid ? null : 'Проверьте разные номера портов Host и помощника в connection-config.js.'
  });
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  // The R7 SDK loads the plugin's own config.json through XMLHttpRequest.
  policy.content = "connect-src 'self'" + (valid ? ' ' + hostUrl + ' ' + launcherUrl : '');
  document.head.append(policy);
})();
