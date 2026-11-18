'use strict';
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !sender.tab || !sender.url?.startsWith('http://127.0.0.1:') || !message || Object.keys(message).join(',') !== 'action' || message.action !== 'diagnose') return;
  respond({ permitted: true });
});
