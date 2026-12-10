import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { SupportArtifact } from '../core/geometry/support-artifact';
import type { Vec3 } from '../core/types';

interface Props {
  artifacts: SupportArtifact[];
  supportId: string;
  onPick: (point: Vec3) => void;
}

/** Post-slicing artifact viewer. A tap on the selected support returns its local-space hit point. */
export function SupportArtifactViewer({ artifacts, supportId, onPick }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef({ artifacts, supportId, onPick });
  latest.current = { artifacts, supportId, onPick };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xeef6f7);
    const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 100000);
    camera.up.set(0, 0, 1);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    el.appendChild(renderer.domElement);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.screenSpacePanning = true;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x71808a, 1.8));
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(1, -2, 3);
    scene.add(key);

    const meshes = new Map<string, THREE.Mesh>();
    for (const artifact of latest.current.artifacts) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(artifact.mesh.positions, 3));
      geometry.setIndex(new THREE.BufferAttribute(artifact.mesh.indices, 1));
      geometry.computeVertexNormals();
      const color = artifact.role === 'support' ? 0xe58a36
        : artifact.role === 'obstacle' ? 0x477fba
          : artifact.role === 'interface' ? 0x8c73ad : 0x8b969c;
      const material = new THREE.MeshStandardMaterial({
        color, roughness: 0.72, metalness: 0.02,
        side: THREE.DoubleSide, transparent: true,
        opacity: artifact.role === 'unknown' ? 0.42 : 0.9,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.fromArray([...artifact.transformToModel]);
      mesh.matrixWorldNeedsUpdate = true;
      mesh.userData.artifactId = artifact.id;
      scene.add(mesh);
      meshes.set(artifact.id, mesh);
    }

    const bounds = new THREE.Box3();
    for (const mesh of meshes.values()) bounds.expandByObject(mesh);
    if (!bounds.isEmpty()) {
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      const radius = Math.max(size.length() * 0.5, 1);
      controls.target.copy(center);
      camera.position.copy(center).add(new THREE.Vector3(1.2, -1.6, 1.1).normalize().multiplyScalar(radius * 3.2));
      camera.near = Math.max(radius / 10000, 0.001);
      camera.far = radius * 20;
      camera.updateProjectionMatrix();
    }

    const resize = () => {
      const width = Math.max(el.clientWidth, 1);
      const height = Math.max(el.clientHeight, 1);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let down: { x: number; y: number } | null = null;
    const onDown = (event: PointerEvent) => { down = { x: event.clientX, y: event.clientY }; };
    const onUp = (event: PointerEvent) => {
      if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5) { down = null; return; }
      down = null;
      const id = latest.current.supportId;
      const selected = meshes.get(id);
      if (!selected) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObject(selected, false)[0];
      if (!hit) return;
      selected.updateMatrixWorld(true);
      const local = selected.worldToLocal(hit.point.clone());
      latest.current.onPick([local.x, local.y, local.z]);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    let frame = 0;
    const animate = () => {
      frame = requestAnimationFrame(animate);
      const selectedId = latest.current.supportId;
      for (const [id, mesh] of meshes) {
        const material = mesh.material as THREE.MeshStandardMaterial;
        material.emissive.setHex(id === selectedId ? 0x493014 : 0x000000);
        material.opacity = id === selectedId ? 1 : (mesh.userData.artifactRole === 'unknown' ? 0.35 : 0.72);
      }
      controls.update();
      renderer.render(scene, camera);
    };
    // Keep the original role opacity for non-selected meshes.
    for (const artifact of latest.current.artifacts) {
      const mesh = meshes.get(artifact.id);
      if (mesh) mesh.userData.artifactRole = artifact.role;
    }
    frame = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      controls.dispose();
      for (const mesh of meshes.values()) {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [artifacts]);

  useEffect(() => {
    // Selection styling is read from the latest ref by the render loop.
  }, [supportId]);

  return <div ref={host} className="support-artifact-viewer" aria-label="Vista 3D degli artefatti post-slicing" />;
}
