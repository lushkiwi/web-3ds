(() => { const c = document.getElementById('gl'), r = c.getBoundingClientRect(), br = bottomRect;
  const pt = (x, y) => [Math.round(r.left + (br[0] + x * br[2] / 320) * r.width / c.width), Math.round(r.top + (br[1] + y * br[3] / 240) * r.height / c.height)];
  return JSON.stringify({ bottomRect: br, canvas: [c.width, c.height, r.left, r.top, r.width, r.height], newWorld: pt(80, 195), cont: pt(240, 160) }); })()
