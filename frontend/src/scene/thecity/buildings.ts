// Procedural 3D buildings for every BuildingKind (see models/kinds.ts for the individual designs).
import * as THREE from "three";
import type { Building, Season } from "./protocol.ts";
import type { BuildingModel, ModelCtx } from "./api.ts";
import { Kit, disposeObject, setWindowsNight, strSeed, rng } from "./models/kit.ts";
import { setGlassTime } from "./models/surface.ts";
import { buildKind, type BCtx } from "./models/kinds.ts";
import { Smoke } from "./models/smoke.ts";
import { buildHouse } from "./models/house.ts"; // [Häuser]
import { buildSite, isSiteKind } from "./models/sites.ts"; // [Transport] Grubenhaus, Köhlerei, Schmelzofen
import { buildWorkshop, isWorkshopKind } from "./models/workshops.ts"; // [Wirtschaft] Ziegelei, Kalkbrennerei, Glashütte
import { addScaffold, buildBaustelle } from "./models/baustelle.ts"; // [Wohnen] construction sites + scaffolds
import { buildAltar } from "./models/altar.ts"; // [Wesen] Steinhaufen / Schrein / Altar / Tempel / Ruine
import { buildKollegium } from "./models/kollegium.ts"; // [Gilden] tower of the Kollegium im Nebel
import { buildEntw, isEntwKind } from "./models/entw.ts"; // [Entwicklung] Schulhaus, Kornhaus, Gerberei, Wassermühle, Badehaus, Bücherei, Spital, Rathaus

/** Rotation so that the local front (+Z) faces the door tile. */
function doorRotation(b: Building): number {
  const { door } = b;
  if (door.y >= b.y + b.h) return 0;            // south
  if (door.y < b.y) return Math.PI;             // north
  if (door.x >= b.x + b.w) return Math.PI / 2;  // east
  if (door.x < b.x) return -Math.PI / 2;        // west
  return 0;
}

export function createBuilding(b: Building, ctx: ModelCtx): BuildingModel {
  const rot = doorRotation(b);
  const sideways = Math.abs(Math.sin(rot)) > 0.5;
  const W = sideways ? b.h : b.w, D = sideways ? b.w : b.h;
  const cx = b.x + b.w / 2, cz = b.y + b.h / 2;
  const baseY = ctx.heightAt(cx, cz);

  const c: BCtx = {
    kit: new Kit(ctx, 0.55, strSeed(b.id)), snow: new Kit(ctx), rnd: rng(strSeed(b.id + b.name)), ctx,
    chimneys: [], anims: [], extra: [],
  };
  if (b.kind === "house") { // [Häuser] individual house from id seed + look (client/three/models/house.ts)
    const gy = (lx: number, lz: number) => {
      const wx = cx + lx * Math.cos(rot) + lz * Math.sin(rot), wz = cz - lx * Math.sin(rot) + lz * Math.cos(rot);
      return Math.max(-0.3, Math.min(0.3, ctx.heightAt(wx, wz) - baseY));
    };
    buildHouse({ kit: c.kit, snow: c.snow, chimneys: c.chimneys, gy }, b, W, D);
    if (b.construction !== undefined) addScaffold(c, b, W, D); // [Wohnen] extension / renovation in progress
  } else if (b.kind === "baustelle") buildBaustelle(c, b, W, D); // [Wohnen] new house growing with b.construction
  else if (isSiteKind(b.kind)) buildSite(b.kind, c, W, D); // [Transport]
  else if (isWorkshopKind(b.kind)) buildWorkshop(b.kind, c, W, D); // [Wirtschaft]
  else if (b.kind === "altar") buildAltar(c, b, W, D); // [Wesen]
  else if (b.kind === "kollegium") buildKollegium(c, b, W, D); // [Gilden]
  else if (isEntwKind(b.kind)) buildEntw(c, b, W, D); // [Entwicklung]
  else buildKind(b.kind, c, W, D);

  const root = new THREE.Group();
  root.name = `building-${b.id}`;
  root.position.set(cx, baseY, cz);
  // [Freie Ausrichtung] houses sit a little askew like in a grown village; public buildings only slightly
  const jit = ((strSeed(b.id + "#yaw") % 1000) / 1000 - 0.5) * 2;
  const freeYaw = b.kind === "house" || b.kind === "baustelle" ? 0.2 : 0.06; // ±11° / ±3.4°
  root.rotation.y = rot + jit * freeYaw;
  root.userData.buildingId = b.id;

  root.add(c.kit.build());
  const snowGroup = c.snow.build(false);
  snowGroup.visible = ctx.season === "winter";
  root.add(snowGroup);
  for (const e of c.extra) {
    e.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    root.add(e);
  }

  let smoke: Smoke | null = null;
  if (c.chimneys.length) {
    smoke = new Smoke(c.chimneys);
    root.add(smoke.points);
  }

  let night = 0;
  let season: Season = ctx.season;
  const updateSmoke = () => {
    if (!smoke) return;
    const evening = 0.35 + night * 0.5;
    smoke.amount = Math.min(1, evening + (season === "winter" ? 0.35 : season === "autumn" ? 0.15 : 0));
  };
  updateSmoke();

  return {
    root,
    setNight(n: number) { night = n; setWindowsNight(n); updateSmoke(); },
    setSeason(s: Season) { season = s; snowGroup.visible = s === "winter"; updateSmoke(); },
    update(dt: number, t: number) {
      setGlassTime(t);
      for (const a of c.anims) a(dt, t);
      smoke?.update(dt, t);
    },
    dispose() { disposeObject(root); smoke?.dispose(); },
  };
}
