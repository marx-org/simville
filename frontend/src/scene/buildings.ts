import * as THREE from 'three';
import type { PlaceDef, VisualAnchors } from './scene-types.ts';
import { generateProps } from './props-layout.ts';
import { ROAD_X, ROAD_Z, RIVER_CENTRE } from '../../../shared/src/content/layout.ts';
import { terrainColor, terrainHeight } from './terrain-height.ts';

function makeInstanced(geo: THREE.BufferGeometry, mat: THREE.Material, count: number, shadows = true): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.castShadow = shadows;
  mesh.receiveShadow = shadows;
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Modular kit-of-parts village rendered with instanced geometry (#47 port of
 * the prototype's BuildingsRenderer). Positions come from the shared layout
 * via the adapter; terrain/river/roads follow the shared layout constants so
 * houses sit on real roads and the river matches the sim's bounds.
 */
export class BuildingsRenderer {
  readonly group = new THREE.Group();
  readonly ground = new THREE.Group();
  private detail = new THREE.Group();
  private bodies: THREE.InstancedMesh;
  private roofs: THREE.InstancedMesh;
  private chimneys: THREE.InstancedMesh;
  private windows: THREE.InstancedMesh;
  private garlands: THREE.InstancedMesh;
  private ribbons: THREE.InstancedMesh;
  private trunks: THREE.InstancedMesh;
  private canopies: THREE.InstancedMesh;
  private rocks: THREE.InstancedMesh;
  private crops: THREE.InstancedMesh;
  private windowMat: THREE.MeshStandardMaterial;
  private dummy = new THREE.Object3D();
  private color = new THREE.Color();
  private placeCount: number;
  private garlandCapacity: number;
  private places: PlaceDef[];

  constructor(places: PlaceDef[], anchors: VisualAnchors) {
    this.places = places;
    this.placeCount = places.length;

    // Diorama heightfield (#56): flat core, carved river, outer hills.
    const terrainGeo = new THREE.PlaneGeometry(200, 200, 100, 100);
    terrainGeo.rotateX(-Math.PI / 2);
    const tPos = terrainGeo.attributes.position!;
    const colors: number[] = [];
    for (let i = 0; i < tPos.count; i++) {
      const x = tPos.getX(i), z = tPos.getZ(i);
      tPos.setY(i, terrainHeight(x, z));
      colors.push(...terrainColor(x, z));
    }
    terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();
    const terrain = new THREE.Mesh(
      terrainGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }),
    );
    terrain.receiveShadow = true;
    this.ground.add(terrain);

    // River ribbon from the shared layout polyline.
    const riverGeo = new THREE.BufferGeometry();
    const verts: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < RIVER_CENTRE.length; i++) {
      const c = RIVER_CENTRE[i]!;
      verts.push(c.x - 3.1, 0.03, c.z, c.x + 3.1, 0.03, c.z);
      if (i < RIVER_CENTRE.length - 1) {
        const k = i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    riverGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    riverGeo.setIndex(idx);
    riverGeo.computeVertexNormals();
    const river = new THREE.Mesh(riverGeo, new THREE.MeshStandardMaterial({ color: 0x3a8fb0, roughness: 0.35, metalness: 0.1, side: THREE.DoubleSide }));
    this.ground.add(river);

    const dirt = new THREE.MeshStandardMaterial({ color: 0xb08a62, roughness: 1 });
    for (const x of ROAD_X) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.06, 100), dirt);
      m.position.set(x, 0.03, 0);
      m.receiveShadow = true;
      this.ground.add(m);
    }
    for (const z of ROAD_Z) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(180, 0.06, 3.0), dirt);
      m.position.set(0, 0.03, z);
      m.receiveShadow = true;
      this.ground.add(m);
    }

    const sq = anchors.square;
    const square = new THREE.Mesh(
      new THREE.CylinderGeometry(8, 8, 0.08, 24),
      new THREE.MeshStandardMaterial({ color: 0x9c968c, roughness: 0.95 }),
    );
    square.position.set(sq.x, 0.04, sq.z);
    square.receiveShadow = true;
    this.ground.add(square);

    const well = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.9, 0.8, 12), new THREE.MeshStandardMaterial({ color: 0x8d8b86 }));
    well.position.set(sq.x, 0.44, sq.z);
    well.castShadow = true;
    this.ground.add(well);

    for (const [dx, dz, stripe] of [[-6, 5, 0x4e9b56], [-2, 6.2, 0xd9a545], [2, 5, 0x4e9b56]] as Array<[number, number, number]>) {
      const stall = new THREE.Group();
      const counter = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.7, 1.3), new THREE.MeshStandardMaterial({ color: 0x7a5437 }));
      counter.position.y = 0.35;
      stall.add(counter);
      const awning = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.12, 1.6), new THREE.MeshStandardMaterial({ color: stripe }));
      awning.position.y = 2.0;
      stall.add(awning);
      for (const px of [-1.2, 1.2]) for (const pz of [-0.6, 0.6]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2, 5), new THREE.MeshStandardMaterial({ color: 0x5c3e28 }));
        post.position.set(px, 1, pz);
        stall.add(post);
      }
      stall.position.set(sq.x + dx, 0, sq.z + dz);
      this.ground.add(stall);
    }

    const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
    const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
    const roofShape = new THREE.Shape();
    roofShape.moveTo(-0.5, 0); roofShape.lineTo(0.5, 0); roofShape.lineTo(0, 0.5); roofShape.closePath();
    const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 1, bevelEnabled: false });
    roofGeo.translate(0, 0, -0.5);

    this.bodies = makeInstanced(bodyGeo, white, places.length);
    this.roofs = makeInstanced(roofGeo, white, places.length);
    this.chimneys = makeInstanced(new THREE.BoxGeometry(0.42, 1.1, 0.42), white, places.length);
    this.windowMat = new THREE.MeshStandardMaterial({ color: 0xffe19c, emissive: 0xd98b2b, emissiveIntensity: 0.25 });
    this.windows = makeInstanced(new THREE.BoxGeometry(0.34, 0.46, 0.08), this.windowMat, places.length * 3, false);
    this.garlandCapacity = places.length * 7;
    this.garlands = makeInstanced(new THREE.BoxGeometry(0.26, 0.34, 0.06), white, this.garlandCapacity, false);
    this.ribbons = makeInstanced(new THREE.BoxGeometry(0.14, 0.95, 0.05), new THREE.MeshStandardMaterial({ color: 0x1c1a1a }), places.length, false);

    this.group.add(this.bodies, this.roofs);
    this.detail.add(this.chimneys, this.windows, this.garlands, this.ribbons);
    this.group.add(this.detail);

    const treeCount = 220;
    this.trunks = makeInstanced(new THREE.CylinderGeometry(0.16, 0.24, 1.6, 5), new THREE.MeshStandardMaterial({ color: 0x5b3e29 }), treeCount);
    this.canopies = makeInstanced(new THREE.ConeGeometry(1.35, 3.4, 7), white, treeCount);
    this.rocks = makeInstanced(new THREE.DodecahedronGeometry(0.9, 0), new THREE.MeshStandardMaterial({ color: 0x8c8b86, roughness: 1 }), 90);
    this.crops = makeInstanced(new THREE.BoxGeometry(0.35, 0.42, 0.35), white, 420, false);
    this.group.add(this.trunks, this.canopies, this.rocks, this.crops);

    const d = this.dummy;
    const c = this.color;

    let winIdx = 0;
    for (let i = 0; i < places.length; i++) {
      const p = places[i]!;
      const height = 2.4 + p.level * 1.15;
      const roofH = 1.2 + p.level * 0.45;
      const w = p.w;
      const dep = p.h;

      d.position.set(p.x, height / 2, p.z); d.rotation.set(0, 0, 0); d.scale.set(w, height, dep); d.updateMatrix();
      this.bodies.setMatrixAt(i, d.matrix);
      this.bodies.setColorAt(i, c.set(p.paint));

      d.position.set(p.x, height, p.z); d.scale.set(w + 0.7, roofH, dep + 0.7); d.updateMatrix();
      this.roofs.setMatrixAt(i, d.matrix);
      this.roofs.setColorAt(i, c.set(p.roof));

      d.position.set(p.x + w * 0.28, height + roofH * 0.45, p.z - dep * 0.18);
      d.scale.set(1, 1, 1); d.updateMatrix();
      this.chimneys.setMatrixAt(i, d.matrix);
      this.chimneys.setColorAt(i, c.set(0x8e7a6d));

      for (let k = 0; k < 3 && winIdx < this.windows.count; k++) {
        d.position.set(p.x + (k - 1) * (w * 0.29), height * 0.58, p.z + dep / 2 + 0.04);
        d.scale.set(1, 1, 1); d.updateMatrix();
        this.windows.setMatrixAt(winIdx++, d.matrix);
      }

      if (i % 9 === 0) {
        d.position.set(p.x, height * 0.7, p.z + dep / 2 + 0.07);
        d.scale.set(1, 1, 1); d.updateMatrix();
        this.ribbons.setMatrixAt(Math.floor(i / 9), d.matrix);
      }
    }
    this.ribbons.count = Math.ceil(places.length / 9);

    const props = generateProps();
    for (let t = 0; t < props.trees.length; t++) {
      const p = props.trees[t]!;
      d.position.set(p.x, 0.8 * p.scale, p.z); d.rotation.set(0, p.rot, 0); d.scale.setScalar(p.scale); d.updateMatrix();
      this.trunks.setMatrixAt(t, d.matrix);
      d.position.set(p.x, 2.75 * p.scale, p.z); d.updateMatrix();
      this.canopies.setMatrixAt(t, d.matrix);
      this.canopies.setColorAt(t, c.setHSL(p.h, p.s, p.l));
    }
    this.trunks.count = props.trees.length;
    this.canopies.count = props.trees.length;

    for (let i = 0; i < props.rocks.length; i++) {
      const p = props.rocks[i]!;
      d.position.set(p.x, 0.35 * p.scale, p.z); d.rotation.set(p.rx, p.ry, p.rz); d.scale.setScalar(p.scale); d.updateMatrix();
      this.rocks.setMatrixAt(i, d.matrix);
    }
    this.rocks.count = props.rocks.length;

    for (let cr = 0; cr < props.crops.length; cr++) {
      const p = props.crops[cr]!;
      d.position.set(p.x, 0.22, p.z);
      d.rotation.set(0, 0, 0); d.scale.setScalar(p.scale); d.updateMatrix();
      this.crops.setMatrixAt(cr, d.matrix);
      this.crops.setColorAt(cr, c.setHSL(p.h, 0.55, p.l));
    }
    this.crops.count = props.crops.length;

    for (const m of [this.bodies, this.roofs, this.chimneys, this.windows, this.garlands, this.ribbons,
      this.trunks, this.canopies, this.rocks, this.crops]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  /** Hide primitive house boxes while keeping instanced trees/rocks/crops for TheCity model port. */
  setPrimitiveBuildingsVisible(visible: boolean): void {
    this.bodies.visible = visible;
    this.roofs.visible = visible;
    this.detail.visible = visible;
  }

  /** Window glow strength (exposed for tests, #48). */
  get windowEmissive(): number { return this.windowMat.emissiveIntensity; }

  update(simHours: number, time: number, festival: boolean, detailDistance: number, camera: THREE.Camera): void {
    this.detail.visible = camera.position.distanceTo(new THREE.Vector3(0, 0, 0)) < detailDistance * 1.8;
    // Daylight-driven glow (#48): a frozen clock shows a frozen sky; the old
    // free-running wall-clock sine strobed day↔night every ~18 s.
    const dayAngle = ((simHours - 6) / 24) * Math.PI * 2;
    const daylight = Math.max(0, Math.min(1, Math.sin(dayAngle) * 1.4 + 0.25));
    this.windowMat.emissiveIntensity = 0.15 + (1 - daylight) * 0.85;

    if (!festival || !this.detail.visible) {
      this.garlands.count = 0;
      return;
    }

    this.garlands.count = this.garlandCapacity;
    const d = this.dummy;
    const c = this.color;
    const colors = [0x4e9b56, 0xd9a545, 0xb8453c, 0x4a7bb5, 0xe8e2cf];
    let g = 0;
    for (let i = 0; i < this.placeCount && g < this.garlands.count; i++) {
      const p = this.places[i]!;
      if (p.kind !== 'house' && p.kind !== 'tavern') continue;
      for (let k = 0; k < 6 && g < this.garlands.count; k++) {
        d.position.set(p.x - p.w / 2 + (k / 5) * p.w, 2.6 + Math.sin(time * 2 + k + i) * 0.05, p.z + p.h / 2 + 0.12);
        d.rotation.set(0, 0, Math.sin(time * 2.5 + k) * 0.12);
        d.scale.setScalar(1);
        d.updateMatrix();
        this.garlands.setMatrixAt(g, d.matrix);
        this.garlands.setColorAt(g, c.setHex(colors[(i + k) % colors.length]!));
        g++;
      }
    }
    this.garlands.count = g;
    this.garlands.instanceMatrix.needsUpdate = true;
    if (this.garlands.instanceColor) this.garlands.instanceColor.needsUpdate = true;
  }
}
