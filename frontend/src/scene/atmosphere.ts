import * as THREE from 'three';
import type { QualityPreset, VisualAnchors } from './scene-types.ts';

/**
 * Sky gradient for a village hour: zenith/horizon RGB + daylight factor.
 * Day is blue-bright, night is dark blue; dawn/dusk sit between.
 */
export function skyColors(hour: number): { zenith: [number, number, number]; horizon: [number, number, number]; daylight: number } {
  const elevation = Math.sin(((hour - 6) / 24) * Math.PI * 2);
  const daylight = Math.max(0, Math.min(1, elevation * 1.4 + 0.25));
  const lerp = (a: number, b: number): number => a + (b - a) * daylight;
  return {
    daylight,
    zenith: [lerp(0.05, 0.42), lerp(0.08, 0.68), lerp(0.16, 0.9)],
    horizon: [lerp(0.12, 0.78), lerp(0.16, 0.86), lerp(0.24, 0.92)],
  };
}

/**
 * Day/night sun arc, sky tint, altar glow and a small instanced particle
 * pool (#47 port of the prototype's Atmosphere). Decoration anchors come
 * from the shared layout so smoke/altar sit on real buildings.
 */
export class Atmosphere {
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly altarLight: THREE.PointLight;
  readonly altarOrb: THREE.Mesh;
  private particles: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private capacity: number;
  private phase: Float32Array;
  private anchors: VisualAnchors;
  private skyUniforms: { uZenith: { value: THREE.Color }; uHorizon: { value: THREE.Color } };

  constructor(scene: THREE.Scene, capacity: number, anchors: VisualAnchors) {
    this.anchors = anchors;
    // Gradient sky dome (#56, TheCity sky.ts): zenith → horizon, driven by hour.
    this.skyUniforms = {
      uZenith: { value: new THREE.Color(0x6baee6) },
      uHorizon: { value: new THREE.Color(0xcfe8f0) },
    };
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(420, 24, 12),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.skyUniforms,
        vertexShader: 'varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 uZenith; uniform vec3 uHorizon; varying vec3 vPos; void main(){ float t = clamp(normalize(vPos).y * 1.6 + 0.25, 0.0, 1.0); gl_FragColor = vec4(mix(uHorizon, uZenith, t), 1.0); }',
      }),
    );
    scene.add(dome);
    this.hemi = new THREE.HemisphereLight(0xdceeff, 0x5b6b3c, 0.75);
    scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff1d0, 2.1);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.left = -70;
    this.sun.shadow.camera.right = 70;
    this.sun.shadow.camera.top = 60;
    this.sun.shadow.camera.bottom = -60;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 220;
    this.sun.shadow.bias = -0.0005;
    scene.add(this.sun, this.sun.target);

    this.altarLight = new THREE.PointLight(0xffb45e, 3.6, 26, 1.8);
    this.altarOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.3, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffc47a }),
    );
    this.altarLight.position.set(anchors.altar.x, 1.4, anchors.altar.z);
    this.altarOrb.position.set(anchors.altar.x, 1.1, anchors.altar.z);
    scene.add(this.altarLight, this.altarOrb);

    this.phase = new Float32Array(capacity);
    for (let i = 0; i < capacity; i++) this.phase[i] = Math.random();
    this.particles = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.12, 5, 4),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.72 }),
      capacity,
    );
    this.particles.frustumCulled = false;
    this.capacity = capacity;
    scene.add(this.particles);
  }

  update(simHours: number, time: number, preset: QualityPreset, festival: boolean): void {
    const dayAngle = ((simHours - 6) / 24) * Math.PI * 2;
    const elevation = Math.sin(dayAngle);
    const daylight = Math.max(0, Math.min(1, elevation * 1.4 + 0.25));
    this.sun.position.set(Math.cos(dayAngle) * 70, Math.max(6, elevation * 65 + 12), 28);
    this.sun.intensity = 0.35 + daylight * 2.1;
    this.sun.color.setHSL(0.09 + (1 - daylight) * 0.02, 0.55, 0.62 + daylight * 0.25);
    this.hemi.intensity = 0.25 + daylight * 0.65;

    const sky = skyColors(simHours);
    this.skyUniforms.uZenith.value.setRGB(...sky.zenith);
    this.skyUniforms.uHorizon.value.setRGB(...sky.horizon);
    this.altarLight.intensity = (1 - sky.daylight * 0.65) * (festival ? 6 : 3.6) + Math.sin(time * 2) * 0.2;
    this.altarOrb.scale.setScalar(0.9 + Math.sin(time * 2.2) * 0.08 + (festival ? 0.2 : 0));

    const scene = this.sun.parent as THREE.Scene;
    scene.background = null;
    if (scene.fog instanceof THREE.Fog) scene.fog.color.setRGB(...sky.horizon).lerp(new THREE.Color(0xd7e3c8), 0.15);

    const sm = this.anchors.smelter;
    const wy = this.anchors.woodYard;
    const sq = this.anchors.square;
    const count = Math.round(this.capacity * preset.foliageScale);
    this.particles.count = count;
    const d = this.dummy;
    for (let i = 0; i < count; i++) {
      const p = this.phase[i]!;
      const t = (time * 0.28 + p) % 1;
      if (festival && i % 3 === 0) {
        d.position.set(sq.x + Math.sin(p * 40) * 7, 0.4 + ((time * 1.2 + p * 5) % 6), sq.z + Math.cos(p * 33) * 7);
        d.scale.setScalar(0.7);
      } else if (i % 2 === 0) {
        d.position.set(sm.x + Math.sin(time + i) * 0.35 * t, 2.5 + t * 6.5, sm.z + Math.cos(time + i) * 0.35 * t);
        d.scale.setScalar(0.6 + t * 1.7);
      } else {
        d.position.set(wy.x + Math.sin(time * 0.6 + i) * 2.6, 1 + t * 4.2, wy.z + Math.cos(time * 0.5 + i) * 2.6);
        d.scale.setScalar(0.45 + (1 - t) * 0.5);
      }
      d.updateMatrix();
      this.particles.setMatrixAt(i, d.matrix);
    }
    this.particles.instanceMatrix.needsUpdate = true;
    this.particles.visible = preset.tier !== 'low';
  }

  applyShadowPreset(preset: QualityPreset): void {
    this.sun.castShadow = preset.shadows;
    this.sun.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
  }
}
