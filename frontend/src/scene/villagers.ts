import * as THREE from 'three';
import type { AgentVisual, InterpAgent } from './scene-types.ts';

const CLOAK = [0x7c3b32, 0x355c7d, 0x6b8e4e, 0xb07c3a, 0x6f4c8a, 0xa34b62, 0x3b6f6c, 0x9b6a4a];
const HAT = [0x4a3325, 0x2f3b4a, 0x7a4d2b, 0x5e4438, 0x3d4f3b, 0x8c6b3f, 0x493a54, 0x70402f];
const SKIN = [0xe7c39b, 0xd8a87e, 0xf0d2b0, 0xc99970];

/**
 * Instanced crowd with a far-distance LOD pool (#47 port of the prototype's
 * VillagerRenderer): body/head/hat pools near the camera, dots far away.
 * Positions arrive from the #46 motion tracker; cosmetics from the adapter.
 */
export class VillagerRenderer {
  readonly group = new THREE.Group();
  private body: THREE.InstancedMesh;
  private head: THREE.InstancedMesh;
  private hat: THREE.InstancedMesh;
  private farDots: THREE.InstancedMesh;
  private pack: THREE.InstancedMesh;
  private selectionRing: THREE.Mesh;
  private dummy = new THREE.Object3D();
  private color = new THREE.Color();
  private nearIds: string[] = [];
  private farIds: string[] = [];

  constructor(count: number) {
    const bodyGeo = new THREE.CylinderGeometry(0.2, 0.32, 0.82, 7);
    const headGeo = new THREE.SphereGeometry(0.22, 8, 6);
    const hatGeo = new THREE.ConeGeometry(0.36, 0.28, 7);
    const dotGeo = new THREE.CylinderGeometry(0.16, 0.2, 0.42, 5);
    const packGeo = new THREE.BoxGeometry(0.3, 0.38, 0.16);

    const mat = () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 });
    this.body = new THREE.InstancedMesh(bodyGeo, mat(), count);
    this.head = new THREE.InstancedMesh(headGeo, mat(), count);
    this.hat = new THREE.InstancedMesh(hatGeo, mat(), count);
    this.farDots = new THREE.InstancedMesh(dotGeo, mat(), count);
    this.pack = new THREE.InstancedMesh(packGeo, mat(), count);
    for (const m of [this.body, this.head, this.hat, this.farDots, this.pack]) {
      m.frustumCulled = false;
      this.group.add(m);
    }

    const ringGeo = new THREE.RingGeometry(0.45, 0.58, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.selectionRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xe8b556, side: THREE.DoubleSide }));
    this.selectionRing.visible = false;
    this.group.add(this.selectionRing);
  }

  update(
    agents: AgentVisual[],
    interp: InterpAgent[],
    time: number,
    camera: THREE.Camera,
    detailDistance: number,
    selectedId: string | null,
  ): void {
    let near = 0;
    let far = 0;
    this.nearIds = [];
    this.farIds = [];
    const cam = camera.position;
    const d = this.dummy;

    for (let i = 0; i < agents.length; i++) {
      const a = agents[i]!;
      const p = interp[i];
      if (!p) continue;
      const dist = Math.hypot(cam.x - p.x, cam.z - p.z);
      const bob = p.speed > 0 ? Math.abs(Math.sin(time * 8 + a.phase)) * 0.075 : 0;
      const yaw = p.heading;

      if (dist > detailDistance) {
        d.position.set(p.x, 0.21 + bob, p.z);
        d.rotation.set(0, yaw, 0);
        d.scale.setScalar(1);
        d.updateMatrix();
        this.farDots.setMatrixAt(far, d.matrix);
        this.color.setHex(CLOAK[a.palette % CLOAK.length]!);
        this.farDots.setColorAt(far, this.color);
        this.farIds.push(a.id);
        far++;
        continue;
      }

      // Forward-lean while walking + a satchel behind the back so facing reads.
      const lean = Math.min(0.12, p.speed * 0.02);
      const bobFreq = 6 + Math.min(6, p.speed);
      const walkBob = p.speed > 0 ? Math.abs(Math.sin(time * bobFreq + a.phase)) * 0.075 : 0;
      d.rotation.set(lean, yaw, 0);
      d.scale.setScalar(1);
      d.position.set(p.x, 0.45 + walkBob, p.z);
      d.updateMatrix();
      this.body.setMatrixAt(near, d.matrix);
      this.body.setColorAt(near, this.color.setHex(CLOAK[a.palette % CLOAK.length]!));

      d.position.set(p.x, 1.08 + walkBob, p.z);
      d.updateMatrix();
      this.head.setMatrixAt(near, d.matrix);
      this.head.setColorAt(near, this.color.setHex(SKIN[a.palette % SKIN.length]!));

      d.position.set(p.x, 1.36 + walkBob, p.z);
      d.updateMatrix();
      this.hat.setMatrixAt(near, d.matrix);
      this.hat.setColorAt(near, this.color.setHex(HAT[a.palette % HAT.length]!));

      // Satchel behind the back: forward = (sin(yaw), cos(yaw)) for rotation.y.
      d.rotation.set(lean, yaw, 0);
      d.position.set(p.x - Math.sin(yaw) * 0.26, 0.62 + walkBob, p.z - Math.cos(yaw) * 0.26);
      d.updateMatrix();
      this.pack.setMatrixAt(near, d.matrix);
      this.pack.setColorAt(near, this.color.setHex(0x6b4a2a));
      this.nearIds.push(a.id);
      near++;

      if (selectedId === a.id) {
        this.selectionRing.position.set(p.x, 0.04, p.z);
        this.selectionRing.visible = true;
      }
    }

    this.body.count = near;
    this.head.count = near;
    this.hat.count = near;
    this.pack.count = near;
    this.farDots.count = far;
    for (const mesh of [this.body, this.head, this.hat, this.pack, this.farDots]) mesh.instanceMatrix.needsUpdate = true;
    if (near > 0) {
      this.body.instanceColor!.needsUpdate = true;
      this.head.instanceColor!.needsUpdate = true;
      this.hat.instanceColor!.needsUpdate = true;
      this.pack.instanceColor!.needsUpdate = true;
    }
    if (far > 0) this.farDots.instanceColor!.needsUpdate = true;
    if (selectedId === null) this.selectionRing.visible = false;
  }

  /** Raycast picking: returns the agent id under the ray, or null. */
  pickAt(raycaster: THREE.Raycaster): string | null {
    const hits = raycaster.intersectObjects([this.body, this.head, this.hat, this.pack, this.farDots], false);
    for (const hit of hits) {
      const idx = hit.instanceId;
      if (idx === undefined) continue;
      if (hit.object === this.farDots) return this.farIds[idx] ?? null;
      return this.nearIds[idx] ?? null;
    }
    return null;
  }
}
