/* global innerWidth, innerHeight, addEventListener */
// Camada do Modo Exploração (janela da extensão em tela cheia, transparente, por cima do Owlbear).
// Aqui roda o que precisa de resposta imediata: teclado (WASD), andar com colisão, mira do mouse e câmera,
// a cada quadro da tela. O resto (E, F, R, portas, luzes) fica no background, que recebe mensagens daqui.
import {
  OBR, EXPLORE_MSG, SRC_KEY, walkUnits, toPx,
  walkBlocked, walkStep, aimRotation, norm360, turnToward, edgePush, quantZ, flashOrigin,
} from "./shared.js?v=302";
import { fogShapes } from "./fogpoly.js?v=302";

const pad = document.getElementById("pad");
const send = (d) => OBR.broadcast.sendMessage(EXPLORE_MSG, d, { destination: "LOCAL" }).catch(() => {});

const MOVE = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const keys = new Set();
let G = null;            // dados do background: { tok, pos, rot, aimRel, hasSrc, r, dpi, scale, settings, segs }
let pos = null, aim = 0, eyes = false, bye = false;
let inter = null;        // interação ao vivo do Owlbear (os outros veem o token andando)
let vp = null;           // câmera: tela = mundo * z + p  ({ p, z, ok })
let cam = null, base = 1, look = { x: 0, y: 0 }, camBusy = false, zoomUntil = 0, vw = innerWidth, vh = innerHeight;
let scr = null;          // mouse na tela
let last = 0, lastCommit = 0, lastPose = 0, lastHover = 0, lastAct = 0, dirty = false, aimDirty = false, commitBusy = false;
let drag = null;         // { x, y, moved }
const tapped = new Set(); // tecla apertada e solta entre dois quadros: anda ao menos um quadro

// ---------------------------------------------------------------- luzes do personagem, aqui mesmo
// Lanterna, brilho, visão e máscara do cone andam e giram no MESMO quadro do token e da câmera
// (antes passavam pelo background e chegavam atrasadas). Uma atualização por vez; vale sempre a mais nova.
let FX = { list: [], turn: 0 };
let lightWant = null, lightBusy = false, glowWant = null, glowBusy = false;
function placeLights(P, face) {
  if (!FX.list.length) return;
  const rad = (face * Math.PI) / 180, c = Math.cos(rad), s = Math.sin(rad);
  const fast = new Map(), glow = new Map();
  for (const f of FX.list) {
    if (f.kind === "gl" || f.kind === "gf") {
      const o = f.kind === "gf" ? flashOrigin({ position: P, rotation: face }, f.fpos, f.ext) : P;
      const pos = { x: o.x - f.r * (c - s), y: o.y - f.r * (s + c) };
      if (f.uni) {
        // o brilho calcula as sombras das paredes a partir do centro (org) e do giro (rot): vão juntos
        const uni = f.uni.map((u) => (u.name === "org" ? { name: "org", value: { x: o.x, y: o.y } } : u.name === "rot" ? { name: "rot", value: rad } : u));
        glow.set(f.id, (d) => { d.position = pos; d.rotation = face; d.uniforms = uni; });
      } else fast.set(f.id, (d) => { d.position = pos; d.rotation = face; });
    } else if (f.kind === "see") {
      const o = f.flash ? flashOrigin({ position: P, rotation: face }, f.fpos, f.ext) : P;
      const rot = face + (f.turn ? FX.turn : 0);
      fast.set(f.id, (d) => { d.position = { x: o.x, y: o.y }; d.rotation = rot; });
    } else if (f.kind === "mask") {
      fast.set(f.id, (d) => { d.position = { x: P.x, y: P.y }; d.rotation = face; });
    } else if (f.kind === "fog") {
      // 3.0.2: névoa/escuro recalculados aqui (polígono de visão), no mesmo quadro do token
      fogWant = { f, P: { x: P.x, y: P.y }, face };
      pumpFog();
    }
  }
  if (fast.size) { lightWant = fast; pumpLights(); }
  if (glow.size) { glowWant = glow; pumpGlow(); }
}
async function pumpLights() {
  if (lightBusy) return;
  lightBusy = true;
  try {
    while (lightWant) {
      const w = lightWant; lightWant = null;
      await OBR.scene.local.updateItems([...w.keys()], (ds) => { for (const d of ds) w.get(d.id)?.(d); }, true);
    }
  } catch {} finally { lightBusy = false; }
}
let fogWant = null, fogBusy = false;
async function pumpFog() {
  if (fogBusy) return;
  fogBusy = true;
  try {
    while (fogWant) {
      const { f, P, face } = fogWant; fogWant = null;
      const sh = fogShapes(f.spec, { x: P.x, y: P.y, face });
      const ids = Object.entries(f.ids || {}).filter(([k]) => sh[k]);
      if (!ids.length) continue;
      const by = new Map(ids.map(([k, id]) => [id, sh[k]]));
      await OBR.scene.local.updateItems([...by.keys()], (ds) => { for (const d of ds) d.commands = by.get(d.id); });
    }
  } catch (e) { console.warn("[Névoa] névoa ao vivo", e); } finally { fogBusy = false; }
}
async function pumpGlow() {
  if (glowBusy) return;
  glowBusy = true;
  try {
    while (glowWant) {
      const w = glowWant; glowWant = null;
      await OBR.scene.local.updateItems([...w.keys()], (ds) => { for (const d of ds) w.get(d.id)?.(d); });
    }
  } catch {} finally { glowBusy = false; }
}

const toWorld = (s) => ({ x: (s.x - vp.p.x) / vp.z, y: (s.y - vp.p.y) / vp.z });

// confere com o Owlbear a fórmula da câmera (transformPoint pode ir nos dois sentidos)
async function calibrate() {
  const [p, z, w, h] = await Promise.all([OBR.viewport.getPosition(), OBR.viewport.getScale(), OBR.viewport.getWidth(), OBR.viewport.getHeight()]);
  let ok = true;
  try {
    const probe = { x: 1000, y: 600 };
    const a = await OBR.viewport.transformPoint(probe);
    const fwd = { x: probe.x * z + p.x, y: probe.y * z + p.y }, inv = { x: (probe.x - p.x) / z, y: (probe.y - p.y) / z };
    const near = (q) => Math.hypot(a.x - q.x, a.y - q.y) < 0.5 + 1e-3 * Math.hypot(q.x, q.y);
    ok = near(fwd) || near(inv);
    if (!ok) console.warn("[Névoa] exploração: câmera do Owlbear com outra fórmula", { a, fwd, inv, p, z });
  } catch {}
  vw = w || innerWidth; vh = h || innerHeight;
  return { p, z, ok };
}

async function start(d) {
  G = d;
  pos = { ...d.pos };
  aim = norm360((d.rot || 0) + (d.aimRel || 0));
  eyes = !!d.eyes;
  document.body.classList.toggle("closed", eyes);
  vp = await calibrate();
  base = vp.z;
  cam = { x: (vw / 2 - vp.p.x) / vp.z, y: (vh / 2 - vp.p.y) / vp.z };
  try {
    const [it] = await OBR.scene.items.getItems([d.tok]);
    if (it) inter = await OBR.interaction.startItemInteraction(it);
  } catch (e) { console.warn("[Névoa] exploração: interação", e); }
  last = performance.now();
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- quadro a quadro
function frame(now) {
  if (bye || !G) return;
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  const st = G.settings;

  // andar
  let mx = 0, my = 0;
  if (!eyes) for (const k of new Set([...keys, ...tapped])) { const v = MOVE[k]; if (v) { mx += v[0]; my += v[1]; } }
  tapped.clear();
  let moved = false;
  if (mx || my) {
    const len = Math.hypot(mx, my);
    const run = keys.has("ShiftLeft") || keys.has("ShiftRight") ? 2 : 1;
    const step = toPx(walkUnits(st, G.scale), G.scale, G.dpi) * run * dt;
    const blocked = st.collide ? (a, b, r) => walkBlocked(a, b, r, G.segs) : () => false;
    const next = walkStep(pos, (mx / len) * step, (my / len) * step, G.r, blocked);
    if (next.x !== pos.x || next.y !== pos.y) { pos = next; moved = true; }
  }
  if (moved) {
    dirty = true;
    try { inter?.[0]((d) => { d.position = { x: pos.x, y: pos.y }; }); } catch {}
  }

  // mirar: só lanterna e visão giram (o token não)
  let aimTurned = false;
  if (scr && vp && !eyes) {
    const w = toWorld(scr);
    if (Math.hypot(w.x - pos.x, w.y - pos.y) > G.dpi * 0.3) {
      const want = aimRotation(pos, w, st.coneTurn || 0);
      const na = turnToward(aim, want, 1 - Math.exp(-dt * 22));
      if (Math.abs(((na - aim + 540) % 360) - 180) > 0.3) { aim = na; aimDirty = true; aimTurned = true; }
    }
  }
  // posição e mira para o background pôr a lanterna e a visão no lugar, neste quadro
  if (moved || aimTurned) placeLights(pos, aim);
  if ((moved || aimTurned) && now - lastPose > 15) {
    lastPose = now;
    send({ t: "pose", x: pos.x, y: pos.y, rel: Math.round(norm360(aim - (G.rot || 0)) * 10) / 10 });
  }
  // mouse sobre portas (cursor de mãozinha)
  if (scr && !drag && now - lastHover > 70) { lastHover = now; const w = toWorld(scr); send({ t: "hover", x: w.x, y: w.y }); }
  // grava na cena só quando para (ou a cada 1,5 s andando): gravar redesenha tudo em todos os computadores
  // e era o que dava os "trancos". Enquanto anda, os outros veem pelo movimento ao vivo do Owlbear.
  if (moved || aimTurned) lastAct = now;
  if ((dirty || aimDirty) && !commitBusy && (now - lastCommit > 1500 || now - lastAct > 180)) commit(now);

  camera(dt, now);
  requestAnimationFrame(frame);
}

async function commit(now = performance.now()) {
  if (!G) return;
  lastCommit = now;
  const p = { x: pos.x, y: pos.y }, withAim = aimDirty && G.hasSrc, a = aim;
  dirty = false; aimDirty = false; commitBusy = true;
  try {
    await OBR.scene.items.updateItems([G.tok], (ds) => {
      for (const d of ds) {
        d.position = p;
        if (withAim && d.metadata[SRC_KEY] !== undefined) d.metadata[SRC_KEY] = { ...d.metadata[SRC_KEY], aimRel: Math.round(norm360(a - (d.rotation || 0)) * 10) / 10 };
      }
    });
  } catch (e) { console.warn("[Névoa] exploração: gravar", e); }
  finally { commitBusy = false; }
}

// ---------------------------------------------------------------- câmera
function camera(dt, now) {
  if (!vp || !vp.ok || !cam) return;
  let ex = 0, ey = 0;
  if (scr && G.settings.camEdge !== false) {
    ex = edgePush((scr.x - vw / 2) / (vw / 2));
    ey = edgePush((scr.y - vh / 2) / (vh / 2));
  }
  const push = Math.max(Math.abs(ex), Math.abs(ey));
  const reach = Math.min(Math.min(vw, vh) * 0.45 / base, G.dpi * 12);
  const kl = 1 - Math.exp(-dt * 3);
  look.x += (ex * reach - look.x) * kl;
  look.y += (ey * reach - look.y) * kl;
  const cx = pos.x + look.x, cy = pos.y + look.y;
  const tz = quantZ(base * (1 - 0.28 * push));
  if (now < zoomUntil || camBusy) return;
  if (Math.abs(tz - vp.z) / vp.z > 0.01) {
    // zoom e posição juntos, numa animação só do Owlbear (sem tremer)
    const p = { x: vw / 2 - cx * tz, y: vh / 2 - cy * tz };
    cam = { x: cx, y: cy };
    vp = { ...vp, p, z: tz };
    zoomUntil = now + 300;
    camBusy = true;
    OBR.viewport.animateTo({ position: p, scale: tz }).catch(() => {}).finally(() => { camBusy = false; });
    return;
  }
  // a câmera fica colada no personagem (sem atraso); só o deslocamento para a borda é suave.
  // Manda todo quadro, sem esperar a resposta do Owlbear (esperar fazia a câmera andar aos pulos).
  const nx = cx, ny = cy;
  if (Math.abs(nx - cam.x) * vp.z <= 0.1 && Math.abs(ny - cam.y) * vp.z <= 0.1) return;
  cam = { x: nx, y: ny };
  const p = { x: Math.round((vw / 2 - nx * vp.z) * 100) / 100, y: Math.round((vh / 2 - ny * vp.z) * 100) / 100 };
  vp = { ...vp, p };
  OBR.viewport.setPosition(p).catch(() => {});
}

// ---------------------------------------------------------------- entrada (teclado e mouse ficam aqui)
const GAME = /^(Key[A-Z]|Arrow|Shift|Space|Escape|Tab|Digit)/;
addEventListener("keydown", (e) => {
  if (GAME.test(e.code)) e.preventDefault();
  if (MOVE[e.code] || e.code === "ShiftLeft" || e.code === "ShiftRight") { keys.add(e.code); tapped.add(e.code); return; }
  if (e.repeat) return;
  if (["KeyE", "KeyF", "KeyR", "Escape"].includes(e.code)) send({ t: "key", code: e.code });
}, true);
addEventListener("keyup", (e) => { keys.delete(e.code); }, true);
const focusState = () => document.body.classList.toggle("nofocus", !document.hasFocus());
addEventListener("focus", focusState);
addEventListener("blur", () => { keys.clear(); focusState(); });   // perdeu o foco: solta tudo (nada fica "preso")
pad.addEventListener("pointermove", (e) => {
  scr = { x: e.clientX, y: e.clientY };
  if (drag && vp) {
    if (Math.hypot(scr.x - drag.x, scr.y - drag.y) > 4) drag.moved = true;
    const w = toWorld(scr);
    send({ t: "mdrag", x: w.x, y: w.y });
  }
});
pad.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || !vp) return;
  window.focus(); focusState();
  pad.setPointerCapture(e.pointerId);
  scr = { x: e.clientX, y: e.clientY };
  drag = { x: scr.x, y: scr.y, moved: false };
  const w = toWorld(scr);
  send({ t: "mdown", x: w.x, y: w.y });
});
pad.addEventListener("pointerup", (e) => {
  if (e.button !== 0 || !drag || !vp) return;
  const w = toWorld({ x: e.clientX, y: e.clientY });
  send({ t: "mup", x: w.x, y: w.y, moved: drag.moved });
  drag = null;
});
pad.addEventListener("wheel", (e) => {
  e.preventDefault();
  base = Math.max(0.1, Math.min(8, base * Math.exp(-e.deltaY * 0.0015)));
}, { passive: false });
addEventListener("contextmenu", (e) => e.preventDefault());
document.getElementById("exit").onclick = () => send({ t: "exit" });
addEventListener("resize", () => { vw = innerWidth; vh = innerHeight; });

OBR.onReady(() => {
  OBR.broadcast.onMessage(EXPLORE_MSG, async (e) => {
    const d = e.data || {};
    if (d.t === "init" && !G) start(d);
    else if (d.t === "geo" && G) { G.segs = d.segs; if (d.settings) G.settings = d.settings; }
    else if (d.t === "cursor") pad.style.cursor = d.c || "crosshair";
    else if (d.t === "fx") { FX = { list: Array.isArray(d.list) ? d.list : [], turn: d.turn || 0 }; if (pos) placeLights(pos, aim); }
    else if (d.t === "eyes") { eyes = !!d.on; if (eyes) keys.clear(); document.body.classList.toggle("closed", eyes); }
    else if (d.t === "bye") {
      if (bye) return;
      if (dirty || aimDirty) await commit();
      bye = true;
      try { inter?.[1](); } catch {}
      inter = null;
    }
  });
  window.focus();
  setTimeout(focusState, 50);
  send({ t: "ready" });
});
