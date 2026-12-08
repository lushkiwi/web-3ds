document.getElementById('log').textContent.split('\n').filter((l) => /mounted|web_load|range|FATAL|abort/i.test(l)).join(' / ')
