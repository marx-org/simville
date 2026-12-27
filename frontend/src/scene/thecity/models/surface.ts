// [Gebäude] Shared building materials.
// • ONE "surface" material for every opaque building part (walls, timber, roofs, stone, brick, paint, metal, foliage,
//   snow): albedo + normal maps live in two texture arrays (one layer per surface type), the layer / roughness /
//   metalness / normal strength come per vertex (attribute aSurf). → a building is 1 draw call for its body
//   (+ glass, glow, cloth, water, far-detail), all buildings share one shader program.
// • "glass": fake sky reflection by day (sky gradient + streaks + fresnel), warm interior glow by night that switches
//   on per window at its own time (vertex colour = lit level, switch-on threshold, flicker phase).
// Textures: client/assets/tex/<layer>.jpg (+ <layer>_n.jpg normal maps, tools/gen-buildings.py). Until they are
// loaded, every layer shows a flat placeholder colour; missing normal maps are derived from the albedo at runtime.
import * as THREE from "three";
import { quality } from "../quality.ts";

/** Texture layers of the surface arrays (order = layer index). */
export const LAYERS = [
  "plaster", "loam", "timber_frame", "wood_planks", "roof_tiles", "roof_slate", "roof_thatch", "roof_shingle",
  "stone_wall", "ashlar", "brick", "foliage", "snow", "flat",
] as const;
export type Layer = (typeof LAYERS)[number];
export const LAYER_INDEX = Object.fromEntries(LAYERS.map((n, i) => [n, i])) as Record<Layer, number>;
const PLACEHOLDER: Record<Layer, number> = {
  plaster: 0xe8e0d0, loam: 0xc0a078, timber_frame: 0x7a5a3a, wood_planks: 0x8a7258, roof_tiles: 0xb0684a,
  roof_slate: 0x6a7280, roof_thatch: 0xb89a60, roof_shingle: 0x8a7a68, stone_wall: 0x9a9286, ashlar: 0xc8bca4,
  brick: 0xa0563c, foliage: 0x4e7a34, snow: 0xf0f4f8, flat: 0xf4f4f4,
};
const NO_FILE = new Set<Layer>(["flat"]);
/** layers without a <layer>_n.jpg (normal derived at runtime) */
const NO_NORMAL = new Set<Layer>(["foliage", "snow"]);
const BASE = "/assets/tex/";

const ALB = quality === "niedrig" ? 256 : quality === "mittel" ? 512 : 1024;
const NRM = quality === "niedrig" ? 256 : 512;

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = url;
  });
}

function makeArray(size: number, srgb: boolean): { tex: THREE.DataArrayTexture; data: Uint8Array } {
  const data = new Uint8Array(size * size * 4 * LAYERS.length);
  const tex = new THREE.DataArrayTexture(data, size, size, LAYERS.length);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = quality === "niedrig" ? 2 : 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, data };
}

let alb: ReturnType<typeof makeArray> | null = null;
let nrm: ReturnType<typeof makeArray> | null = null;

/** derive a normal map from albedo luminance (fallback when no <layer>_n.jpg exists) */
function deriveNormal(px: Uint8ClampedArray, N: number, out: Uint8Array, off: number, k = 2.5) {
  const h = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) h[i] = (px[i * 4]! * 0.3 + px[i * 4 + 1]! * 0.55 + px[i * 4 + 2]! * 0.15) / 255;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const xm = (x + N - 1) % N, xp = (x + 1) % N, ym = (y + N - 1) % N, yp = (y + 1) % N;
    const dx = (h[y * N + xp]! - h[y * N + xm]!) * k * N / 128, dy = (h[yp * N + x]! - h[ym * N + x]!) * k * N / 128;
    const l = Math.hypot(dx, dy, 1);
    const o = off + (y * N + x) * 4;
    out[o] = (-dx / l * 0.5 + 0.5) * 255; out[o + 1] = (dy / l * 0.5 + 0.5) * 255; out[o + 2] = (1 / l * 0.5 + 0.5) * 255; out[o + 3] = 255;
  }
}

function initArrays() {
  if (alb) return;
  alb = makeArray(ALB, true);
  nrm = makeArray(NRM, false);
  const flatNoise = (x: number, y: number) => ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;
  LAYERS.forEach((name, li) => {
    const c = new THREE.Color(PLACEHOLDER[name]);
    const r = Math.round(c.r * 255), g = Math.round(c.g * 255), b = Math.round(c.b * 255);
    const o = li * ALB * ALB * 4;
    for (let i = 0; i < ALB * ALB; i++) {
      // the "flat" layer gets a very soft painterly grain so painted parts are not plastic-smooth
      const f = name === "flat" ? 0.94 + 0.06 * flatNoise(i % ALB, Math.floor(i / ALB)) : 1;
      alb!.data[o + i * 4] = r * f; alb!.data[o + i * 4 + 1] = g * f; alb!.data[o + i * 4 + 2] = b * f; alb!.data[o + i * 4 + 3] = 255;
    }
    const on = li * NRM * NRM * 4;
    for (let i = 0; i < NRM * NRM; i++) { nrm!.data[on + i * 4] = 128; nrm!.data[on + i * 4 + 1] = 128; nrm!.data[on + i * 4 + 2] = 255; nrm!.data[on + i * 4 + 3] = 255; }
  });
  alb.tex.needsUpdate = true;
  nrm!.tex.needsUpdate = true;
  if (typeof document === "undefined") return;
  const cv = document.createElement("canvas");
  const cx = cv.getContext("2d", { willReadFrequently: true })!;
  const grab = (img: CanvasImageSource, N: number) => {
    cv.width = cv.height = N;
    cx.setTransform(1, 0, 0, -1, 0, N); // flip: array layers are not flipped on upload, keep v = up like Image textures
    cx.clearRect(0, 0, N, N);
    cx.drawImage(img, 0, 0, N, N);
    cx.setTransform(1, 0, 0, 1, 0, 0);
    return cx.getImageData(0, 0, N, N).data;
  };
  void Promise.all(LAYERS.map(async (name, li) => {
    if (NO_FILE.has(name)) return;
    const [a, n] = await Promise.all([loadImage(BASE + name + ".jpg"), NO_NORMAL.has(name) ? Promise.resolve(null) : loadImage(BASE + name + "_n.jpg")]);
    if (a) alb!.data.set(grab(a, ALB), li * ALB * ALB * 4);
    if (n) nrm!.data.set(grab(n, NRM), li * NRM * NRM * 4);
    else if (a) deriveNormal(grab(a, NRM), NRM, nrm!.data, li * NRM * NRM * 4, name === "snow" ? 0.8 : 2.5);
  })).then(() => { alb!.tex.needsUpdate = true; nrm!.tex.needsUpdate = true; });
}

// ---------------------------------------------------------------- surface material
let surfaceMat: THREE.MeshStandardMaterial | null = null;
const dummy = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
dummy.needsUpdate = true;

/** One shared material for all opaque building parts. Needs geometry attributes uv, color, aSurf (layer, rough, metal, nrm). */
export function surfaceMaterial(): THREE.MeshStandardMaterial {
  if (surfaceMat) return surfaceMat;
  initArrays();
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, metalness: 0, map: dummy, normalMap: dummy });
  m.name = "city-surface";
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tAlb = { value: alb!.tex };
    sh.uniforms.tNrm = { value: nrm!.tex };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aSurf;\nvarying vec4 vSurf;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSurf = aSurf;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform highp sampler2DArray tAlb;\nuniform highp sampler2DArray tNrm;\nvarying vec4 vSurf;")
      .replace("#include <map_fragment>", `
        vec4 sampledDiffuseColor = texture( tAlb, vec3( vMapUv, floor( vSurf.x + 0.5 ) ) );
        diffuseColor *= sampledDiffuseColor;
        float surfLum = dot( sampledDiffuseColor.rgb, vec3( 0.3, 0.55, 0.15 ) );`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp( vSurf.y + ( 0.35 - surfLum ) * 0.35, 0.04, 1.0 );")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurf.z;")
      .replace("#include <normal_fragment_maps>", THREE.ShaderChunk.normal_fragment_maps.replace(
        "vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;",
        "vec3 mapN = texture( tNrm, vec3( vNormalMapUv, floor( vSurf.x + 0.5 ) ) ).xyz * 2.0 - 1.0;\n\tmapN.xy *= vSurf.w;"));
  };
  m.customProgramCacheKey = () => "city-surface-v1";
  surfaceMat = m;
  return m;
}

// ---------------------------------------------------------------- glass
const glassU = {
  uNight: { value: 0 },
  uTime: { value: 0 },
  uGlint: { value: 0 }, // [Optik2] clear glass glints (law „Farnasche macht klares Glas“)
  uZenith: { value: new THREE.Color(0x6f9fd8) },
  uHorizon: { value: new THREE.Color(0xdce9f2) },
  uGround: { value: new THREE.Color(0x3a3a2c) },
};
let glassMat: THREE.MeshStandardMaterial | null = null;

/** Window glass. Vertex colour (raw, not sRGB-converted): r = glow level when lit (0 = never lit), g = night level
 *  at which this window lights up, b = random (hue + flicker phase). */
export function glassMaterial(): THREE.MeshStandardMaterial {
  if (glassMat) return glassMat;
  const m = new THREE.MeshStandardMaterial({ color: 0x1a232c, roughness: 0.25, metalness: 0.0 });
  m.name = "city-glass";
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, glassU);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 color;\nvarying vec3 vWin;\nvarying vec3 vWPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWin = color;\nvWPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform float uNight; uniform float uTime; uniform float uGlint; uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGround;
        varying vec3 vWin; varying vec3 vWPos;`)
      .replace("#include <opaque_fragment>", `
        {
          vec3 V = normalize( vViewPosition );
          vec3 Rv = reflect( -V, normal );
          vec3 Rw = ( vec4( Rv, 0.0 ) * viewMatrix ).xyz;
          float up = Rw.y;
          vec3 sky = up > 0.0 ? mix( uHorizon, uZenith, smoothstep( 0.0, 0.8, up ) ) : mix( uHorizon * 0.7, uGround, smoothstep( 0.0, 0.25, -up ) );
          float fres = 0.22 + 0.78 * pow( 1.0 - clamp( dot( normal, V ), 0.0, 1.0 ), 3.0 );
          // painterly diagonal sheen streaks across the panes
          float s = fract( ( vWPos.x + vWPos.z ) * 3.1 + vWPos.y * 4.3 + vWin.b * 7.0 );
          float streak = smoothstep( 0.0, 0.08, s ) * ( 1.0 - smoothstep( 0.12, 0.22, s ) ) + 0.5 * smoothstep( 0.42, 0.46, s ) * ( 1.0 - smoothstep( 0.48, 0.52, s ) );
          float day = 1.0 - smoothstep( 0.15, 0.8, uNight );
          outgoingLight += sky * ( fres * 0.75 + streak * 0.35 ) * day;
          // [Optik2] clear glass: sun glints wander over the panes
          float glint = pow( max( 0.0, sin( uTime * 0.9 + vWin.b * 37.0 + ( vWPos.x - vWPos.z ) * 1.7 ) ), 24.0 );
          outgoingLight += vec3( 1.0, 0.96, 0.85 ) * ( glint * 2.4 + fres * 0.3 + streak * 0.25 ) * uGlint * day;
          // warm interior light: each window switches on at its own night level, flickers like a fire
          float on = vWin.r * smoothstep( vWin.g, vWin.g + 0.12, uNight );
          float flick = 0.9 + 0.07 * sin( uTime * ( 2.3 + vWin.b * 4.0 ) + vWin.b * 40.0 ) + 0.04 * sin( uTime * 7.1 + vWin.b * 13.0 );
          vec3 warm = mix( vec3( 1.0, 0.55, 0.2 ), vec3( 1.0, 0.78, 0.42 ), fract( vWin.b ) );
          if ( vWin.b > 1.5 ) {
            // stained glass (church): lead-framed cells of deep colours, softly lit by day, glowing at night
            vec2 gp = vec2( ( vWPos.x + vWPos.z ) * 13.0, vWPos.y * 9.0 );
            vec2 cell = floor( gp );
            float h = fract( sin( dot( cell, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
            vec3 sg = h < 0.25 ? vec3( 0.75, 0.12, 0.1 ) : h < 0.5 ? vec3( 0.15, 0.25, 0.8 ) : h < 0.7 ? vec3( 0.95, 0.7, 0.15 ) : h < 0.85 ? vec3( 0.2, 0.6, 0.25 ) : vec3( 0.55, 0.2, 0.6 );
            vec2 f = fract( gp );
            float lead = step( 0.1, min( min( f.x, 1.0 - f.x ), min( f.y, 1.0 - f.y ) ) * 2.0 );
            outgoingLight = mix( outgoingLight, sg * 0.25 * lead, 0.75 );
            warm = sg * lead * 0.75;
          }
          outgoingLight += warm * on * flick * 2.2;
        }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "city-glass-v2"; // [Optik2] v2: glints
  glassMat = m;
  return m;
}

/** Day/night for all building glass (shared uniforms). */
export function setGlassNight(n: number) { glassU.uNight.value = n; }
export function setGlassTime(t: number) { glassU.uTime.value = t; }
/** [Optik2] 0 = old glass, 1 = clear glass with glints */
export function setGlassGlint(v: number) { glassU.uGlint.value = v; }
