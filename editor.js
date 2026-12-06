// Editor dinâmico do que está selecionado: muda sozinho conforme a seleção e grava em tempo real.
// Usado no menu do botão direito (menu.html) e na aba "Objeto" do painel (popover.html).
import {
  OBR, DOOR_KEY, SRC_KEY, SETTINGS_KEY, ALL, isFogWall, getScale, DEFAULT_SCALE, presetInUnits,
  normSrc, normDoor, normSettings, SRC_DEFAULTS, LIGHT_PRESETS, FLASH_PRESETS, getPath, setPath,
  SEL_DOOR, DOORS_KEY, editDoors,
  GROUPS_KEY, CTRL_KEY, CTRL_KINDS, normCtrl, normGroup, editGroups, toggleGroup, newGroup, linkCtrl,
  CTRL_VARIANTS, ctrlImage, setCtrlVariant,
} from "./shared.js?v=295";

const isSrc = (i) => i.metadata[SRC_KEY] !== undefined;
const isCtrl = (i) => i.metadata[CTRL_KEY] !== undefined;
// <option>s dos grupos de um tipo (interruptor/botão)
const groupOpts = (groups, kind, none) => [["", none], ...Object.entries(groups).filter(([, g]) => normGroup(g).kind === kind)
  .map(([id, g]) => [id, `${normGroup(g).on ? "🟢" : "⚫"} ${normGroup(g).name || "(sem nome)"}`])];
const isDoor = () => false;   // portas não são mais itens (ficam nos dados da cena)
const isWall = isFogWall;   // parede = forma da névoa do Owlbear
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ------------------------------------------------------------------ HTML das seções
const num = (attr, path, label, min, max, step) =>
  `<label class="f"><span>${label}</span><input type="number" ${attr}="${path}" min="${min}" max="${max}" step="${step}"></label>`;
const rng = (attr, path, label, min, max, step) =>
  `<label class="f"><span>${label}</span><input type="range" ${attr}="${path}" min="${min}" max="${max}" step="${step}"></label>`;
const chk = (attr, path, label) => `<label class="f"><span>${label}</span><input type="checkbox" ${attr}="${path}"></label>`;
// Cor com seletor RGB: amostra (seletor do sistema) + código hex + 3 barras R, G, B.
// O campo hex é o que guarda o valor (data-src/data-door); as barras e a amostra o atualizam.
const col = (attr, path, label) => `
  <div class="rgb">
    <div class="top"><span>${label}</span><span class="swatch"><input type="color" class="pick" tabindex="-1">
      <input type="text" class="hex" ${attr}="${path}" maxlength="7" spellcheck="false" placeholder="#rrggbb"></span></div>
    ${["R", "G", "B"].map((c, i) => `<label class="ch"><span>${c}</span><input type="range" class="cr" data-ch="${i}" min="0" max="255" step="1"><input type="number" class="cn" data-ch="${i}" min="0" max="255" step="1"></label>`).join("")}
  </div>`;
const hexToRgb = (h) => { const v = parseInt(String(h || "").replace("#", ""), 16); return Number.isFinite(v) && /^#?[0-9a-f]{6}$/i.test(h || "") ? [(v >> 16) & 255, (v >> 8) & 255, v & 255] : null; };
const rgbToHex = (c) => "#" + c.map((x) => Math.max(0, Math.min(255, Math.round(x) || 0)).toString(16).padStart(2, "0")).join("");
// Liga as barras/amostra de cada seletor ao campo hex (que dispara a gravação normal).
function wireRgb(root) {
  for (const box of root.querySelectorAll(".rgb")) {
    const hex = box.querySelector(".hex"), pick = box.querySelector(".pick");
    const sync = () => {
      const c = hexToRgb(hex.value);
      if (!c) return;
      pick.value = hex.value.toLowerCase();
      for (const el of box.querySelectorAll("[data-ch]")) if (el !== document.activeElement) el.value = c[+el.dataset.ch];
    };
    const set = (v) => { hex.value = v; sync(); hex.dispatchEvent(new Event("input")); };
    pick.oninput = () => set(pick.value);
    for (const el of box.querySelectorAll("[data-ch]")) el.oninput = () => {
      const c = hexToRgb(hex.value) || [0, 0, 0];
      c[+el.dataset.ch] = Number(el.value);
      set(rgbToHex(c));
    };
    hex.addEventListener("input", sync);
    box._sync = sync;
  }
}
const syncRgb = (root) => { for (const box of root.querySelectorAll(".rgb")) box._sync?.(); };
const sel = (attr, path, label, opts) =>
  `<label class="f"><span>${label}</span><select ${attr}="${path}">${opts.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label>`;

const ANIMS = [["fixed", "Fixa"], ["flicker", "Tremida (fogo)"], ["pulse", "Pulsante"], ["faulty", "Falhando (pisca e apaga)"], ["blink", "Piscar (timer)"]];
// Piscar (timer): segundos acesa e apagada — só aparece quando a animação é "Piscar".
const blinkBox = (attr, k) => `<div class="blinkbox" data-blink="${k}">
    ${num(attr, `${k}.onS`, "Piscar: acesa por (s)", 0.1, "", 0.1)}
    ${num(attr, `${k}.offS`, "Piscar: apagada por (s)", 0.1, "", 0.1)}
  </div>`;
// Chave liga/desliga grande (checkbox com cara de interruptor).
const sw = (attr, path, label) => `<label class="f big"><span>${label}</span><input type="checkbox" class="sw" ${attr}="${path}"></label>`;
// Barra + número lado a lado, gravando no mesmo campo (a barra para ajuste rápido, o número para valor exato).
const pair = (attr, path, label, min, max, step, rmax) => `
  <label class="f pair"><span>${label}</span><span class="pairbox">
    <input type="range" ${attr}="${path}" min="${min}" max="${rmax ?? max}" step="${step}">
    <input type="number" ${attr}="${path}" min="${min}" max="${max}" step="${step}"></span></label>`;
// "Mais opções": guarda se está aberto entre uma remontagem e outra.
const more = (key, label, inner) => `<details class="more" data-more="${key}"><summary>${label}</summary>${inner}</details>`;

// Presets em botões (emoji + nome), para quem não quer mexer em números.
const LIGHT_CHIPS = [["tocha", "🔥", "Tocha"], ["vela", "🕯️", "Vela"], ["lampiao", "🏮", "Lampião"], ["fogueira", "🪵", "Fogueira"], ["magica", "✨", "Mágica"]];
const FLASH_CHIPS = [["normal", "🔦", "Normal"], ["fraca", "🪫", "Fraca (falhando)"]];
const chips = (cls, list) => `<div class="chips pick">${list.map(([k, e, t]) => `<button type="button" class="chip ${cls}" data-key="${k}">${e} ${t}</button>`).join("")}</div>`;

const SRC_TABS = [["light", "💡 Luz"], ["flash", "🔦 Lanterna"], ["owners", "🧍 Jogadores"]];

// Distâncias na unidade da cena (m, ft…), como o mestre configurou no Owlbear.
function srcHTML(scale, groups) {
  const S = "data-src";
  const u = scale.unit || "";
  const st = scale.multiplier >= 5 ? 1 : 0.5;
  const rmax = Math.round(30 * (scale.multiplier || 1));   // barra: até 30 células (o número aceita mais)
  return `
  <div class="tabs">${SRC_TABS.map(([k, t]) => `<button data-tab="${k}">${t}<i class="dot"></i></button>`).join("")}</div>
  <div class="pane" data-pane="owners">
    <p class="muted">Quem enxerga por este token (e abre portas perto dele). Quem criou ou move o token já conta como dono.
      Sem ninguém marcado, é uma luz do mapa.</p>
    <div class="owners"></div>
    ${pair(S, "vision.radius", `👁️ Enxerga no escuro até (${u}) · 0 = não`, 0, 9999, st, rmax)}
    <div class="card inner">
      ${sw(S, "vision.cone", "🔺 Só enxerga à frente (cone)")}
      <div class="conebox">
        ${pair(S, "vision.angle", "Abertura do cone (°)", 10, 359, 5)}
        <p class="muted">Atrás e dos lados fica escuro. Gire o token para olhar em volta.</p>
      </div>
    </div>
  </div>
  <div class="pane" data-pane="light">
    ${sw(S, "light.on", "Luz acesa")}
    ${chips("lpre", LIGHT_CHIPS)}
    ${pair(S, "light.radius", `Alcance (${u})`, 0, 9999, st, rmax)}
    ${more("light", "Mais opções (cor, brilho, animação, interruptor)", `
      ${col(S, "light.color", "Cor")}
      ${rng(S, "light.intensity", "Intensidade do brilho", 0, 1, 0.05)}
      ${sel(S, "light.anim", "Animação", ANIMS)}
      ${blinkBox(S, "light")}
      ${rng(S, "light.speed", "Velocidade", 0.2, 3, 0.1)}
      ${sel(S, "group", "Interruptor (grupo)", groupOpts(groups, "switch", "— nenhum —"))}`)}
  </div>
  <div class="pane" data-pane="flash">
    ${sw(S, "flash.on", "Lanterna ligada")}
    ${chips("fpre", FLASH_CHIPS)}
    ${pair(S, "flash.radius", `Alcance (${u})`, 0, 9999, st, rmax)}
    ${pair(S, "flash.angle", "Abertura (°)", 10, 180, 5)}
    ${sel(S, "flash.pos", "Segurada", [["center", "No centro"], ["left", "Mão esquerda"], ["right", "Mão direita"]])}
    ${more("flash", "Mais opções (cor, brilho, animação)", `
      ${col(S, "flash.color", "Cor")}
      ${rng(S, "flash.intensity", "Intensidade do brilho", 0, 1, 0.05)}
      ${sel(S, "flash.anim", "Animação", ANIMS)}
      ${blinkBox(S, "flash")}
      ${rng(S, "flash.speed", "Frequência das falhas / velocidade", 0.2, 3, 0.1)}`)}
    <p class="muted">Aponta para a frente do token (topo da imagem). Gire o token para mirar.</p>
  </div>
  <div class="btns one"><button class="act ghost" data-act="rmSrc">Remover luz deste objeto</button></div>`;
}

const DOOR_STYLES_UI = [["swing", "🚪", "Gira"], ["double", "🚪🚪", "Dupla"], ["slide", "↔️", "Desliza"], ["vanish", "✨", "Some"]];
const STYLE_HINT = {
  swing: "Abre girando. Jogadores empurram com a mão (Apontar) ou clicam.",
  double: "Duas folhas que abrem juntas. Empurre qualquer uma.",
  slide: "Corre para dentro da parede. Arraste com a mão para o lado.",
  vanish: "Some quando abre e reaparece quando fecha. Só com clique.",
};
function doorHTML(groups) {
  const D = "data-door";
  return `
  <div class="title">🚪 Porta</div>
  <div class="btns"><button class="act primary" data-act="toggleDoor"></button><button class="act" data-act="lockDoor"></button></div>
  <h3>Estilo</h3>
  <div class="seg" data-seg="style">${DOOR_STYLES_UI.map(([v, e, t]) => `<button type="button" data-val="${v}"><b>${e}</b>${t}</button>`).join("")}</div>
  <p class="muted stylehint"></p>
  ${col(D, "color", "Cor (vazio = padrão)")}
  ${more("door", "Mais opções (botão, lado, ângulo, tempo)", `
    ${sel(D, "group", "Abre só pelo botão", groupOpts(groups, "button", "— não: abre com a mão —"))}
    <div data-show="swing double">${sel(D, "side", "Abre para", [["both", "Os dois lados"], ["in", "Dentro"], ["out", "Fora"]])}</div>
    <div data-show="swing double slide">${sel(D, "hinge", "Dobradiça / lado", [["a", "Início"], ["b", "Fim"]])}</div>
    <div data-show="swing double">${num(D, "angle", "Ângulo de abertura (°)", 10, 180, 5)}</div>
    ${num(D, "dur", "Duração da animação (s)", 0.1, "", 0.1)}
    <p class="muted">O contorno tracejado laranja no mapa mostra para onde ela abre.</p>`)}
  <div class="btns"><button class="act ghost" data-act="rmDoor">🗑️ Apagar porta</button><button class="act ghost" data-act="unselDoor">Fechar</button></div>`;
}

function wallHTML() {
  return `
  <p class="muted">Forma da névoa do Owlbear: as bordas dela são paredes e fazem sombra na luz.
  Para pôr uma porta, use 🚪 Criar porta e clique sobre a borda.</p>`;
}

// Objeto comum: o que ele vai ser (luz, lanterna, visão, interruptor, botão).
function plainHTML() {
  return `
  <p class="lead">O que este objeto vai ser?</p>
  <h3>Luz</h3>
  <div class="tiles t3">${LIGHT_CHIPS.map(([k, e, t]) => `<button class="tile act" data-act="lp:${k}"><b>${e}</b><span>${t}</span></button>`).join("")}
    <button class="tile act" data-act="mkFlash"><b>🔦</b><span>Lanterna</span></button></div>
  <h3>Personagem</h3>
  <div class="tiles t1"><button class="tile act wide" data-act="mkVision"><b>👁️</b><span>Visão no escuro (sem luz)</span></button></div>
  <h3>Controle</h3>
  <div class="tiles t2"><button class="tile act" data-act="mkSwitch"><b>🔌</b><span>Interruptor de luz</span></button>
    <button class="tile act" data-act="mkButton"><b>🔘</b><span>Botão de porta</span></button></div>`;
}

// Grade de aparências (interruptor/botão): cada opção mostra a imagem; data-variant diz qual é.
export function variantGrid(kind, current) {
  return `<div class="vgrid">${CTRL_VARIANTS[kind].map(([v, name]) => `
    <button type="button" class="vopt${v === current ? " on" : ""}" data-variant="${v}" title="${esc(name)}">
      <img src="${ctrlImage(kind, false, v)}" alt=""><span>${esc(name)}</span></button>`).join("")}</div>`;
}

// Interruptor / botão: grupo, nome, ligar/desligar, quantos estão ligados a ele.
function ctrlHTML(c, groups) {
  const g = c.group && groups[c.group] ? normGroup(groups[c.group]) : null;
  return `
  <div class="ctrlbox">
    <h3>${CTRL_KINDS[c.kind]}</h3>
    ${c.made ? `<div class="f"><span>Aparência</span></div>${variantGrid(c.kind, c.variant)}` : ""}
    <label class="f"><span>Grupo</span><select class="ctrlGroup">
      ${groupOpts(groups, c.kind, "— nenhum —").map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join("")}
      <option value="__new">＋ Novo grupo</option></select></label>
    ${g ? `<label class="f"><span>Nome do grupo</span><input type="text" class="groupName" maxlength="40" value="${esc(g.name)}"></label>
    <div class="btns"><button class="act primary" data-act="toggleGroup">${g.on ? (c.kind === "button" ? "Fechar portas" : "Desligar") : (c.kind === "button" ? "Abrir portas" : "Ligar")}</button>
      <button class="act" data-act="rmCtrl">Deixar de ser ${c.kind === "button" ? "botão" : "interruptor"}</button></div>
    <p class="muted linked"></p>` : `<div class="btns one"><button class="act" data-act="rmCtrl">Deixar de ser ${c.kind === "button" ? "botão" : "interruptor"}</button></div>`}
    <p class="muted">Ligar ${c.kind === "button" ? "portas" : "lâmpadas"}: ferramenta Névoa &amp; Portas › 🔗 Linkar, clique neste ${c.kind === "button" ? "botão" : "interruptor"}
      e depois em cada ${c.kind === "button" ? "porta" : "lâmpada"}. Ou escolha o grupo na ${c.kind === "button" ? "porta (Ctrl+clique)" : "aba 💡 Luz da lâmpada"}.
      Jogadores acionam clicando com Apontar (perto do personagem) ou pelo botão direito › Acionar.</p>
  </div>`;
}

// ------------------------------------------------------------------ editor
export function mountEditor(root, { embed = false } = {}) {
  let items = [];
  let shapeKey = "";
  let players = [];
  let tab = "light";
  let role = "PLAYER";
  let scale = DEFAULT_SCALE;
  const ns = (m) => normSrc(m, scale);
  // porta selecionada (Ctrl+clique na ferramenta): só no painel, não no menu de um item
  let doorMap = {};
  let groups = {};
  let lastNames = "";
  const openMore = new Set();   // "Mais opções" abertos
  const readSel = () => { try { return localStorage.getItem(SEL_DOOR) || null; } catch { return null; } };
  let doorId = embed ? null : readSel();
  const curDoor = () => (doorId && doorMap[doorId] ? normDoor(doorMap[doorId]) : null);
  const selectDoor = (id) => {
    doorId = id;
    try { if (id) localStorage.setItem(SEL_DOOR, id); else localStorage.removeItem(SEL_DOOR); } catch {}
    OBR.broadcast.sendMessage(SEL_DOOR, { id }, { destination: "LOCAL" }).catch(() => {});
  };

  // fila de gravação (agrupa mudanças rápidas, ~80 ms)
  let queue = [], writing = false, wtimer = null, lastWrite = 0, lastEdit = 0;
  const editing = () => writing || queue.length > 0 || wtimer !== null || Date.now() - lastEdit < 500;
  function queueWrite(kind, patch) {
    const ids = kind === "door" ? (curDoor() ? [doorId] : []) : items.filter(isSrc).map((i) => i.id);
    if (!ids.length) return;
    lastEdit = Date.now();
    const key = kind + ":" + ids.join(",");
    const last = queue[queue.length - 1];
    if (last && last.key === key) Object.assign(last.patch, patch);
    else queue.push({ key, kind, ids, patch: { ...patch } });
    if (wtimer === null && !writing) wtimer = setTimeout(flush, Math.max(0, lastWrite + 80 - Date.now()));
  }
  async function flush() {
    wtimer = null;
    if (writing || !queue.length) return;
    const batch = queue; queue = [];
    writing = true; lastWrite = Date.now();
    try {
      for (const { kind, ids, patch } of batch) {
        if (kind === "door") {
          await editDoors((ds) => {
            for (const id of ids) {
              if (!ds[id]) continue;
              let v = normDoor(ds[id]);
              for (const [p, val] of Object.entries(patch)) v = setPath(v, p, val);
              delete v.open;
              ds[id] = v;
            }
          });
          continue;
        }
        const KEY = SRC_KEY;
        await OBR.scene.items.updateItems(ids, (ds) => {
          for (const d of ds) {
            if (d.metadata[KEY] === undefined) continue;
            let v = kind === "src" ? ns(d.metadata[KEY]) : normDoor(d.metadata[KEY]);
            for (const [p, val] of Object.entries(patch)) v = setPath(v, p, val);
            d.metadata[KEY] = v;
          }
        });
      }
    } catch (e) { console.error("[Névoa] gravar", e); }
    finally { writing = false; lastWrite = Date.now(); if (queue.length) wtimer = setTimeout(flush, 80); }
  }

  const readField = (el, clamp) => {
    if (el.type === "checkbox") return el.checked;
    if (el.type === "number" || el.type === "range") {
      if (el.value === "") return null;
      let v = Number(el.value);
      if (!Number.isFinite(v)) return null;
      const min = el.min !== "" ? Number(el.min) : -Infinity, max = el.max !== "" ? Number(el.max) : Infinity;
      if (v < min || v > max) { if (!clamp) return null; v = Math.min(max, Math.max(min, v)); }
      return v;
    }
    return el.value;
  };
  const fill = (attr, obj, keepActive) => {
    for (const el of root.querySelectorAll(`[${attr}]`)) {
      if (keepActive && el === document.activeElement) continue;
      const v = getPath(obj, el.getAttribute(attr));
      if (el.type === "checkbox") el.checked = !!v; else el.value = v ?? "";
    }
    syncRgb(root);
  };
  const bind = (attr, kind) => {
    for (const el of root.querySelectorAll(`[${attr}]`)) {
      const path = el.getAttribute(attr);
      el.addEventListener("input", () => {
        const v = readField(el, false);
        if (v === null) return;
        if (el.classList.contains("hex") && !(v === "" && kind === "door") && !hexToRgb(v)) return;   // cor incompleta: espera
        queueWrite(kind, { [path]: v });
      });
      if (el.type === "number") el.addEventListener("change", () => {
        const v = readField(el, true);
        if (v === null) return fillValues(false);
        el.value = v;
        queueWrite(kind, { [path]: v });
      });
    }
  };

  function header(srcs, doors, walls, plain) {
    if (!items.length) return `<div class="empty">
      <b>👆 Nada selecionado</b>
      <p>Clique num <b>token ou objeto</b> no mapa para dar luz, lanterna ou visão.</p>
      <p>Para editar uma <b>porta</b>: ferramenta Névoa &amp; Portas, <b>Ctrl+clique</b> na porta.</p></div>`;
    if (items.length === 1) {
      const it = items[0];
      const what = isCtrl(it) ? CTRL_KINDS[normCtrl(it.metadata[CTRL_KEY]).kind] : isDoor(it) ? "🚪 Porta" : isWall(it) ? "🧱 Parede (névoa)" : isSrc(it) ? "💡 Luz" : "Objeto";
      return `<div class="title">${what} <small>${esc(it.name || "")}</small></div>`;
    }
    const parts = [[srcs, "luz(es)"], [doors, "porta(s)"], [walls, "parede(s)"], [plain, "comum(ns)"]]
      .filter(([a]) => a.length).map(([a, t]) => `${a.length} ${t}`).join(" · ");
    return `<div class="title">${items.length} objetos <small>${parts}</small></div>`;
  }

  // Remonta o HTML só quando muda o TIPO do que está selecionado; senão apenas atualiza os valores.
  function build() {
    const srcs = items.filter(isSrc), doors = items.filter(isDoor), walls = items.filter(isWall);
    const plain = items.filter((i) => !isSrc(i) && !isDoor(i) && !isWall(i) && !isCtrl(i));
    const ctrl = items.length === 1 && isCtrl(items[0]) ? normCtrl(items[0].metadata[CTRL_KEY]) : null;
    let html = header(srcs, doors, walls, plain);
    if (role !== "GM") html = '<div class="muted">Só o mestre configura objetos.</div>';
    else if (curDoor() && !items.length) html = doorHTML(groups);   // token/objeto selecionado tem prioridade
    else if (items.length) {
      if (ctrl) html += ctrlHTML(ctrl, groups);
      if (srcs.length) html += srcHTML(scale, groups);
      else if (doors.length && doors.length === items.length) html += doorHTML(groups);
      else if (walls.length && walls.length === items.length) html += wallHTML();
      if (plain.length) html += plainHTML(plain);
    }
    root.innerHTML = html;
    const cg = root.querySelector(".ctrlGroup");
    if (cg && ctrl) {
      cg.value = ctrl.group && groups[ctrl.group] ? ctrl.group : "";
      cg.onchange = async () => {
        lastEdit = Date.now();
        const gid = cg.value === "__new" ? await newGroup(ctrl.kind) : cg.value;
        await OBR.scene.items.updateItems([items[0].id], (ds) => { for (const d of ds) d.metadata[CTRL_KEY] = { ...normCtrl(d.metadata[CTRL_KEY]), group: gid }; });
        shapeKey = ""; refresh();
      };
    }
    if (ctrl) for (const b of root.querySelectorAll(".ctrlbox .vopt")) b.onclick = async () => {
      lastEdit = Date.now();
      await setCtrlVariant([items[0].id], b.dataset.variant);
      shapeKey = ""; refresh();
    };
    const gn = root.querySelector(".groupName");
    if (gn && ctrl) {
      let t = null;
      gn.oninput = () => {
        lastEdit = Date.now();
        clearTimeout(t);
        t = setTimeout(() => editGroups((gs) => { if (gs[ctrl.group]) gs[ctrl.group] = { ...normGroup(gs[ctrl.group]), name: gn.value.trim() }; }), 300);
      };
    }
    const lk = root.querySelector(".linked");
    if (lk && ctrl) {
      if (ctrl.kind === "button") {
        const n = Object.values(doorMap).filter((d) => d.group === ctrl.group).length;
        lk.textContent = n ? `${n} porta(s) ligada(s) a este botão.` : "Nenhuma porta ligada ainda.";
      } else {
        OBR.scene.items.getItems((i) => i.metadata[SRC_KEY]?.group === ctrl.group).then((xs) => {
          lk.textContent = xs.length ? `${xs.length} luz(es) ligada(s) a este interruptor.` : "Nenhuma lâmpada ligada ainda.";
        }).catch(() => {});
      }
    }
    bind("data-src", "src");
    bind("data-door", "door");
    for (const b of root.querySelectorAll(".blinkbox")) {   // mostra os tempos do Piscar na hora em que escolhe a animação
      const s = root.querySelector(`[data-src="${b.dataset.blink}.anim"]`);
      if (s) s.addEventListener("change", () => { b.hidden = s.value !== "blink"; });
    }
    wireRgb(root);
    for (const b of root.querySelectorAll("[data-tab]")) b.onclick = () => { tab = b.dataset.tab; showTab(); };
    for (const b of root.querySelectorAll(".act")) b.onclick = () => act(b.dataset.act);
    // presets em botões: aplica na hora e mostra os valores novos
    const applyPreset = (key, p) => {
      if (!p) return;
      const patch = {};
      for (const [k, v] of Object.entries(presetInUnits(p, scale))) patch[`${key}.${k}`] = v;
      queueWrite("src", patch);
      const s = items.find(isSrc);
      if (s) {
        const v = Object.entries(patch).reduce((o, [k, x]) => setPath(o, k, x), ns(s.metadata[SRC_KEY]));
        fill("data-src", v);
        decorate(v, null);
      }
    };
    for (const b of root.querySelectorAll(".chip.lpre")) b.onclick = () => applyPreset("light", LIGHT_PRESETS[b.dataset.key]);
    for (const b of root.querySelectorAll(".chip.fpre")) b.onclick = () => applyPreset("flash", FLASH_PRESETS[b.dataset.key]);
    // barra + número: um acompanha o outro enquanto arrasta/digita
    for (const box of root.querySelectorAll(".pairbox")) {
      const [r, n] = box.querySelectorAll("input");
      r.addEventListener("input", () => { n.value = r.value; });
      n.addEventListener("input", () => { if (n.value !== "") r.value = n.value; });
    }
    // "Mais opções" lembra se estava aberto
    for (const d of root.querySelectorAll("details.more")) {
      d.open = openMore.has(d.dataset.more);
      d.addEventListener("toggle", () => { if (d.open) openMore.add(d.dataset.more); else openMore.delete(d.dataset.more); });
    }
    // estilo da porta em botões
    for (const b of root.querySelectorAll(".seg[data-seg] button")) b.onclick = () => {
      const k = b.parentElement.dataset.seg;
      queueWrite("door", { [k]: b.dataset.val });
      const c = curDoor();
      if (c) decorate(null, { ...c, [k]: b.dataset.val });
    };
    // cone: a abertura só aparece com o cone ligado
    const coneCb = root.querySelector('[data-src="vision.cone"]');
    if (coneCb) coneCb.addEventListener("change", () => { const cb = root.querySelector(".conebox"); if (cb) cb.hidden = !coneCb.checked; });
    // luz/lanterna ligada: bolinha na aba na hora
    for (const k of ["light", "flash"]) {
      const cb = root.querySelector(`[data-src="${k}.on"]`);
      if (cb) cb.addEventListener("change", () => root.querySelector(`[data-tab="${k}"]`)?.classList.toggle("lit", cb.checked));
    }
    showTab();
    fillValues(false);
  }

  function showTab() {
    for (const b of root.querySelectorAll("[data-tab]")) b.classList.toggle("on", b.dataset.tab === tab);
    for (const p of root.querySelectorAll("[data-pane]")) p.classList.toggle("on", p.dataset.pane === tab);
  }

  // Partes que dependem do valor: bolinhas nas abas, caixas que só valem para uma opção, estilo da porta.
  function decorate(v, c) {
    if (v) {
      for (const b of root.querySelectorAll(".blinkbox")) b.hidden = v[b.dataset.blink]?.anim !== "blink";
      const cb = root.querySelector(".conebox");
      if (cb) cb.hidden = !v.vision.cone;
      root.querySelector('[data-tab="light"]')?.classList.toggle("lit", !!v.light.on);
      root.querySelector('[data-tab="flash"]')?.classList.toggle("lit", !!v.flash.on);
      root.querySelector('[data-tab="owners"]')?.classList.toggle("lit", v.owners.length > 0 || v.vision.radius > 0);
    }
    if (c) {
      for (const b of root.querySelectorAll('.seg[data-seg="style"] button')) b.classList.toggle("on", b.dataset.val === c.style);
      for (const d of root.querySelectorAll("[data-show]")) d.hidden = !d.dataset.show.split(" ").includes(c.style);
      const h = root.querySelector(".stylehint");
      if (h) h.textContent = STYLE_HINT[c.style] || "";
    }
  }

  function fillValues(keep) {
    const s = items.find(isSrc), c = items.length ? null : curDoor();
    if (s) {
      const v = ns(s.metadata[SRC_KEY]);
      fill("data-src", v, keep);
      renderOwners();
      decorate(v, null);
    }
    if (c) {
      decorate(null, c);
      fill("data-door", c, keep);
      const t = root.querySelector('[data-act="toggleDoor"]'), l = root.querySelector('[data-act="lockDoor"]');
      const gp = c.group && groups[c.group] ? normGroup(groups[c.group]) : null;
      if (t) t.textContent = (gp ? gp.on : c.open) ? "Fechar porta" : "Abrir porta";
      if (l) l.textContent = c.locked ? "🔓 Destrancar" : "🔒 Trancar";
    }
  }

  function renderOwners() {
    const box = root.querySelector(".owners");
    if (!box) return;
    const srcs = items.filter(isSrc);
    const first = ns(srcs[0].metadata[SRC_KEY]);
    const list = new Map([[ALL, "Todos os jogadores"]]);
    for (const p of players) if (p.role !== "GM") list.set(p.id, p.name);
    for (const it of srcs) {
      const s = ns(it.metadata[SRC_KEY]);
      for (const id of s.owners) if (!list.has(id)) list.set(id, `${s.ownerNames[id] || "jogador"} (fora da sala)`);
    }
    box.innerHTML = "";
    for (const [id, name] of list) {
      const row = document.createElement("label");
      row.className = "f";
      const span = document.createElement("span");
      span.textContent = name;
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = first.owners.includes(id);
      cb.onchange = () => setOwner(id, name.replace(/ \(fora da sala\)$/, ""), cb.checked);
      row.append(span, cb);
      box.appendChild(row);
    }
    if (!players.some((p) => p.role !== "GM")) {
      const p = document.createElement("p");
      p.className = "muted";
      p.textContent = "Nenhum jogador conectado agora. Eles aparecem aqui quando entram na sala.";
      box.appendChild(p);
    }
  }

  async function setOwner(id, name, on) {
    lastEdit = Date.now();
    await OBR.scene.items.updateItems(items.filter(isSrc).map((i) => i.id), (ds) => {
      for (const d of ds) {
        const s = ns(d.metadata[SRC_KEY]);
        const owners = s.owners.filter((x) => x !== id);
        if (on) owners.push(id);
        d.metadata[SRC_KEY] = { ...s, owners, ownerNames: { ...s.ownerNames, [id]: name } };
      }
    });
  }

  async function act(a) {
    const ids = (f) => items.filter(f).map((i) => i.id);
    const plain = (i) => !isSrc(i) && !isDoor(i) && !isWall(i) && !isCtrl(i);
    if (a === "mkLight" || a === "mkFlash" || a === "mkVision" || a.startsWith("lp:")) {
      const base = ns({});
      let v;
      if (a === "mkFlash") { tab = "flash"; v = { ...base, flash: { ...base.flash, ...presetInUnits(FLASH_PRESETS.normal, scale) } }; }
      else if (a === "mkVision") {   // enxerga no escuro (ex.: 18 m), sem luz própria
        tab = "owners";
        v = { ...base, vision: { ...base.vision, radius: Math.round(12 * (scale.multiplier || 1) * 100) / 100 } };
      } else {
        tab = "light";
        const k = a.startsWith("lp:") ? a.slice(3) : "tocha";
        v = { ...base, light: { ...base.light, ...presetInUnits(LIGHT_PRESETS[k] || LIGHT_PRESETS.tocha, scale) } };
      }
      await OBR.scene.items.updateItems(ids(plain), (ds) => { for (const d of ds) d.metadata[SRC_KEY] = v; });
    } else if (a === "rmSrc") {
      await OBR.scene.items.updateItems(ids(isSrc), (ds) => { for (const d of ds) delete d.metadata[SRC_KEY]; });
    } else if (a === "mkSwitch" || a === "mkButton") {
      await linkCtrl(ids(plain), a === "mkButton" ? "button" : "switch");
      shapeKey = "";
    } else if (a === "toggleGroup") {
      const c = items[0] && isCtrl(items[0]) ? normCtrl(items[0].metadata[CTRL_KEY]) : null;
      if (c?.group) await toggleGroup(c.group);
      shapeKey = "";
    } else if (a === "rmCtrl") {
      await OBR.scene.items.updateItems(ids(isCtrl), (ds) => { for (const d of ds) delete d.metadata[CTRL_KEY]; });
    } else if (a === "toggleDoor" && curDoor()?.group && groups[curDoor().group]) {
      await toggleGroup(curDoor().group);   // porta de botão: aciona o grupo
    } else if ((a === "toggleDoor" || a === "lockDoor") && curDoor()) {
      const c = curDoor();
      const patch = a === "toggleDoor" ? { p: c.open ? 0 : 1 } : { locked: !c.locked };
      await editDoors((ds) => { if (ds[doorId]) { const v = { ...normDoor(ds[doorId]), ...patch }; delete v.open; ds[doorId] = v; } });
    } else if (a === "rmDoor" && doorId) {
      const id = doorId;
      selectDoor(null);
      await editDoors((ds) => { delete ds[id]; });
    } else if (a === "unselDoor") selectDoor(null);
    await refresh();
  }

  let refreshing = false, again = false;
  async function refresh() {
    if (refreshing) { again = true; return; }
    refreshing = true;
    try {
      const ids = (await OBR.player.getSelection()) || [];
      items = ids.length ? await OBR.scene.items.getItems(ids) : [];
      const md = await OBR.scene.getMetadata();
      doorMap = md[DOORS_KEY] || {};
      groups = md[GROUPS_KEY] || {};
      if (items.length && doorId) selectDoor(null);   // selecionou outra coisa: larga a porta
      // remonta quando muda o tipo do que está selecionado, os grupos (nomes/estado) ou o controle
      // nomes dos grupos: remonta para atualizar as listas, mas nunca enquanto o mestre digita um nome (perderia o foco)
      const typing = document.activeElement?.classList?.contains("groupName");
      const nsig = Object.entries(groups).map(([id, g]) => `${id}:${g.name}`).join(";");
      if (nsig !== lastNames) { lastNames = nsig; if (!typing) shapeKey = ""; }
      const gsig = Object.entries(groups).map(([id, g]) => `${id}:${g.kind}:${g.on ? 1 : 0}`).join(";");
      const key = role + "|" + (curDoor() ? `door:${doorId}` : "") + "|" + gsig + "|" + items.map((i) => `${i.id}:${isSrc(i) ? "s" : ""}${isDoor(i) ? "d" : ""}${isWall(i) ? "w" : ""}${isCtrl(i) ? JSON.stringify(i.metadata[CTRL_KEY]) : ""}`).join(",");
      if (key !== shapeKey) { shapeKey = key; build(); }
      else if (!editing()) fillValues(true);
      else renderOwners();
    } catch (e) { console.error("[Névoa] editor", e); }
    finally { refreshing = false; if (again) { again = false; refresh(); } }
  }

  (async () => {
    role = await OBR.player.getRole();
    players = await OBR.party.getPlayers();
    scale = await getScale();
    await refresh();
    OBR.scene.grid.onChange(async () => { scale = await getScale(); shapeKey = ""; refresh(); });
    OBR.player.onChange((p) => { role = p.role; refresh(); });
    OBR.scene.items.onChange(() => refresh());
    OBR.party.onChange((p) => { players = p; renderOwners(); });
    OBR.scene.onMetadataChange(() => refresh());
    if (!embed) {
      OBR.broadcast.onMessage(SEL_DOOR, (e) => { doorId = e.data?.id || null; refresh(); });
      globalThis.addEventListener?.("storage", (e) => { if (e.key === SEL_DOOR) { doorId = readSel(); refresh(); } });
    }
  })();

  return { refresh };
}

export { isSrc, isDoor, isWall, esc, normSettings, SETTINGS_KEY };
