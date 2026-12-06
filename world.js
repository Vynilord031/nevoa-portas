// Névoa & Portas 3.0 — névoa de guerra e luz próprias, num shader só (sem luzes/paredes nativas do Owlbear).
//
// Um único efeito por computador, na camada POST_PROCESS: ele lê a imagem da cena ("scene") e devolve
// já escurecida, iluminada e com névoa:
//   - o que nenhum personagem do jogador enxerga (linha de visão, cone, olhos fechados) -> cor da névoa;
//   - o que ele enxerga -> a cena multiplicada pela luz (ambiente + lâmpadas + lanternas, cada uma com a cor
//     dela e sombra das paredes, portas e tokens). Luz azul + luz vermelha = roxo de verdade.
// O efeito fica PRESO ao personagem principal (âncora): o Owlbear passa a posição e o giro dele ao vivo
// (uniforms "position" e "rotation"), então visão e lanterna andam junto até arrastando com a ferramenta
// Mover. No modo Exploração só esse item é movido a cada quadro.
//
// Arquivo sem dependências (o teste no Skia lê este arquivo direto).

export const NSW = 64;    // paredes (segmentos)
export const NOCC = 4;    // tokens que tapam visão/luz (contorno de até 8 pontos)
export const NL = 6;      // luzes
export const NVX = 2;     // personagens extras do jogador (além da âncora)
const NV3 = (NSW / 2) * 3;

const segDecl = Array.from({ length: NV3 }, (_, i) => `uniform float3 w${i};`).join("\n");
let segCalls = "";
for (let j = 0; j < NSW / 2; j++) {
  const a = `w${j * 3}`, b = `w${j * 3 + 1}`, c = `w${j * 3 + 2}`;
  segCalls += `  if (v > 0.5 && nseg > ${j * 2}.5) { v *= hitSeg(A, B, float2(${a}.x, ${a}.y), float2(${a}.z, ${b}.x)); }\n`;
  segCalls += `  if (v > 0.5 && nseg > ${j * 2 + 1}.5) { v *= hitSeg(A, B, float2(${b}.y, ${b}.z), float2(${c}.x, ${c}.y)); }\n`;
}
// contorno de cada token: 8 pontos = 16 números em 6 float3 (sobram 2)
const occDecl = Array.from({ length: NOCC }, (_, i) => Array.from({ length: 6 }, (_, k) => `uniform float3 o${i}_${k};`).join("\n")).join("\n");
const comp = ["x", "y", "z"];
const occPt = (i, j) => { const f = (n) => `o${i}_${Math.floor(n / 3)}.${comp[n % 3]}`; return `float2(${f(2 * j)}, ${f(2 * j + 1)})`; };
const occCalls = Array.from({ length: NOCC }, (_, i) =>
  `  if (v > 0.5 && nocc > ${i}.5) { v *= tokVis(A, B, ${Array.from({ length: 8 }, (_, j) => occPt(i, j)).join(", ")}); }`).join("\n");
const lightDecl = Array.from({ length: NL }, (_, i) => ["a", "b", "c", "d"].map((k) => `uniform float3 l${i}${k};`).join("\n")).join("\n");
const vxDecl = Array.from({ length: NVX }, (_, i) => `uniform float3 v${i}a;\nuniform float3 v${i}b;`).join("\n");
// escolhe a luz i (sem vetores de uniforms no Owlbear: uma cadeia de ?: barata)
const pickL = (k) => Array.from({ length: NL }, (_, i) => i).reverse().reduce((acc, i) => (acc ? `(i == ${i} ? l${i}${k} : ${acc})` : `l${i}${k}`), "");
const pickV = (k) => Array.from({ length: NVX }, (_, i) => i).reverse().reduce((acc, i) => (acc ? `(j == ${i} ? v${i}${k} : ${acc})` : `v${i}${k}`), "");
// UM laço: cada volta é um personagem (visão) ou uma luz; a linha de visão (paredes) aparece UMA vez só no
// programa. Antes ela era copiada 9 vezes e o programa ficava enorme (travava a placa de vídeo).
const NQ = 1 + NVX + NL;

export const SKSL_WORLD = `
uniform shader scene;
uniform float2 size;
uniform float2 position;
uniform float rotation;
uniform float3x3 modelView;
uniform float time;
uniform float3 cfg;
uniform float3 cfg2;
uniform float3 fogC;
uniform float3 p0;
uniform float3 p1;
uniform float nvx;
${vxDecl}
uniform float nseg;
${segDecl}
uniform float nocc;
${occDecl}
uniform float nl;
${lightDecl}

float hash1(float n) { return fract(sin(n) * 43758.5453123); }
float noise1(float x) { float i = floor(x); float f = x - i; f = f * f * (3.0 - 2.0 * f); return mix(hash1(i), hash1(i + 1.0), f); }
float lightK(float anim, float speed, float seed) {
  float T = time;
  if (anim < 0.5) return 1.0;
  if (anim < 1.5) return 0.6 + 0.4 * (noise1(T * speed * 8.0 + seed) * 0.65 + noise1(T * speed * 21.0 + seed * 1.3) * 0.35);
  if (anim < 2.5) return 0.72 + 0.28 * sin(T * speed * 3.14159265 + seed);
  float slot = floor(T * 7.0);
  float burst = floor(T / 2.2);
  float inBurst = step(hash1(burst * 7.13 + seed), min(0.9, 0.14 * max(0.2, speed)));
  if (inBurst > 0.5 && hash1(slot * 3.7 + seed * 1.9) < 0.55) return 0.06;
  return 0.85 + 0.15 * noise1(T * 3.0 + seed);
}
// 0 se o caminho A->B cruza a parede P-Q
float hitSeg(float2 A, float2 B, float2 P, float2 Q) {
  float2 d = B - A;
  float2 e = Q - P;
  float den = d.x * e.y - d.y * e.x;
  if (abs(den) < 1e-6) return 1.0;
  float2 q = P - A;
  float t = (q.x * e.y - q.y * e.x) / den;
  float u = (q.x * d.y - q.y * d.x) / den;
  return (t > 0.0005 && t < 0.9995 && u >= 0.0 && u <= 1.0) ? 0.0 : 1.0;
}
float crossE(float2 A, float2 B, float2 P, float2 Q) {
  float2 d = B - A;
  float2 e = Q - P;
  float den = d.x * e.y - d.y * e.x;
  if (abs(den) < 1e-6) return 0.0;
  float2 q = P - A;
  float t = (q.x * e.y - q.y * e.x) / den;
  float u = (q.x * d.y - q.y * d.x) / den;
  return (t > 0.0 && t < 1.0 && u >= 0.0 && u < 1.0) ? 1.0 : 0.0;
}
// token entre A e B: o caminho cruza o contorno 2 vezes = B está atrás dele (bloqueado); 1 vez = B dentro dele
float tokVis(float2 A, float2 B, float2 a, float2 b, float2 c, float2 d, float2 e, float2 f, float2 g, float2 h) {
  float n = crossE(A, B, a, b) + crossE(A, B, b, c) + crossE(A, B, c, d) + crossE(A, B, d, e)
          + crossE(A, B, e, f) + crossE(A, B, f, g) + crossE(A, B, g, h) + crossE(A, B, h, a);
  return n > 1.5 ? 0.0 : 1.0;
}
// linha de visão livre entre A e B (paredes, portas fechadas, tokens)
float los(float2 A, float2 B) {
  float v = 1.0;
${segCalls}
${occCalls}
  return v;
}
// enxergar no escuro: 1 perto, some até o raio
float dark1(float d, float r) { return r > 0.0 ? 1.0 - smoothstep(r * 0.7, r, d) : 0.0; }
// abertura do cone: 1 dentro, 0 fora (hlf = meia abertura; 0 ou >= 3.1 = em volta toda)
float coneF(float2 D, float dir, float hlf, float soft) {
  if (hlf <= 0.0 || hlf >= 3.1) return 1.0;
  float ang = atan(D.y, D.x) - dir;
  ang = atan(sin(ang), cos(ang));
  return 1.0 - smoothstep(hlf - soft, hlf, abs(ang));
}

half4 main(float2 coord) {
  float rd = radians(rotation);
  float cs = cos(rd), sn = sin(rd);
  float2 W = position + float2(coord.x * cs - coord.y * sn, coord.x * sn + coord.y * cs);
  float2 hc = size * 0.5;
  float2 Vc = position + float2(hc.x * cs - hc.y * sn, hc.x * sn + hc.y * cs);
  float fwd = rd - 1.5707963 + cfg2.y;
  half4 sc = scene.eval((float3(coord, 1.0) * modelView).xy);
  float mode = cfg.x, dark = cfg.y, amb = cfg.z;
  float see = mode > 0.5 ? 0.0 : 1.0;
  float dv = 0.0;
  float3 L = float3(0.0);
  float3 fog = fogC;
  for (int k = 0; k < ${NQ}; k++) {
    // ---- escolhe a fonte desta volta: S (de onde se olha) e o peso "pre" antes das paredes
    float2 S = float2(0.0);
    float pre = 0.0;
    float rv = 0.0;
    float dl = 0.0;
    float isL = 0.0;
    float3 col = float3(0.0);
    if (k < ${1 + NVX}) {
      if (mode < 0.5) { continue; }
      float hlf = 0.0; float rt = 0.0; float f = 0.0;
      if (k == 0) {
        if (cfg2.x < 0.5) { continue; }
        S = Vc; f = fwd; hlf = p0.x; rt = p0.z; rv = p0.y;
        // olhos fechados: só o próprio token
        if (p1.x > 0.5) { if (length(W - Vc) < rt) { see = 1.0; } continue; }
      } else {
        int j = k - 1;
        if (float(j) > nvx - 0.5) { continue; }
        float3 va = ${pickV("a")};
        float3 vb = ${pickV("b")};
        S = va.xy; f = vb.x; hlf = va.z; rt = vb.z; rv = vb.y;
      }
      dl = length(W - S);
      if (dl < rt) { see = 1.0; dv = max(dv, dark1(dl, rv)); continue; }
      if (see >= 1.0 && dv >= dark1(dl, rv)) { continue; }   // já visto: não precisa testar as paredes de novo
      pre = coneF(W - S, f, hlf, 0.07);
    } else {
      // luzes: só onde algum personagem enxerga
      if (see <= 0.0) { break; }
      int i = k - ${1 + NVX};
      if (float(i) > nl - 0.5) { break; }
      float3 a = ${pickL("a")};
      float3 b = ${pickL("b")};
      float3 c = ${pickL("c")};
      float3 d = ${pickL("d")};
      S = a.xy;
      float dir = c.y;
      // intensidade negativa = luz que anda com a âncora (a.xy no referencial dela, direção relativa)
      if (c.z < 0.0) { S = Vc + float2(a.x * cs - a.y * sn, a.x * sn + a.y * cs); dir = fwd + c.y; }
      float2 D = W - S;
      float dd = length(D) / a.z;
      if (dd >= 1.0) { continue; }
      float f2 = pow(1.0 - dd, 1.6) * coneF(D, dir, c.x, c.x * 0.25) * abs(c.z) * lightK(d.x, d.z, d.y);
      if (f2 <= 0.003) { continue; }
      pre = 1.0; isL = 1.0; col = b * f2;
    }
    if (pre <= 0.0) { continue; }
    // ---- paredes, portas e tokens entre a fonte e este ponto (única cópia no programa)
    float v = los(S, W);
    if (isL > 0.5) { L += col * v; }
    else { float s = pre * v; see = max(see, s); dv = max(dv, s * dark1(dl, rv)); }
  }
  if (see <= 0.0) { return half4(half3(fog), 1.0); }
  float3 base = float3(sc.rgb);
  float3 col;
  if (dark > 0.5) {
    float3 il = float3(amb) + L * 1.3;
    il = max(il, float3(dv * 0.42));
    col = base * min(il, float3(1.35)) + L * 0.06;
  } else {
    col = base * (float3(1.0) + L * 0.3) + L * 0.05;
  }
  return half4(half3(mix(fog, col, see)), 1.0);
}
`;

const v3 = (x, y, z) => ({ x: +x || 0, y: +y || 0, z: +z || 0 });
// d: { mode, dark, amb, fog:[r,g,b], pv, turn, p0:{half,rv,rt}, closed, vx:[{x,y,half,fwd,rv,rt}],
//      segs:[{ax,ay,bx,by}], occ:[{pts:[{x,y}]}], lights:[{x,y,r,color:[r,g,b],half,dir,intensity,anim,seed,speed,follow}] }
export function worldUniforms(d) {
  const out = [
    { name: "cfg", value: v3(d.mode, d.dark, d.amb) },
    { name: "cfg2", value: v3(d.pv ? 1 : 0, d.turn || 0, 0) },
    { name: "fogC", value: v3(...(d.fog || [0.055, 0.059, 0.086])) },
    { name: "p0", value: v3(d.p0?.half, d.p0?.rv, d.p0?.rt) },
    { name: "p1", value: v3(d.closed ? 1 : 0, 0, 0) },
    { name: "nvx", value: Math.min(NVX, (d.vx || []).length) },
  ];
  for (let i = 0; i < NVX; i++) {
    const v = d.vx?.[i];
    out.push({ name: `v${i}a`, value: v ? v3(v.x, v.y, v.half) : v3() }, { name: `v${i}b`, value: v ? v3(v.fwd, v.rv, v.rt) : v3() });
  }
  // paredes: 2 por 3 float3 (9 números; o 9º sobra)
  const segs = (d.segs || []).slice(0, NSW);
  const f = new Array(NV3 * 3).fill(0);
  segs.forEach((s, k) => { const o = Math.floor(k / 2) * 9 + (k % 2) * 4; f[o] = s.ax; f[o + 1] = s.ay; f[o + 2] = s.bx; f[o + 3] = s.by; });
  out.push({ name: "nseg", value: segs.length });
  for (let i = 0; i < NV3; i++) out.push({ name: `w${i}`, value: v3(f[i * 3], f[i * 3 + 1], f[i * 3 + 2]) });
  const occ = (d.occ || []).slice(0, NOCC);
  out.push({ name: "nocc", value: occ.length });
  for (let i = 0; i < NOCC; i++) {
    let pts = occ[i]?.pts || [];
    while (pts.length && pts.length < 8) pts = pts.concat([pts[pts.length - 1]]);
    const g = new Array(18).fill(0);
    pts.slice(0, 8).forEach((p, j) => { g[2 * j] = p.x; g[2 * j + 1] = p.y; });
    for (let k = 0; k < 6; k++) out.push({ name: `o${i}_${k}`, value: v3(g[k * 3], g[k * 3 + 1], g[k * 3 + 2]) });
  }
  const ls = (d.lights || []).slice(0, NL);
  out.push({ name: "nl", value: ls.length });
  for (let i = 0; i < NL; i++) {
    const l = ls[i];
    if (!l) { ["a", "b", "c", "d"].forEach((k) => out.push({ name: `l${i}${k}`, value: v3() })); continue; }
    const inten = Math.max(0.001, l.intensity ?? 1) * (l.follow ? -1 : 1);
    out.push(
      { name: `l${i}a`, value: v3(l.x, l.y, Math.max(1, l.r)) },
      { name: `l${i}b`, value: v3(...(l.color || [1, 0.7, 0.3])) },
      { name: `l${i}c`, value: v3(l.half || 0, l.dir || 0, inten) },
      { name: `l${i}d`, value: v3(l.anim || 0, l.seed || 0, l.speed || 1) },
    );
  }
  return out;
}
