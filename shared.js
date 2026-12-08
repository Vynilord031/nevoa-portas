import OBR, { buildPath, buildEffect, buildShape, buildCurve, buildLight, buildWall, buildPointer, buildImage, buildLabel } from "https://cdn.jsdelivr.net/npm/@owlbear-rodeo/sdk@3/+esm";
import { WALL_TYPES } from "./core.js?v=302";

export { OBR, buildPath, buildEffect, buildShape, buildCurve, buildLight, buildWall, buildPointer, buildImage, buildLabel };
export * from "./core.js?v=302";

export const ID = "com.vynilord031.nevoa-portas";
export const WALL_KEY = `${ID}/wall`;         // (antigo) parede desenhada pela extensão — não é mais usada
export const DOOR_KEY = `${ID}/door`;         // item CURVE (2 pontos): porta
export const SRC_KEY = `${ID}/src`;           // qualquer item: fonte de luz / lanterna
export const SETTINGS_KEY = `${ID}/settings`; // cena
export const CHANNEL = `${ID}/door-request`;  // jogador -> mestre
export const CHANNEL_REPLY = `${ID}/door-reply`; // mestre -> jogador (aceito / motivo da recusa)
export const TOOL_ID = `${ID}/tool`;
export const MODE_USE = `${ID}/use`;          // clicar nas portas (todos)
export const MODE_DOOR = `${ID}/door-mode`;   // criar portas (mestre)
export const MODE_HAND = `${ID}/hand`;        // mão: modo dentro da ferramenta Apontar do Owlbear
export const MODE_LINK = `${ID}/link`;        // linkar interruptor/botão com lâmpadas/portas (mestre)
export const MODE_PICK = `${ID}/pick`;        // selecionar porta/luz dentro da ferramenta Névoa do Owlbear (mestre)
export const FOG_TOOL = "rodeo.owlbear.tool/fog";
export const ACTION_PREVIEW = `${ID}/preview`; // botão na barra da Névoa: ver como os jogadores
export const POINTER_TOOL = "rodeo.owlbear.tool/pointer";
export const ALL = "*";   // dono especial: todos os jogadores
// Modo Exploração: andar com WASD, mirar com o mouse, câmera seguindo o personagem.
export const EXPLORE_TOOL = `${ID}/explore`;
export const MODE_EXPLORE = `${ID}/explore-mode`;
export const EXPLORE_MSG = `${ID}/explore-msg`;   // mensagens locais entre o background e as janelas do modo (aviso, HUD, olhos)
export const AIM_LIVE = `${ID}/aim-live`;       // mira ao vivo (modo Exploração) para os outros jogadores
export const EXPLORE_SKIP = `${ID}/explore-skip`; // localStorage: não mostrar o aviso de novo

// Paredes = formas da névoa do próprio Owlbear (camada FOG): as bordas bloqueiam a luz.
export const isFogWall = (i) => i.layer === "FOG" && WALL_TYPES.includes(i.type);

// ---------------------------------------------------------------- escala (m / ft do Owlbear)
// Distâncias ficam na unidade da cena (a do canto da tela, ex.: "1.5m" ou "5ft").
export const DEFAULT_SCALE = { multiplier: 1.5, unit: "m", digits: 1 };
export async function getScale() {
  try { const s = await OBR.scene.grid.getScale(); if (s?.parsed?.multiplier > 0) return s.parsed; } catch {}
  return DEFAULT_SCALE;
}
export const toPx = (units, scale, dpi) => (units / (scale.multiplier || 1)) * dpi;   // unidade da cena -> pixels
export const toUnits = (px, scale, dpi) => (px / dpi) * (scale.multiplier || 1);
export const fmtUnits = (v, scale) => `${Number(v.toFixed(Math.max(0, scale.digits ?? 1)))} ${scale.unit || ""}`.trim();

// ---------------------------------------------------------------- cena
export const SETTINGS_DEFAULTS = {
  reachU: null,      // distância máxima do personagem para a mão (pointer) mexer nas portas, na unidade da cena (null = 2 células) · 0 = sem limite
  collide: true,     // tokens dos jogadores esbarram em paredes e portas fechadas
  pointerHand: true, // ferramenta Apontar do Owlbear já abre no modo "mão" (empurra portas)
  showWalls: false,  // traço nas bordas da névoa (relevo)
  softEdge: true,    // borda da área revelada: suave (true) ou nítida
  coneTurn: 0,       // correção da direção da lanterna (graus), caso o cone do Owlbear aponte para outro lado
  walkSpeed: null,   // modo Exploração: velocidade de caminhada (unidade da cena por segundo) · null = 1,5 m/s (5 ft/s)
  camEdge: true,     // modo Exploração: mouse no canto da tela leva a câmera para lá (e afasta um pouco)
  dark: false,       // 3.0: mapa no escuro (só as luzes iluminam)
  engine: "own",     // 3.0: "own" = névoa e luz próprias (um shader) · "classic" = luzes/paredes nativas do Owlbear
};
// velocidade de caminhada em unidades da cena por segundo
export const walkUnits = (s, scale) => (typeof s.walkSpeed === "number" && s.walkSpeed > 0 ? s.walkSpeed : scale.unit === "ft" ? 5 : scale.unit === "m" ? 1.5 : scale.multiplier || 1);
export const normSettings = (s) => ({ ...SETTINGS_DEFAULTS, ...(s || {}) });
// versões antigas guardavam "reach" em células
export const reachUnits = (s, scale) => (typeof s.reachU === "number" ? s.reachU : (typeof s.reach === "number" ? s.reach : 2) * scale.multiplier);

// ---------------------------------------------------------------- fonte de luz
// Raios (radius) na unidade da cena. u: 1 marca o formato novo; sem ele, o valor era em células.
export const SRC_DEFAULTS = {
  owners: [],               // jogadores que enxergam por este token (vazio = luz do mapa, todos veem)
  group: "",                // grupo de interruptor (vazio = sem interruptor)
  ownerNames: {},
  vision: { radius: 0, cone: false, angle: 90 },   // enxerga no escuro até esta distância (unidade da cena); cone = só à frente
  // radius em células só aqui · onS/offS: segundos acesa/apagada na animação "Piscar (timer)"
  light: { on: false, radius: 4, color: "#ffb347", intensity: 0.6, anim: "flicker", speed: 1, onS: 1, offS: 1 },
  flash: { on: false, pos: "center", angle: 60, radius: 8, color: "#fff1c9", intensity: 0.5, anim: "fixed", speed: 1, onS: 1, offS: 1 },
};
export function normSrc(d, scale = DEFAULT_SCALE) {
  d = d || {};
  const m = scale.multiplier || 1;
  // raio gravado: no formato novo (u) já está na unidade da cena; no antigo, em células. Padrão: células.
  const rad = (o, def) => (typeof o?.radius === "number" ? (d.u ? o.radius : round2(o.radius * m)) : round2(def * m));
  const light = { ...SRC_DEFAULTS.light, ...(d.light || {}), radius: rad(d.light, SRC_DEFAULTS.light.radius) };
  const flash = { ...SRC_DEFAULTS.flash, ...(d.flash || {}), radius: rad(d.flash, SRC_DEFAULTS.flash.radius) };
  // campo novo: sempre na unidade da cena. cone: o jogador só enxerga à frente do personagem, numa abertura de "angle" graus.
  const vision = {
    radius: Math.max(0, Number(d.vision?.radius) || 0),
    cone: d.vision?.cone === true,
    angle: Math.max(10, Math.min(359, Number(d.vision?.angle) || SRC_DEFAULTS.vision.angle)),
  };
  // aimRel: modo Exploração — lanterna/visão giradas em relação ao token (graus), sem girar a imagem do token
  const aimRel = Number.isFinite(Number(d.aimRel)) ? Number(d.aimRel) : 0;
  return { u: 1, owners: Array.isArray(d.owners) ? d.owners : [], ownerNames: d.ownerNames || {}, vision, light, flash, aimRel, group: typeof d.group === "string" ? d.group : "" };
}
const round2 = (v) => Math.round(v * 100) / 100;

export const ownedBy = (s, pid) => s.owners.includes(pid) || s.owners.includes(ALL);

// Visão por jogador: quem "vê" por esta fonte (a luz dela revela a névoa para ele).
// viewer = null → mestre vendo tudo. Fonte sem jogadores = luz do mapa: revela para todos.
export const revealsFor = (s, viewer) => viewer === null || viewer === "@party" || !s.owners.length || ownedBy(s, viewer);
export const VIEW_KEY = `${ID}/view`;   // localStorage: prévia do mestre ("" = tudo, PARTY, ou id do jogador)
export const PARTY = "@party";          // prévia: o que os jogadores (todos juntos) enxergam

// ---------------------------------------------------------------- portas
// Portas ficam nos dados da cena (sem desenho): { [id]: { a:{x,y}, b:{x,y}, p, locked, side, hinge, angle, dur } }.
// p = quanto está aberta: 0 fechada, 1 aberta para o lado "side"; com side "both", -1 abre para o outro lado.
export const DOORS_KEY = `${ID}/doors`;
export const DOOR_LIVE = `${ID}/door-live`;   // posição da porta enquanto a mão empurra (tempo real, sem gravar)
export const SEL_DOOR = `${ID}/sel-door`;     // localStorage: porta selecionada pelo mestre
// style: "swing" (gira para dentro/fora — padrão), "slide" (desliza para o lado), "vanish" (some e aparece).
// group: id de um grupo de botão (porta só abre pelo botão).
// "double": duas folhas, uma em cada ponta do vão, que giram juntas para o mesmo lado.
// color: cor da folha ("" = cor padrão do estilo).
export const DOOR_STYLES = ["swing", "double", "slide", "vanish"];
export const DOOR_DEFAULTS = { p: 0, locked: false, side: "both", hinge: "a", angle: 100, dur: 0.6, style: "swing", group: "", color: "" };
export const DOOR_COLORS = { swing: "#7a4b24", double: "#7a4b24", slide: "#6b4a2b", vanish: "#5b5f6b" };
export const isSwingLike = (c) => c.style === "swing" || c.style === "double";
export function normDoor(d) {
  d = d || {};
  const c = { ...DOOR_DEFAULTS, ...d };
  if (!DOOR_STYLES.includes(c.style)) c.style = "swing";
  c.p = typeof d.p === "number" ? d.p : d.open ? 1 : 0;   // formato antigo: open true/false
  const [lo, hi] = doorRange(c);
  c.p = Math.max(lo, Math.min(hi, c.p));
  c.open = Math.abs(c.p) > 0.02;
  return c;
}
export const doorRange = (c) => (c.side === "both" && ["swing", "double"].includes(c.style || "swing") ? [-1, 1] : [0, 1]);
// Porta presa a um botão: segue o estado do grupo (ligado = aberta). Senão, o p gravado.
export const doorGroup = (c, groups) => (c.group && groups?.[c.group] ? groups[c.group] : null);
export const doorTarget = (c, groups) => { const g = doorGroup(c, groups); return g ? (g.on ? 1 : 0) : c.p; };

// ---------------------------------------------------------------- grupos: interruptores (luzes) e botões (portas)
// Dados da cena: { [gid]: { name, kind: "switch" | "button", on } }.
// Item que aciona um grupo (objeto linkado ou criado pela extensão): metadata CTRL_KEY = { kind, group, made }.
export const GROUPS_KEY = `${ID}/groups`;
export const CTRL_KEY = `${ID}/ctrl`;
export const CTRL_KINDS = { switch: "🔌 Interruptor", button: "🔘 Botão de porta" };
export const normGroup = (g) => ({ name: "", kind: "switch", on: false, ...(g || {}) });
// Aparências dos controles criados pela extensão (arquivos <kind><n>-on/off.svg; a 1ª é <kind>-on/off.svg).
export const CTRL_VARIANTS = {
  switch: [["1", "Placa de parede"], ["2", "Alavanca"], ["3", "Botão giratório"], ["4", "Cristal mágico"]],
  button: [["1", "Botão redondo"], ["2", "Placa de pressão"], ["3", "Emergência"], ["4", "Pedra rúnica"]],
};
export const normCtrl = (c) => {
  const kind = c?.kind === "button" ? "button" : "switch";
  const variant = CTRL_VARIANTS[kind].some(([v]) => v === String(c?.variant)) ? String(c.variant) : "1";
  return { kind, group: c?.group || "", made: !!c?.made, variant };
};
export async function getGroups() {
  const m = (await OBR.scene.getMetadata())[GROUPS_KEY];
  return m && typeof m === "object" ? m : {};
}
export async function editGroups(fn) {
  const gs = JSON.parse(JSON.stringify(await getGroups()));
  fn(gs);
  await OBR.scene.setMetadata({ [GROUPS_KEY]: gs });
}
export const newGroupId = () => `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
// Luz presa a um interruptor: só acende com o grupo ligado (e "Luz acesa" marcado).
export const srcLit = (s, groups) => !s.group || !groups?.[s.group] || !!groups[s.group].on;
// Imagem top-down dos controles criados pela extensão (troca conforme ligado/desligado).
// PNG (512 px): o Owlbear desenha imagens da cena com WebGL e não aceita SVG (ficava um quadrado preto).
export const ctrlImage = (kind, on, variant = "1") =>
  new URL(`${kind}${variant === "1" ? "" : variant}-${on ? "on" : "off"}.png`, import.meta.url).href;
export const CTRL_IMG = { width: 512, height: 512, mime: "image/png" };
export const CTRL_GRID = { dpi: 1024, offset: { x: 256, y: 256 } };   // meia célula
export const doorEndsOf = (c) => (c.a && c.b && Math.hypot(c.b.x - c.a.x, c.b.y - c.a.y) > 0.5 ? { a: c.a, b: c.b } : null);

// p da porta para que a folha aponte para o ponto q (mão empurrando/puxando)
export function doorPAt(c, q) {
  const h = c.hinge === "b" ? c.b : c.a, o = c.hinge === "b" ? c.a : c.b;
  const th0 = Math.atan2(o.y - h.y, o.x - h.x);
  const s = (c.side === "out" ? -1 : 1) * (c.hinge === "b" ? -1 : 1);
  let d = Math.atan2(q.y - h.y, q.x - h.x) - th0;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return (d / ((c.angle * Math.PI) / 180)) * s;
}

export async function getDoors() {
  const m = (await OBR.scene.getMetadata())[DOORS_KEY];
  return m && typeof m === "object" ? m : {};
}
// Lê, altera e grava o mapa de portas (fn recebe uma cópia).
export async function editDoors(fn) {
  const doors = JSON.parse(JSON.stringify(await getDoors()));
  fn(doors);
  await OBR.scene.setMetadata({ [DOORS_KEY]: doors });
}
export const setDoor = (id, patch) => editDoors((ds) => { if (ds[id]) ds[id] = { ...normDoor(ds[id]), ...patch }; });
export const newDoorId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// Presets em células (convertidos para a unidade da cena ao aplicar).
export const LIGHT_PRESETS = {
  tocha:   { on: true, radius: 6, color: "#ff9a3c", intensity: 0.6, anim: "flicker", speed: 1 },
  vela:    { on: true, radius: 2.5, color: "#ffc46b", intensity: 0.45, anim: "flicker", speed: 0.8 },
  lampiao: { on: true, radius: 8, color: "#ffd27a", intensity: 0.5, anim: "fixed", speed: 1 },
  magica:  { on: true, radius: 5, color: "#6ec1ff", intensity: 0.6, anim: "pulse", speed: 0.6 },
  fogueira:{ on: true, radius: 9, color: "#ff7b2e", intensity: 0.7, anim: "flicker", speed: 1.3 },
};
export const FLASH_PRESETS = {
  normal: { on: true, angle: 60, radius: 10, color: "#fff4d6", intensity: 0.55, anim: "fixed", speed: 1 },
  fraca:  { on: true, angle: 45, radius: 5, color: "#ffe2a8", intensity: 0.35, anim: "faulty", speed: 1 },
};
export const presetInUnits = (p, scale) => ({ ...p, radius: round2(p.radius * scale.multiplier) });

export async function getSettings() {
  return normSettings((await OBR.scene.getMetadata())[SETTINGS_KEY]);
}

// Meia-extensão (raio) de um token em unidades da cena.
export function halfExtent(it, dpi) {
  const img = it.image, g = it.grid;
  if (!img || !g) return dpi * 0.5;
  const k = dpi / (g.dpi || dpi);
  return Math.max(img.width * k * Math.abs(it.scale?.x ?? 1), img.height * k * Math.abs(it.scale?.y ?? 1)) / 2;
}

// Personagem do jogador: marcado na aba 🧍 Jogadores, ou token (camada Personagem/Montaria) que o jogador
// criou no Owlbear ou foi o último a mover (o mestre costuma pôr os tokens; quando o jogador move o dele, ele vira "dele").
export function isMine(it, playerId) {
  if (!playerId) return false;
  if (it.metadata?.[SRC_KEY] !== undefined && ownedBy(normSrc(it.metadata[SRC_KEY]), playerId)) return true;
  return (it.layer === "CHARACTER" || it.layer === "MOUNT") && (it.createdUserId === playerId || it.lastModifiedUserId === playerId);
}

// Distância do token mais próximo do jogador até a porta (Infinity se não tem token).
export function reachDistance(items, playerId, ends) {
  let best = Infinity;
  for (const it of items) {
    if (!isMine(it, playerId)) continue;
    const d = distanceToDoor(it.position, ends);
    if (d < best) best = d;
  }
  return best;
}
function distanceToDoor(p, ends) {
  const dx = ends.b.x - ends.a.x, dy = ends.b.y - ends.a.y;
  const L2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - ends.a.x) * dx + (p.y - ends.a.y) * dy) / L2));
  return Math.hypot(p.x - (ends.a.x + dx * t), p.y - (ends.a.y + dy * t));
}

// Muda quanto a porta está aberta (p). Grava direto nos dados da cena; se o Owlbear recusar a gravação
// de um jogador, pede ao mestre.
// Jogador: tenta gravar e SEMPRE avisa o mestre também (o Owlbear pode não deixar o jogador gravar na cena;
// o mestre valida tranca/alcance e grava — pedir o mesmo estado duas vezes não faz mal).
// Mestre: grava direto. Jogador: NÃO grava na cena (o Owlbear pode recusar ou travar a gravação de jogador);
// pede ao mestre, que confere tranca e alcance, grava e responde. Se recusar, o jogador vê o motivo.
export const REJECT_MSG = {
  locked: "Esta porta está trancada.",
  far: "Seu personagem está longe demais desta porta.",
  notoken: "Você não tem personagem nesta cena. Mova o seu token (ou peça ao mestre para marcá-lo como seu na aba 🧍 Jogadores).",
  nodoor: "Essa porta não existe mais.",
  button: "Esta porta só abre pelo botão.",
  ctrlfar: "Seu personagem está longe demais para alcançar.",
  noctrl: "Isto não está ligado a nenhum grupo ainda.",
};
const pending = new Map();
let replyOn = false;
function listenReplies() {
  if (replyOn) return;
  replyOn = true;
  OBR.broadcast.onMessage(CHANNEL_REPLY, async (e) => {
    const d = e.data || {};
    const w = pending.get(d.req);
    if (!w) return;
    pending.delete(d.req);
    clearTimeout(w.timer);
    if (!d.ok) OBR.notification.show(REJECT_MSG[d.reason] || "O mestre não deixou abrir esta porta.", "WARNING");
    w.done(!!d.ok);
  });
}
export async function requestDoor(doorId, p) {
  if ((await OBR.player.getRole()) === "GM") {
    try { await setDoor(doorId, { p }); return true; }
    catch (e) { console.error("[Névoa] porta", e); return false; }
  }
  return askGM({ door: doorId, p });
}

// Liga/desliga o grupo de um interruptor ou botão (mestre: grava; jogador: pede ao mestre).
export async function toggleGroup(gid) {
  let on = false;
  await editGroups((gs) => { if (gs[gid]) { gs[gid] = { ...normGroup(gs[gid]), on: !normGroup(gs[gid]).on }; on = gs[gid].on; } });
  // controles criados pela extensão mostram o estado (imagem ligada/desligada)
  try {
    const its = await OBR.scene.items.getItems((i) => i.metadata?.[CTRL_KEY] !== undefined && normCtrl(i.metadata[CTRL_KEY]).group === gid && normCtrl(i.metadata[CTRL_KEY]).made);
    if (its.length) await OBR.scene.items.updateItems(its.map((i) => i.id), (ds) => {
      for (const d of ds) if (d.image) { const k = normCtrl(d.metadata[CTRL_KEY]); d.image.url = ctrlImage(k.kind, on, k.variant); }
    });
  } catch (e) { console.warn("[Névoa] imagem do controle", e); }
  return on;
}
export async function pressCtrl(itemId) {
  if ((await OBR.player.getRole()) === "GM") {
    const [it] = await OBR.scene.items.getItems([itemId]);
    const c = it && it.metadata?.[CTRL_KEY] !== undefined ? normCtrl(it.metadata[CTRL_KEY]) : null;
    if (!c || !c.group || !(await getGroups())[c.group]) { OBR.notification.show(REJECT_MSG.noctrl, "WARNING"); return false; }
    await toggleGroup(c.group);
    return true;
  }
  return askGM({ ctrl: itemId });
}

// Cria um grupo novo com nome automático ("Interruptor 2", "Botão 1"…).
// Troca a aparência de controles criados pela extensão (mantém o estado ligado/desligado do grupo).
// Controles criados nas versões com SVG (apareciam pretos): passa para PNG mantendo o tamanho na mesa.
export function fixCtrlImage(d, on) {
  const k = normCtrl(d.metadata[CTRL_KEY]);
  d.image.url = ctrlImage(k.kind, on, k.variant);
  d.image.mime = CTRL_IMG.mime;
  d.image.width = CTRL_IMG.width; d.image.height = CTRL_IMG.height;
  d.grid = { ...CTRL_GRID, offset: { ...CTRL_GRID.offset } };
}
export async function setCtrlVariant(ids, variant) {
  const gs = await getGroups();
  await OBR.scene.items.updateItems(ids, (ds) => {
    for (const d of ds) {
      const k = normCtrl(d.metadata[CTRL_KEY]);
      d.metadata[CTRL_KEY] = { ...d.metadata[CTRL_KEY], variant };
      if (k.made && d.image) d.image.url = ctrlImage(k.kind, !!gs[k.group]?.on, variant);
    }
  });
}
export async function newGroup(kind) {
  const gid = newGroupId();
  await editGroups((gs) => {
    const base = kind === "button" ? "Botão" : "Interruptor";
    const n = Object.values(gs).filter((g) => normGroup(g).kind === kind).length + 1;
    gs[gid] = { name: `${base} ${n}`, kind, on: false };
  });
  return gid;
}
// Transforma itens existentes em interruptor/botão (grupo novo, a menos que se passe um).
export async function linkCtrl(ids, kind, gid) {
  gid = gid || (await newGroup(kind));
  await OBR.scene.items.updateItems(ids, (ds) => { for (const d of ds) d.metadata[CTRL_KEY] = { kind, group: gid, made: false }; });
  return gid;
}
// Cria um pequeno item top-down (imagem da extensão) no centro da tela, já com grupo novo.
export async function createCtrl(kind, variant = "1") {
  const gid = await newGroup(kind);
  const [w, h] = await Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight()]);
  const c = await OBR.viewport.inverseTransformPoint({ x: w / 2, y: h / 2 });
  const dpi = await OBR.scene.grid.getDpi();
  const pos = await OBR.scene.grid.snapPosition(c, 1, false, true).catch(() => c);
  const label = CTRL_VARIANTS[kind].find(([v]) => v === variant)?.[1] || (kind === "button" ? "Botão" : "Interruptor");
  const item = buildImage({ url: ctrlImage(kind, false, variant), ...CTRL_IMG }, CTRL_GRID)
    .name(label).position(pos).layer("PROP")
    .metadata({ [CTRL_KEY]: { kind, group: gid, made: true, variant } }).build();
  await OBR.scene.items.addItems([item]);
  await OBR.player.select([item.id]);
  return { id: item.id, gid, dpi };
}

async function askGM(payload) {
  listenReplies();
  const players = await OBR.party.getPlayers().catch(() => null);
  if (players && !players.some((x) => x.role === "GM")) {
    OBR.notification.show("O mestre precisa estar na sala (com a cena aberta) para portas e interruptores funcionarem.", "WARNING");
    return false;
  }
  const req = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  return new Promise(async (done) => {
    const timer = setTimeout(() => {
      pending.delete(req);
      OBR.notification.show("O mestre não respondeu. Ele precisa estar com a cena aberta e a extensão Névoa & Portas atualizada (Ctrl+F5).", "WARNING");
      done(false);
    }, 4000);
    pending.set(req, { done, timer });
    try {
      await OBR.broadcast.sendMessage(CHANNEL, { ...payload, req, player: await OBR.player.getId() }, { destination: "REMOTE" });
    } catch (e) {
      console.error("[Névoa] pedido ao mestre", e);
      clearTimeout(timer); pending.delete(req); done(false);
    }
  });
}

// ---------------------------------------------------------------- shader da luz
// A sombra das paredes é calculada NO shader, a partir da posição real do brilho na tela (matriz
// "model" que o Owlbear passa). Como o brilho está preso ao token, ele anda e gira junto com a
// ferramenta Mover padrão, e a sombra acompanha na hora, sem esperar soltar o token.
// Paredes próximas vão em uniforms float3 (2 segmentos a cada 3 vetores). A animação (tremida,
// pulso, falha) também é feita no shader com o relógio "time": nada é reenviado enquanto a luz anima.
export const NSEG = 64;                 // segmentos de parede por luz
const NV3 = (NSEG / 2) * 3;
const segDecl = Array.from({ length: NV3 }, (_, i) => `uniform float3 w${i};`).join("\n");
let segCalls = "";
for (let j = 0; j < NSEG / 2; j++) {
  const a = `w${j * 3}`, b = `w${j * 3 + 1}`, c = `w${j * 3 + 2}`;
  segCalls += `  if (nseg > ${j * 2}.5) { vis *= hitSeg(C, P, float2(${a}.x, ${a}.y), float2(${a}.z, ${b}.x)); }\n`;
  segCalls += `  if (nseg > ${j * 2 + 1}.5) { vis *= hitSeg(C, P, float2(${b}.y, ${b}.z), float2(${c}.x, ${c}.y)); }\n`;
}

// Tokens que fazem sombra no brilho (até NTOK por luz), cada um com o CONTORNO do desenho (PNG): até NTP pontos
// de um polígono convexo tirado da transparência da imagem. A sombra sai com o formato do token, não um círculo.
export const NTOK = 8, NTP = 8;
const tokDecl = Array.from({ length: NTOK }, (_, i) =>
  Array.from({ length: NTP }, (_, j) => `uniform float2 tp${i}_${j};`).join("\n")).join("\n");
const tokCalls = Array.from({ length: NTOK }, (_, i) =>
  `  if (ntk > ${i}.5) { vis *= tokVis(C, P, ${Array.from({ length: NTP }, (_, j) => `tp${i}_${j}`).join(", ")}); }`).join("\n");
// list: [{ x, y, r, pts: [{x,y}...] }] (pts em volta do token, no mapa). Sem pts: octógono do raio r.
export function tokUniforms(list) {
  const out = [{ name: "ntk", value: Math.min(NTOK, list.length) }];
  for (let i = 0; i < NTOK; i++) {
    const t = list[i];
    let pts = t?.pts?.length >= 3 ? t.pts.slice(0, NTP) : t ? Array.from({ length: NTP }, (_, j) => ({ x: t.x + t.r * Math.cos((j / NTP) * Math.PI * 2), y: t.y + t.r * Math.sin((j / NTP) * Math.PI * 2) })) : [];
    while (pts.length && pts.length < NTP) pts = pts.concat([pts[pts.length - 1]]);   // repete o último (aresta nula)
    for (let j = 0; j < NTP; j++) out.push({ name: `tp${i}_${j}`, value: pts[j] ? { x: pts[j].x, y: pts[j].y } : { x: 0, y: 0 } });
  }
  return out;
}
export const SKSL_LIGHT = `
uniform float2 size;
uniform float time;
uniform float3 color;
uniform float intensity;
uniform float coneHalf;
uniform float dir;
uniform float anim;
uniform float speed;
uniform float seed;
uniform float nseg;
uniform float2 org;
uniform float rot;
${segDecl}
uniform float ntk;
${tokDecl}

float hash1(float n) { return fract(sin(n) * 43758.5453123); }
float noise1(float x) { float i = floor(x); float f = x - i; f = f * f * (3.0 - 2.0 * f); return mix(hash1(i), hash1(i + 1.0), f); }

float lightK(float T) {
  if (anim < 0.5) return 1.0;
  if (anim < 1.5) return 0.6 + 0.4 * (noise1(T * speed * 8.0 + seed) * 0.65 + noise1(T * speed * 21.0 + seed * 1.3) * 0.35);
  if (anim < 2.5) return 0.72 + 0.28 * sin(T * speed * 3.14159265 + seed);
  float slot = floor(T * 7.0);
  float burst = floor(T / 2.2);
  float inBurst = step(hash1(burst * 7.13 + seed), min(0.9, 0.14 * max(0.2, speed)));
  if (inBurst > 0.5 && hash1(slot * 3.7 + seed * 1.9) < 0.55) return 0.06;
  return 0.85 + 0.15 * noise1(T * 3.0 + seed);
}

// 1 se o segmento C->P cruza a aresta A-B (u no intervalo [0,1) para um vértice não contar duas vezes).
float crossE(float2 C, float2 P, float2 A, float2 B) {
  float2 d = P - C;
  float2 e = B - A;
  float den = d.x * e.y - d.y * e.x;
  if (abs(den) < 1e-6) return 0.0;
  float2 q = A - C;
  float t = (q.x * e.y - q.y * e.x) / den;
  float u = (q.x * d.y - q.y * d.x) / den;
  return (t > 0.0 && t < 1.0 && u >= 0.0 && u < 1.0) ? 1.0 : 0.0;
}
// Token (polígono convexo) entre a luz C e o ponto P. O raio de luz até P cruza o contorno:
// 0 vezes = livre; 1 vez = P está DENTRO do token (o próprio token fica aceso); 2 vezes = P está atrás (sombra).
float tokVis(float2 C, float2 P, float2 a, float2 b, float2 c, float2 d, float2 e, float2 f, float2 g, float2 h) {
  float n = crossE(C, P, a, b) + crossE(C, P, b, c) + crossE(C, P, c, d) + crossE(C, P, d, e)
          + crossE(C, P, e, f) + crossE(C, P, f, g) + crossE(C, P, g, h) + crossE(C, P, h, a);
  return n > 1.5 ? 0.0 : 1.0;
}
// 0 se o segmento C->P cruza a parede A-B (sombra), 1 se não.
float hitSeg(float2 C, float2 P, float2 A, float2 B) {
  float2 d = P - C;
  float2 e = B - A;
  float den = d.x * e.y - d.y * e.x;
  if (abs(den) < 1e-6) return 1.0;
  float2 q = A - C;
  float t = (q.x * e.y - q.y * e.x) / den;
  float u = (q.x * d.y - q.y * d.x) / den;
  return (t > 0.0005 && t < 0.9995 && u >= 0.0 && u <= 1.0) ? 0.0 : 1.0;
}

// Ponto do brilho (coordenada local) -> mapa, pelo centro da luz (org) e giro (rot) que a extensão manda.
// Testado no Skia (o motor do Owlbear) com as paredes reais da sala. A matriz "model" do Owlbear não é usada:
// na sala real ela deslocava as sombras.
float2 viaOrg(float2 c) {
  float2 l = c - size * 0.5;
  float cs = cos(rot), sn = sin(rot);
  return org + float2(l.x * cs - l.y * sn, l.x * sn + l.y * cs);
}
half4 main(float2 coord) {
  float2 p = (coord / size - 0.5) * 2.0;
  float d = length(p);
  if (d >= 1.0) return half4(0.0);
  float cone = 1.0;
  if (coneHalf > 0.0) {
    float ang = atan(p.y, p.x) - dir;
    ang = atan(sin(ang), cos(ang));
    cone = 1.0 - smoothstep(coneHalf * 0.75, coneHalf, abs(ang));
    if (cone <= 0.0) return half4(0.0);
  }
  float glow = pow(1.0 - d, 1.6) * cone;
  if (glow <= 0.002) return half4(0.0);
  float2 C = viaOrg(size * 0.5);
  float2 P = viaOrg(coord);
  float vis = 1.0;
${segCalls}
${tokCalls}
  float al = clamp(glow * vis * intensity * lightK(time), 0.0, 1.0);
  return half4(half3(color * al), half(al));
}
`;

// Uniforms dos segmentos: lista [{ax,ay,bx,by}] (até NSEG) -> float3 w0..w(NV3-1).
export function segUniforms(segs) {
  // Cada par de paredes ocupa 3 vetores (9 números): parede 2j nos números 9j..9j+3, parede 2j+1 em 9j+4..9j+7
  // e o 9º sobra. ANTES ia tudo colado (4 por parede) e, da 3ª parede em diante, o shader lia tudo deslocado:
  // paredes "fantasmas" em lugares aleatórios e as de verdade sumiam (a cor vazava pela parede).
  const f = new Array(NV3 * 3).fill(0);
  segs.slice(0, NSEG).forEach((s, k) => {
    const o = Math.floor(k / 2) * 9 + (k % 2) * 4;
    f[o] = s.ax; f[o + 1] = s.ay; f[o + 2] = s.bx; f[o + 3] = s.by;
  });
  const out = [{ name: "nseg", value: Math.min(NSEG, segs.length) }];
  for (let i = 0; i < NV3; i++) out.push({ name: `w${i}`, value: { x: f[i * 3], y: f[i * 3 + 1], z: f[i * 3 + 2] } });
  return out;
}
export const ANIM_CODE = { fixed: 0, flicker: 1, pulse: 2, faulty: 3 };
