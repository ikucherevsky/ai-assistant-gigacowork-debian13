(() => {
  let connection;
  window.connectAIHost = function (pair, showStatus) {
    connection ??= connect(pair, showStatus).finally(() => { connection = undefined; });
    return connection;
  };
  async function connect(pair, showStatus) {
    try { return await pair(); }
    catch (error) {
      if (!error.hostUnavailable) throw error;
    }
    showStatus('Запускаем AI Assistant…');
    let response;
    try {
      response = await fetch(window.AILocalConnection.launcherUrl + '/start', {
        method: 'POST',
        headers: { 'X-R7-Launch': '1' },
        signal: AbortSignal.timeout(45000)
      });
    } catch {
      throw Error('Помощник запуска недоступен. Проверьте службу AI Assistant и повторите действие.');
    }
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw Error(detail.error || 'Не удалось запустить приложение AI Assistant. Повторите попытку.');
    }
    return pair();
  }
})();
