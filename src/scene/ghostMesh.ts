import * as THREE from 'three';

export interface GhostCarMesh {
  group: THREE.Group;
  setPose: (x: number, y: number, z: number, yaw: number, roadPitch: number) => void;
  setVisible: (visible: boolean) => void;
  setOpacity: (opacity: number) => void;
  dispose: () => void;
}

/**
 * Lightweight holographic translucent GT3 silhouette for Time-Trial Ghost replay.
 * Uses zero shadows and depthWrite:false so it never occludes the real car or track.
 */
export function buildGhostCarMesh(): GhostCarMesh {
  const group = new THREE.Group();
  group.visible = false;

  const geos: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };

  const bodyMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  const wireMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    wireframe: true,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const tailMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });

  // Sculpted extruded GT3 side profile (facing +Z)
  const shape = new THREE.Shape();
  shape.moveTo(-2.22, 0.22);
  shape.lineTo(2.24, 0.20);
  shape.lineTo(2.30, 0.38);
  shape.lineTo(2.04, 0.64);
  shape.lineTo(1.16, 0.80);
  shape.lineTo(0.42, 0.88);
  shape.lineTo(-1.35, 0.88);
  shape.lineTo(-2.16, 0.78);
  shape.lineTo(-2.26, 0.42);
  shape.closePath();

  const bodyGeo = trackGeo(
    new THREE.ExtrudeGeometry(shape, {
      depth: 1.88,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 2,
      curveSegments: 4,
    }),
  );
  bodyGeo.translate(0, 0, -0.94);
  bodyGeo.rotateY(-Math.PI / 2);

  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  const bodyWire = new THREE.Mesh(bodyGeo, wireMat);
  group.add(bodyMesh, bodyWire);

  // Sleek cockpit canopy
  const canopyGeo = trackGeo(new THREE.BoxGeometry(1.42, 0.36, 1.82));
  const canopyMesh = new THREE.Mesh(canopyGeo, bodyMat);
  canopyMesh.position.set(0, 1.04, -0.18);
  group.add(canopyMesh);

  // Rear GT3 wing
  const wingGeo = trackGeo(new THREE.BoxGeometry(1.94, 0.06, 0.38));
  const wingMesh = new THREE.Mesh(wingGeo, tailMat);
  wingMesh.position.set(0, 1.18, -2.06);
  group.add(wingMesh);

  // Rear light bar marker for clear distance reading from behind
  const rearBarGeo = trackGeo(new THREE.BoxGeometry(1.68, 0.09, 0.05));
  const rearBar = new THREE.Mesh(rearBarGeo, tailMat);
  rearBar.position.set(0, 0.70, -2.28);
  group.add(rearBar);

  // 4 simple ghost wheels
  const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.34, 0.34, 0.28, 12));
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelCoords: ReadonlyArray<[number, number, number]> = [
    [0.92, 0.34, 1.38],
    [-0.92, 0.34, 1.38],
    [0.92, 0.34, -1.36],
    [-0.92, 0.34, -1.36],
  ];
  for (const [wx, wy, wz] of wheelCoords) {
    const wm = new THREE.Mesh(wheelGeo, wireMat);
    wm.position.set(wx, wy, wz);
    group.add(wm);
  }

  group.traverse((obj) => {
    obj.castShadow = false;
    obj.receiveShadow = false;
    obj.renderOrder = 3;
  });

  return {
    group,
    setPose: (x, y, z, yaw, roadPitch) => {
      group.position.set(x, y, z);
      group.rotation.set(roadPitch, yaw, 0, 'YXZ');
    },
    setVisible: (visible) => {
      group.visible = visible;
    },
    setOpacity: (opacity) => {
      bodyMat.opacity = opacity;
      wireMat.opacity = opacity * 1.18;
      tailMat.opacity = Math.min(0.85, opacity * 2.1);
    },
    dispose: () => {
      geos.forEach((g) => g.dispose());
      bodyMat.dispose();
      wireMat.dispose();
      tailMat.dispose();
    },
  };
}
