// Névoa & Portas 3.0.2 — névoa e escuro calculados no processador (polígono de visão), desenhados como
// formas simples. A placa de vídeo só pinta duas formas; nada de cálculo por pixel (era isso que travava).
//
// Polígono de visão: a partir do olho, um raio para cada ponta de parede (e um pouco antes/depois dela) e
// outros em volta (círculo do alcance); cada raio para na primeira parede. O contorno desses pontos é tudo
// o que o olho enxerga. Vários personagens/luzes: a união dos polígonos (polyclip.js).
import pc from "./polyclip.js?v=302";

const TAU = Math.PI * 2;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// o: olho · segs: [{ax,ay,bx,by}] · R: alcance · dir/half: cone (half 0 = em volta toda) · n: raios do círculo
export function visPoly(o, segs, R, dir = 0, half = 0, n = 64) {
  const cone = half > 0 && half < Math.PI - 0.01;
  const S = [];
  for (const s of segs) {
    const dx = s.bx - s.ax, dy = s.by - s.ay, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((o.x - s.ax) * dx + (o.y - s.ay) * dy) / L2));
    if (Math.hypot(o.x - (s.ax + dx * t), o.y - (s.ay + dy * t)) < R) S.push(s);
  }
  const rel = [];
  const add = (a) => { const r = wrap(a - dir); if (!cone || Math.abs(r) <= half) rel.push(r); };
  for (const s of S) {
    for (const [px, py] of [[s.ax, s.ay], [s.bx, s.by]]) {
      const a = Math.atan2(py - o.y, px - o.x);
      add(a - 1e-4); add(a); add(a + 1e-4);
    }
  }
  if (cone) {
    const m = Math.max(4, Math.ceil((half * 2 * n) / TAU));
    for (let i = 0; i <= m; i++) rel.push(-half + (half * 2 * i) / m);
  } else for (let i = 0; i < n; i++) rel.push(-Math.PI + (TAU * i) / n);
  rel.sort((a, b) => a - b);
  const pts = cone ? [[o.x, o.y]] : [];
  let last = null;
  for (const r of rel) {
    if (last !== null && r - last < 1e-6) continue;
    last = r;
    const a = r + dir, cx = Math.cos(a), cy = Math.sin(a);
    let best = R;
    for (const s of S) {
      const ex = s.bx - s.ax, ey = s.by - s.ay;
      const den = cx * ey - cy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const qx = s.ax - o.x, qy = s.ay - o.y;
      const t = (qx * ey - qy * ex) / den;
      if (t <= 1e-6 || t >= best) continue;
      const u = (qx * cy - qy * cx) / den;
      if (u >= -1e-9 && u <= 1 + 1e-9) best = t;
    }
    pts.push([o.x + cx * best, o.y + cy * best]);
  }
  return pts.length >= 3 ? pts : null;
}

export function circlePoly(o, r, n = 20) {
  return Array.from({ length: n }, (_, i) => [o.x + r * Math.cos((TAU * i) / n), o.y + r * Math.sin((TAU * i) / n)]);
}

// limpa um anel: arredonda, tira pontos repetidos e pontos no meio de uma reta (a união não gosta de
// pontas finíssimas e pontos colineares)
function clean(r) {
  if (!r) return null;
  let p = [];
  for (const [x, y] of r) {
    const a = [Math.round(x * 2) / 2, Math.round(y * 2) / 2];
    const l = p[p.length - 1];
    if (!l || Math.abs(l[0] - a[0]) > 0.6 || Math.abs(l[1] - a[1]) > 0.6) p.push(a);
  }
  for (let pass = 0; pass < 3 && p.length > 3; pass++) {
    const k = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[(i - 1 + p.length) % p.length], b = p[i], c = p[(i + 1) % p.length];
      const cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
      if (Math.abs(cr) / len > 0.4) k.push(b);   // fica só se sair da reta mais de 0,4 px
    }
    p = k;
  }
  return p.length >= 3 ? p : null;
}
// união de anéis (cada anel = [[x,y]...]) -> multipolígono
function unite(rings) {
  const list = rings.map(clean).filter((r) => r && r.length >= 3);
  if (!list.length) return [];
  try {
    return pc.union(...list.map((r) => [r]));
  } catch (e) {
    console.warn("[Névoa] união de polígonos", e);
    return list.map((r) => [r]);
  }
}

const q = (v) => Math.round(v * 10) / 10;
// retângulo enorme com buracos (as áreas da união). Regra "evenodd": buraco fica transparente.
function holeCmds(C, BIG, multi) {
  const cmds = [[0, C.x - BIG, C.y - BIG], [1, C.x + BIG, C.y - BIG], [1, C.x + BIG, C.y + BIG], [1, C.x - BIG, C.y + BIG], [5]];
  for (const poly of multi) {
    for (const ring of poly) {
      ring.forEach(([x, y], i) => cmds.push([i ? 1 : 0, q(x), q(y)]));
      cmds.push([5]);
    }
  }
  return cmds;
}

// Formas da névoa e do escuro.
// spec: { mode, dark, gm, C, BIG, segs, VR,
//         anchor: { half, rt, rv, closed, turn } | null   (o personagem principal; pose dada à parte),
//         seen: [anéis] (o que os outros personagens enxergam),
//         litIn: [anéis] (luz forte), litOut: [anéis] (luz fraca / visão no escuro),
//         follow: [{ ox, oy, r, half, dirRel }] (luzes que andam com o personagem principal) }
// pose: { x, y, face } (graus) do personagem principal.
// Saída: { fog, darkIn, darkOut } (comandos de caminho ou null)
export function fogShapes(spec, pose) {
  const out = { fog: null, darkIn: null, darkOut: null };
  const A = spec.anchor && pose ? spec.anchor : null;
  let fwd = 0, P = null;
  if (A) {
    const rd = (pose.face * Math.PI) / 180;
    fwd = rd - Math.PI / 2 + (A.turn || 0);
    P = { x: pose.x, y: pose.y };
  }
  const C = P || spec.C;
  if (spec.mode) {
    const rings = spec.seen.slice();
    if (A) {
      rings.push(circlePoly(P, A.rt));
      if (!A.closed) rings.push(visPoly(P, spec.segs, spec.VR, fwd, A.half, 96));
    }
    out.fog = holeCmds(C, spec.BIG, unite(rings));
  }
  if (spec.dark) {
    const inR = spec.litIn.slice(), outR = spec.litOut.slice();
    if (A) {
      const rd = (pose.face * Math.PI) / 180, c = Math.cos(rd), s = Math.sin(rd);
      for (const f of spec.follow) {
        const L = { x: P.x + f.ox * c - f.oy * s, y: P.y + f.ox * s + f.oy * c };
        const dir = fwd + f.dirRel;
        inR.push(visPoly(L, spec.segs, f.r * 0.6, dir, f.half * 0.8, 40));
        outR.push(visPoly(L, spec.segs, f.r, dir, f.half, 48));
      }
      inR.push(circlePoly(P, A.rt));
      if (A.rv > 0 && !A.closed) outR.push(visPoly(P, spec.segs, A.rv, fwd, A.half, 48));
    }
    out.darkIn = holeCmds(C, spec.BIG, unite(inR));
    out.darkOut = holeCmds(C, spec.BIG, unite(inR.concat(outR)));
  }
  return out;
}
