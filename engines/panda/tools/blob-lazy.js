(async () => {
  try {
    const b = await (await fetch('/test-roms/SuperHaxagon.3dsx')).blob();
    const f = new File([b], 'SuperHaxagon.3dsx');
    const u = URL.createObjectURL(f);
    const x = new XMLHttpRequest(); x.open('GET', u, false); x.setRequestHeader('Range', 'bytes=16-31'); x.overrideMimeType('text/plain; charset=x-user-defined'); x.send();
    const probe = 'sync XHR on blob: status ' + x.status + ', ' + x.responseText.length + ' bytes';
    loadRomLazy(u, f.size);
    return probe;
  } catch (e) { return 'ERR ' + e; }
})()
