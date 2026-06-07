// Landing page particle animation (runs before Three.js loads)
(function () {
  var c = document.getElementById("blocker-canvas");
  if (!c) return;
  var ctx = c.getContext("2d"),
    w,
    h,
    pts = [],
    emb = [];
  function resize() {
    w = c.width = innerWidth;
    h = c.height = innerHeight;
  }
  resize();
  window.addEventListener("resize", resize);
  for (var i = 0; i < 60; i++)
    pts.push({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.3,
      vy: -0.15 - Math.random() * 0.4,
      s: 1 + Math.random() * 1.5,
      a: 0.08 + Math.random() * 0.2,
      warm: Math.random() > 0.75,
    });
  for (var j = 0; j < 20; j++)
    emb.push({
      x: w * 0.3 + Math.random() * w * 0.4,
      y: h + Math.random() * 80,
      vx: (Math.random() - 0.5) * 0.8,
      vy: -0.8 - Math.random() * 1.8,
      s: 1 + Math.random() * 2.5,
      life: Math.random(),
      ml: 3 + Math.random() * 4,
    });
  function draw() {
    if (document.getElementById("blocker").style.display === "none") return;
    ctx.clearRect(0, 0, w, h);
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      p.x += p.vx;
      p.y += p.vy;
      if (p.y < -10) {
        p.y = h + 10;
        p.x = Math.random() * w;
      }
      if (p.x < -10) p.x = w;
      if (p.x > w + 10) p.x = 0;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.s, 0, 6.28);
      ctx.fillStyle = p.warm
        ? "rgba(255,120,40," + p.a + ")"
        : "rgba(255,255,255," + p.a + ")";
      ctx.fill();
    }
    for (var k = 0; k < emb.length; k++) {
      var e = emb[k];
      e.x += e.vx + Math.sin(e.life * 3) * 0.4;
      e.y += e.vy;
      e.life += 0.016;
      if (e.life > e.ml) {
        e.y = h + 20;
        e.x = w * 0.3 + Math.random() * w * 0.4;
        e.life = 0;
        e.vy = -0.8 - Math.random() * 1.8;
      }
      var t = 1 - e.life / e.ml;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.s * t, 0, 6.28);
      ctx.fillStyle =
        "rgba(255," + (50 + Math.floor(t * 70)) + ",10," + t * 0.7 + ")";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.s * t * 3, 0, 6.28);
      ctx.fillStyle = "rgba(255,50,0," + t * 0.1 + ")";
      ctx.fill();
    }
    requestAnimationFrame(draw);
  }
  draw();
})();
