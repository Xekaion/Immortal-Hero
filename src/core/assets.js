import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildShipMesh, SHIP_SPECS } from '../ships/shipFactory.js';

class Assets {
  constructor() {
    this.manifest = null;
    this.glbCache = new Map();
  }

  async init() {
    try {
      const res = await fetch('/assets/models/generated/manifest.json', { cache: 'no-store' });
      if (res.ok) this.manifest = await res.json();
    } catch { /* no generated assets — procedural fallback */ }

    if (!this.manifest?.entries) return;
    const loader = new GLTFLoader();
    const jobs = [];
    for (const [type, entry] of Object.entries(this.manifest.entries)) {
      // mock 백엔드 결과는 테스트 메시이므로 실제 TRELLIS.2 결과만 함선 모델로 사용한다.
      if (entry.source !== 'trellis2' || !entry.file || !SHIP_SPECS[type]) continue;
      jobs.push(
        loader.loadAsync(`/assets/models/generated/${entry.file}`)
          .then((gltf) => this.glbCache.set(type, this._normalize(gltf.scene, type)))
          .catch((err) => console.warn(`[assets] ${type} GLB 로드 실패, 프로시저럴 사용:`, err))
      );
    }
    await Promise.all(jobs);
  }

  _normalize(root, type) {
    const spec = SHIP_SPECS[type];
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const wrapper = new THREE.Group();
    // 생성 모델을 스펙 길이에 맞게 스케일하고 흘수선 원점으로 정렬
    const scale = spec.length / Math.max(size.x, size.z, 0.001);
    root.scale.setScalar(scale);
    // 긴 축이 Z가 되도록
    if (size.x > size.z) root.rotation.y = Math.PI / 2;
    // 스케일·회전이 확정된 좌표계에서 중심을 원점으로, 흘수선 보정은 미터 단위로
    root.position.copy(center).applyEuler(root.rotation).multiplyScalar(-scale);
    root.position.y += size.y * scale * 0.32; // 대략적 흘수선
    root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        // GLB 캐시 원본과 clone이 공유하는 자원 — 씬 dispose에서 파괴 금지
        if (o.geometry) o.geometry.userData.shared = true;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m) m.userData.shared = true;
      }
    });
    wrapper.add(root);
    wrapper.userData = { type, cannonPoints: this._syntheticCannons(spec), sailPivots: [], flagMeshes: [], deckY: size.y * scale * 0.4, generated: true };
    return wrapper;
  }

  _syntheticCannons(spec) {
    const pts = [];
    const half = spec.length * 0.32;
    for (const side of ['left', 'right']) {
      const n = spec.cannons[side];
      const sx = side === 'left' ? 1 : -1; // SPEC2: +X = 좌현, -X = 우현
      for (let i = 0; i < n; i++) {
        const z = n === 1 ? 0 : -half + (2 * half * i) / (n - 1);
        pts.push({ pos: new THREE.Vector3(sx * spec.beam * 0.45, 2.2, z), side });
      }
    }
    for (let i = 0; i < (spec.cannons.bow || 0); i++) {
      pts.push({ pos: new THREE.Vector3((i - ((spec.cannons.bow - 1) / 2)) * 1.5, 2.4, spec.length * 0.42), side: 'bow' });
    }
    return pts;
  }

  getShipMesh(type) {
    const cached = this.glbCache.get(type);
    if (cached) {
      const clone = cached.clone(true);
      clone.userData = { ...cached.userData, cannonPoints: cached.userData.cannonPoints.map((c) => ({ pos: c.pos.clone(), side: c.side })) };
      return clone;
    }
    return buildShipMesh(type);
  }

  get generatedInfo() {
    return this.manifest ? { backend: this.manifest.engineBackend, count: Object.keys(this.manifest.entries || {}).length } : null;
  }
}

export const assets = new Assets();
