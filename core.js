// Núcleo puro (sem dependências): geometria de paredes, portas, visão e animação de luz.
// Usado pelo background, pelo painel e pelos testes em Node.

export const NRAYS = 72;            // raios usados para recortar o brilho colorido nas paredes
export const TAU = Math.PI * 2;

// ---------- transformações de item ----------
export function itemMatrix(it) {
  const r = ((it.rotation || 0) * Math.PI) / 180;
  return { c: Math.cos(r), s: Math.sin(r), sx: it.scale?.x ?? 1, sy: it.scale?.y ?? 1, px: it.position.x, py: it.position.y };
}
export const toWorld = (m, p) => ({
  x: m.px + p.x * m.sx * m.c - p.y * m.sy * m.s,
  y: m.py + p.x * m.sx * m.s + p.y * m.sy * m.c,
});
export const curveWorld = (it) => {
  const m = itemMatrix(it);
  return (it.points || []).map((p) => toWorld(m, p));
};

const seg = (a, b) => ({ ax: a.x, ay: a.y, bx: b.x, by: b.y });
const segLen = (s) => Math.hypot(s.bx - s.ax, s.by - s.ay);

// Tipos de desenho do Owlbear que podem virar parede.
export const WALL_TYPES = ["CURVE", "LINE", "SHAPE", "PATH"];

// Pontos locais de uma elipse/círculo (centro na origem).
export function ellipsePoints(rx, ry, n = 32) {
  const pts = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU; pts.push({ x: Math.cos(a) * rx, y: Math.sin(a) * ry }); }
  return pts;
}

// Segmentos de parede de qualquer desenho: CURVE (linha/polígono), LINE, SHAPE (retângulo, círculo,
// triângulo, hexágono) e PATH (pincel/caminho).
export function wallSegments(it) {
  const out = [];
  const m = itemMatrix(it);
  const poly = (pts, closed, mm = m) => {
    const w = pts.map((p) => toWorld(mm, p));
    for (let i = 0; i + 1 < w.length; i++) out.push(seg(w[i], w[i + 1]));
    if (closed && w.length > 2) out.push(seg(w[w.length - 1], w[0]));
  };
  if (it.type === "CURVE") poly(it.points || [], !!it.style?.closed || it.layer === "FOG");   // forma de névoa é sempre fechada
  else if (it.type === "LINE") {
    const a = it.startPosition, b = it.endPosition;
    if (a && b) poly([a, b], false);
  } else if (it.type === "SHAPE") {
    const w = it.width || 0, h = it.height || 0;
    if (it.shapeType === "CIRCLE") poly(ellipsePoints(w / 2, h / 2), true);
    else if (it.shapeType === "TRIANGLE") poly([{ x: 0, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }], true);
    else if (it.shapeType === "HEXAGON") {
      const pts = [];
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; pts.push({ x: (Math.cos(a) * w) / 2, y: (Math.sin(a) * h) / 2 }); }
      poly(pts, true);
    } else poly([{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }], true);
  } else if (it.type === "PATH") {
    let cur = [];
    for (const c of it.commands || []) {
      const k = c[0];
      if (k === 0) { if (cur.length > 1) poly(cur, false); cur = [{ x: c[1], y: c[2] }]; }
      else if (k === 1) cur.push({ x: c[1], y: c[2] });
      else if (k === 2 || k === 3) cur.push({ x: c[3], y: c[4] });
      else if (k === 4) cur.push({ x: c[5], y: c[6] });
      else if (k === 5) { if (cur.length > 1) poly(cur, true); cur = []; }
    }
    if (cur.length > 1) poly(cur, false);
  }
  return out.filter((s) => segLen(s) > 0.01);
}

// Extremidades de uma porta (item CURVE de 2 pontos).
export function doorEnds(it) {
  const w = curveWorld(it);
  if (w.length < 2) return null;
  const a = w[0], b = w[w.length - 1];
  return Math.hypot(b.x - a.x, b.y - a.y) > 0.5 ? { a, b } : null;
}

// Remove das paredes os trechos ocupados por portas (porta desenhada sobre a parede = vão).
export function cutByDoors(segs, doorLines, tol) {
  const out = [];
  for (const s of segs) {
    const dx = s.bx - s.ax, dy = s.by - s.ay;
    const L2 = dx * dx + dy * dy;
    const L = Math.sqrt(L2);
    const cuts = [];
    for (const d of doorLines) {
      const t1 = ((d.ax - s.ax) * dx + (d.ay - s.ay) * dy) / L2;
      const t2 = ((d.bx - s.ax) * dx + (d.by - s.ay) * dy) / L2;
      const e1 = Math.abs((d.ax - s.ax) * dy - (d.ay - s.ay) * dx) / L;
      const e2 = Math.abs((d.bx - s.ax) * dy - (d.by - s.ay) * dx) / L;
      if (e1 > tol || e2 > tol) continue;
      const lo = Math.max(0, Math.min(t1, t2)), hi = Math.min(1, Math.max(t1, t2));
      if (hi > lo) cuts.push([lo, hi]);
    }
    if (!cuts.length) { out.push(s); continue; }
    cuts.sort((a, b) => a[0] - b[0]);
    let t = 0;
    const piece = (t0, t1) => {
      if ((t1 - t0) * L < 0.5) return;
      out.push({ ax: s.ax + dx * t0, ay: s.ay + dy * t0, bx: s.ax + dx * t1, by: s.ay + dy * t1 });
    };
    for (const [lo, hi] of cuts) { if (lo > t) piece(t, lo); t = Math.max(t, hi); }
    if (t < 1) piece(t, 1);
  }
  return out;
}

// Junta segmentos contínuos em polilinhas (para desenhar o relevo das paredes sem falhas nos cantos).
export function chainSegments(segs, eps = 0.5) {
  const lines = [];
  let cur = null;
  for (const s of segs) {
    if (cur && Math.hypot(cur[cur.length - 1].x - s.ax, cur[cur.length - 1].y - s.ay) < eps) cur.push({ x: s.bx, y: s.by });
    else { cur = [{ x: s.ax, y: s.ay }, { x: s.bx, y: s.by }]; lines.push(cur); }
  }
  return lines;
}

// ---------- portas ----------
export const ease = (f) => f * f * (3 - 2 * f);

// Folha da porta aberta numa fração p (0 = fechada, 1 = aberta).
// side "in"/"out" escolhe o lado do vão para onde ela gira; hinge "a"/"b" escolhe a dobradiça.
// style "slide": a folha desliza ao longo da parede para o lado da dobradiça (entra na parede).
// style "vanish": a folha fica no lugar e some (gone = aberta: não bloqueia; alpha para o desenho).
export function doorPanel(ends, cfg, p) {
  const h = cfg.hinge === "b" ? ends.b : ends.a;
  const o = cfg.hinge === "b" ? ends.a : ends.b;
  const L = Math.hypot(o.x - h.x, o.y - h.y);
  const th0 = Math.atan2(o.y - h.y, o.x - h.x);
  if (cfg.style === "slide") {
    const k = Math.min(1, Math.abs(p)) * L * 0.95, ux = Math.cos(th0), uy = Math.sin(th0);
    return { hx: h.x - ux * k, hy: h.y - uy * k, ex: o.x - ux * k, ey: o.y - uy * k, L, th: th0 };
  }
  if (cfg.style === "vanish") {
    const a = Math.min(1, Math.abs(p));
    return { hx: h.x, hy: h.y, ex: o.x, ey: o.y, L, th: th0, alpha: 1 - a, gone: a >= 0.5 };
  }
  const s = (cfg.side === "out" ? -1 : 1) * (cfg.hinge === "b" ? -1 : 1);
  const th = th0 + s * ((cfg.angle * Math.PI) / 180) * p;
  return { hx: h.x, hy: h.y, ex: h.x + L * Math.cos(th), ey: h.y + L * Math.sin(th), L, th };
}

// Todas as folhas da porta. Dupla: metade do vão em cada ponta, girando para o mesmo lado.
export function doorPanels(ends, cfg, p) {
  if (cfg.style !== "double") return [doorPanel(ends, cfg, p)];
  const m = { x: (ends.a.x + ends.b.x) / 2, y: (ends.a.y + ends.b.y) / 2 };
  const c = { ...cfg, style: "swing" };
  return [doorPanel({ a: ends.a, b: m }, { ...c, hinge: "a" }, p), doorPanel({ a: m, b: ends.b }, { ...c, hinge: "b" }, p)];
}

export function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const L2 = dx * dx + dy * dy;
  let t = L2 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
export function projectOnSeg(px, py, s) {
  const dx = s.bx - s.ax, dy = s.by - s.ay;
  const L2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - s.ax) * dx + (py - s.ay) * dy) / L2));
  return { x: s.ax + dx * t, y: s.ay + dy * t };
}

// ---------- visão ----------
function nearSegs(ox, oy, segs, range) {
  return segs.filter((s) =>
    Math.max(s.ax, s.bx) >= ox - range && Math.min(s.ax, s.bx) <= ox + range &&
    Math.max(s.ay, s.by) >= oy - range && Math.min(s.ay, s.by) <= oy + range);
}

export function rayHit(ox, oy, dx, dy, segs, max) {
  let best = max;
  for (const s of segs) {
    const ex = s.bx - s.ax, ey = s.by - s.ay;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const qx = s.ax - ox, qy = s.ay - oy;
    const t = (qx * ey - qy * ex) / den;
    if (t <= 1e-6 || t >= best) continue;
    const u = (qx * dy - qy * dx) / den;
    if (u >= -1e-9 && u <= 1 + 1e-9) best = t;
  }
  return best;
}

// Acelerador de raios: separa os segmentos em fatias de ângulo vistas da origem; cada raio
// só testa os segmentos da sua fatia (em vez de todos).
const NB = 180;
function caster(ox, oy, near) {
  if (near.length < 24) return (dx, dy, max) => rayHit(ox, oy, dx, dy, near, max);
  const bins = Array.from({ length: NB }, () => []);
  const binOf = (a) => Math.floor(((a + Math.PI) / TAU) * NB);
  for (const s of near) {
    if (distToSeg(ox, oy, s.ax, s.ay, s.bx, s.by) < 1e-6) { for (const b of bins) b.push(s); continue; }
    const a1 = Math.atan2(s.ay - oy, s.ax - ox), a2 = Math.atan2(s.by - oy, s.bx - ox);
    let d = a2 - a1;
    if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
    const start = d >= 0 ? a1 : a2;
    const b0 = binOf(start) - 1, b1 = binOf(start) + Math.ceil((Math.abs(d) / TAU) * NB) + 1;
    for (let b = b0; b <= b1 && b - b0 < NB; b++) bins[((b % NB) + NB) % NB].push(s);
  }
  return (dx, dy, max) => rayHit(ox, oy, dx, dy, bins[((binOf(Math.atan2(dy, dx)) % NB) + NB) % NB], max);
}

// Polígono de visibilidade (lista de [x,y]) a partir de (ox,oy) até "range".
// cone = { dir, half } em radianos limita a um setor (lanterna).
export function visibility(ox, oy, segs, range, cone = null, step = TAU / 90) {
  const near = nearSegs(ox, oy, segs, range);
  const hit = caster(ox, oy, near);
  const pts = new Map();
  for (const s of near) {
    pts.set(`${Math.round(s.ax * 4)},${Math.round(s.ay * 4)}`, [s.ax, s.ay]);
    pts.set(`${Math.round(s.bx * 4)},${Math.round(s.by * 4)}`, [s.bx, s.by]);
  }
  const base = cone ? cone.dir - cone.half : -Math.PI;
  const span = cone ? Math.min(TAU, cone.half * 2) : TAU;
  const rel = [];
  const nArc = Math.max(2, Math.ceil(span / step));
  for (let i = 0; cone ? i <= nArc : i < nArc; i++) rel.push((span * i) / nArc);
  const E = 1e-4;
  for (const [x, y] of pts.values()) {
    const dd = Math.hypot(x - ox, y - oy);
    if (dd < 1e-6 || dd > range * 1.02) continue;   // ponta fora do alcance não muda o contorno
    const a = Math.atan2(y - oy, x - ox);
    for (const da of [-E, E]) {
      const r = (((a + da - base) % TAU) + TAU) % TAU;
      if (r <= span) rel.push(r);
    }
  }
  rel.sort((a, b) => a - b);
  const out = [];
  if (cone) out.push([ox, oy]);
  let last = -1;
  for (const r of rel) {
    if (r - last < 1e-7) continue;
    last = r;
    const ang = base + r;
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const t = hit(dx, dy, range);
    out.push([ox + dx * t, oy + dy * t]);
  }
  return out;
}

// n raios uniformes (de -PI a PI), distância normalizada 0..1 pelo alcance. Recorta o brilho no shader.
// off = rotação (rad) do brilho: o raio i fica no ângulo local -PI + i/n·2PI, ou seja, off + isso no mundo.
export function castRays(ox, oy, segs, range, n = NRAYS, off = 0) {
  const near = nearSegs(ox, oy, segs, range);
  const out = new Array(n).fill(1);
  if (!near.length) return null;
  const hit = caster(ox, oy, near);
  let any = false;
  for (let i = 0; i < n; i++) {
    const ang = off - Math.PI + (i / n) * TAU;
    const t = hit(Math.cos(ang), Math.sin(ang), range);
    out[i] = t / range;
    if (out[i] < 0.999) any = true;
  }
  return any ? out : null;
}

// ---------- luz ----------
const hash = (n) => { const s = Math.sin(n) * 43758.5453123; return s - Math.floor(s); };
function noise(x) {
  const i = Math.floor(x);
  let f = x - i;
  f = f * f * (3 - 2 * f);
  return hash(i) * (1 - f) + hash(i + 1) * f;
}
// Intensidade 0..1 da luz no instante T (s). Calculada em cada cliente: não gera tráfego de rede.
export function lightK(anim, speed, seed, T) {
  if (anim === "flicker") return 0.6 + 0.4 * (noise(T * speed * 8 + seed) * 0.65 + noise(T * speed * 21 + seed * 1.3) * 0.35);
  if (anim === "pulse") return 0.72 + 0.28 * Math.sin(T * speed * Math.PI + seed);
  if (anim === "faulty") {
    // Lâmpada com mau contato: quase sempre firme, às vezes dá uma rajada de piscadas e apaga.
    const slot = Math.floor(T * 7);                     // janelas de ~0,14 s
    const burst = Math.floor(T / 2.2);                  // a cada ~2 s pode haver uma rajada
    const inBurst = hash(burst * 7.13 + seed) < Math.min(0.9, 0.14 * Math.max(0.2, speed));
    if (inBurst && hash(slot * 3.7 + seed * 1.9) < 0.55) return 0.06;
    return 0.85 + 0.15 * noise(T * 3 + seed);
  }
  return 1;
}
// Animação "blink" (piscar com timer): onS segundos acesa, offS segundos apagada, em ciclo.
// Usa o relógio do computador (Date.now), então todos os clientes piscam juntos (e as luzes juntas também).
// Devolve se está acesa agora e em quantos ms muda.
export function blinkState(cfg, nowMs) {
  if (!cfg || cfg.anim !== "blink") return { on: true, next: Infinity };
  const on = Math.max(0.1, Number(cfg.onS) || 0), off = Math.max(0.1, Number(cfg.offS) || 0);
  const period = (on + off) * 1000;
  const t = ((nowMs % period) + period) % period;
  return t < on * 1000 ? { on: true, next: on * 1000 - t } : { on: false, next: period - t };
}
export const FAULTY_OFF = 0.3;   // abaixo disso a lanterna conta como apagada (também na névoa)

// ---------- física: colisão do token e portas empurradas ----------
// Empurra o círculo (c, r) para fora dos segmentos. Devolve nova posição.
function resolve(px, py, r, segs) {
  for (let it = 0; it < 4; it++) {
    let moved = false;
    for (const s of segs) {
      const dx = s.bx - s.ax, dy = s.by - s.ay;
      const L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((px - s.ax) * dx + (py - s.ay) * dy) / L2));
      const qx = s.ax + dx * t, qy = s.ay + dy * t;
      let ox = px - qx, oy = py - qy;
      const d = Math.hypot(ox, oy);
      if (d >= r) continue;
      if (d < 1e-6) { const L = Math.sqrt(L2); ox = -dy / L; oy = dx / L; } else { ox /= d; oy /= d; }
      px = qx + ox * r; py = qy + oy * r;
      moved = true;
    }
    if (!moved) break;
  }
  return { x: px, y: py };
}

// Gira a porta "empurrável" para longe do token. p atual -> novo p (0..1). Trava nos limites.
export function pushDoor(ends, cfg, p, cx, cy, r) {
  const over = (q) => { const pn = doorPanel(ends, cfg, q); return distToSeg(cx, cy, pn.hx, pn.hy, pn.ex, pn.ey) < r; };
  if (!over(p)) return p;
  const pn = doorPanel(ends, cfg, p);
  const v = { x: -Math.sin(pn.th), y: Math.cos(pn.th) };            // lado para onde θ cresce
  const side = (cx - pn.hx) * v.x + (cy - pn.hy) * v.y;
  const s = (cfg.side === "out" ? -1 : 1) * (cfg.hinge === "b" ? -1 : 1);
  const dir = (side > 0 ? -1 : 1) * s;                                // o painel foge do token
  let q = p;
  for (let i = 0; i < 200; i++) {
    const nq = Math.max(0, Math.min(1, q + dir * 0.005));
    if (nq === q) break;
    q = nq;
    if (!over(q)) return q;
  }
  return q;
}

// Move o token de "from" até "to" em passos pequenos, empurrando portas e deslizando nas paredes.
// doors: [{ id, ends, cfg, p, push }] (p é atualizado). Devolve { pos, doors: Map(id -> p) }.
export function moveWithCollision(from, to, r, walls, doors) {
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  const n = Math.max(1, Math.ceil(dist / Math.max(1, r * 0.25)));
  let x = from.x, y = from.y;
  const changed = new Map();
  for (let i = 1; i <= n; i++) {
    x += (to.x - from.x) / n; y += (to.y - from.y) / n;
    for (const d of doors) {
      if (!d.push) continue;
      const np = pushDoor(d.ends, d.cfg, d.p, x, y, r);
      if (np !== d.p) { d.p = np; changed.set(d.id, np); }
    }
    const segs = walls.concat(doors.map((d) => { const pn = doorPanel(d.ends, d.cfg, d.p); return { ax: pn.hx, ay: pn.hy, bx: pn.ex, by: pn.ey }; }));
    ({ x, y } = resolve(x, y, r, segs));
  }
  return { pos: { x, y }, doors: changed };
}
export const seedOf = (id) => { let s = 0; for (const c of id) s = (s * 31 + c.charCodeAt(0)) % 1000; return s / 10; };

// Origem e direção da lanterna. pos: center | left | right (em relação à frente do token).
// A frente do token é o "topo" da imagem (rotação 0 = para cima).
export function flashOrigin(it, pos, ext) {
  const r = ((it.rotation || 0) * Math.PI) / 180;
  const d = pos === "left" ? -ext : pos === "right" ? ext : 0;
  return { x: it.position.x + d * Math.cos(r), y: it.position.y + d * Math.sin(r), dir: r - Math.PI / 2 };
}

export function hexToVec3(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  const n = m ? parseInt(m[1], 16) : 0xffb347;
  return { x: ((n >> 16) & 255) / 255, y: ((n >> 8) & 255) / 255, z: (n & 255) / 255 };
}

// ---------- utilidades de caminho (path.a.b) ----------
export function getPath(o, path) { return path.split(".").reduce((v, k) => (v == null ? v : v[k]), o); }
export function setPath(o, path, val) {
  const [k, ...rest] = path.split(".");
  return { ...o, [k]: rest.length ? setPath(o?.[k] || {}, rest.join("."), val) : val };
}

// ---------- colisão e modo Exploração (funções puras, usadas pelo background e pela camada do modo) ----------
function crossT(A, B, s, tol) {
  const dx = B.x - A.x, dy = B.y - A.y, ex = s.bx - s.ax, ey = s.by - s.ay;
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-9) return null;
  const qx = s.ax - A.x, qy = s.ay - A.y;
  const t = (qx * ey - qy * ex) / den, u = (qx * dy - qy * dx) / den;
  const L = Math.hypot(ex, ey) || 1, eu = tol / L;
  return t >= 0 && t <= 1 && u >= -eu && u <= 1 + eu ? t : null;
}
// O caminho A→B cruza uma parede? Devolve onde parar (r antes dela) ou null.
export function blockedMoveC(A, B, r, segs) {
  const len = Math.hypot(B.x - A.x, B.y - A.y);
  if (len < 1) return null;
  let best = null;
  for (const s of segs) {
    const t = crossT(A, B, s, 2);
    if (t !== null && (best === null || t < best)) best = t;
  }
  if (best === null) return null;
  const k = Math.max(0, best * len - r) / len;
  return { x: A.x + (B.x - A.x) * k, y: A.y + (B.y - A.y) * k };
}
const segDist = (p, s) => {
  const dx = s.bx - s.ax, dy = s.by - s.ay, L2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - s.ax) * dx + (p.y - s.ay) * dy) / L2));
  return Math.hypot(p.x - (s.ax + dx * t), p.y - (s.ay + dy * t));
};
// Andando: bloqueia se cruza uma parede ou se chega mais perto que r dela (o corpo do token encosta).
export function walkBlocked(A, B, r, segs) {
  for (const s of segs) {
    if (crossT(A, B, s, 2) !== null) return true;
    const db = segDist(B, s);
    if (db < r && db < segDist(A, s) - 1e-6) return true;
  }
  return false;
}
// Um passo de caminhada com colisão: tenta o movimento todo; se bater, desliza só em x ou só em y.
export function walkStep(p, dx, dy, r, blocked) {
  const go = (q) => !blocked(p, q, r);
  const full = { x: p.x + dx, y: p.y + dy };
  if (go(full)) return full;
  const sx = { x: p.x + dx, y: p.y };
  if (Math.abs(dx) > 1e-6 && go(sx)) return sx;
  const sy = { x: p.x, y: p.y + dy };
  if (Math.abs(dy) > 1e-6 && go(sy)) return sy;
  return p;
}
export const norm360 = (a) => ((a % 360) + 360) % 360;
// Ângulo (graus) para a lanterna/visão apontar para o alvo. Frente = topo da imagem (0 = para cima).
export function aimRotation(from, to, coneTurn = 0) {
  const a = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  return norm360(a + 90 - coneTurn);
}
// gira de "a" para "b" pelo menor caminho, fração k
export function turnToward(a, b, k) {
  const d = ((b - a + 540) % 360) - 180;
  return norm360(a + d * k);
}
// Mouse perto da borda da tela: quanto a câmera avança para lá (-1..1 por eixo). 0 no miolo da tela.
export function edgePush(n, start = 0.62) {
  const m = Math.abs(n);
  if (m <= start) return 0;
  const t = Math.min(1, (m - start) / (0.97 - start));
  return Math.sign(n) * t * t * (3 - 2 * t);
}
// zoom arredondado em degraus de 4% (escala logarítmica)
export const quantZ = (z) => Math.exp(Math.round(Math.log(z) / Math.log(1.04)) * Math.log(1.04));
