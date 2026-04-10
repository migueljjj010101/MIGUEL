/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { motion, AnimatePresence } from 'motion/react';

const CITY_SIZE = 100;
const INITIAL_HOLE_RADIUS = 1.5;
const GROWTH_FACTOR = 0.15;
const GAME_DURATION = 600; // 10 minutes

interface GameObject {
  mesh: THREE.Mesh;
  size: number;
  points: number;
  isConsumed: boolean;
  velocity?: THREE.Vector3;
}

interface Particle {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
}

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [score, setScore] = useState(0);
  const [holeSize, setHoleSize] = useState(1);
  const [isGameOver, setIsGameOver] = useState(false);
  const [gameStarted, setGameStarted] = useState(false);
  const [timeLeft, setTimeLeft] = useState(GAME_DURATION);

  // Three.js Refs
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const holeRef = useRef<THREE.Mesh | null>(null);
  const holeGlowRef = useRef<THREE.Mesh | null>(null);
  const objectsRef = useRef<GameObject[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const clockRef = useRef(new THREE.Clock());
  const holeRadiusRef = useRef(INITIAL_HOLE_RADIUS);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Input Refs
  const keysRef = useRef<Record<string, boolean>>({});

  useEffect(() => {
    if (gameStarted && !isGameOver) {
      timerRef.current = setInterval(() => {
        setTimeLeft(prev => {
          if (prev <= 1) {
            setIsGameOver(true);
            if (timerRef.current) clearInterval(timerRef.current);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [gameStarted, isGameOver]);

  useEffect(() => {
    if (!containerRef.current) return;

    // Scene Setup
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a); // Deep dark blue
    scene.fog = new THREE.FogExp2(0x0f172a, 0.015);
    sceneRef.current = scene;

    // Camera Setup
    const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 20, 20);
    camera.lookAt(0, 0, 0);
    cameraRef.current = camera;

    // Renderer Setup
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    containerRef.current.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0x87ceeb, 0x0f172a, 0.6);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xffffff, 1.0);
    sunLight.position.set(50, 100, 50);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.left = -100;
    sunLight.shadow.camera.right = 100;
    sunLight.shadow.camera.top = 100;
    sunLight.shadow.camera.bottom = -100;
    scene.add(sunLight);

    // Ground
    const createRoadTexture = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext('2d')!;
      
      // 1. Fill with Sidewalk/Block color (The area where buildings are)
      ctx.fillStyle = '#444444'; 
      ctx.fillRect(0, 0, 512, 512);
      
      // 2. Draw Road Asphalt at the edges (shared with adjacent tiles)
      // Each tile contributes half a road (approx 4 units out of 40)
      const roadWidth = 60; // in pixels (approx 4.6 units)
      ctx.fillStyle = '#222222';
      
      // Horizontal roads (top and bottom edges)
      ctx.fillRect(0, 0, 512, roadWidth);
      ctx.fillRect(0, 512 - roadWidth, 512, roadWidth);
      
      // Vertical roads (left and right edges)
      ctx.fillRect(0, 0, roadWidth, 512);
      ctx.fillRect(512 - roadWidth, 0, roadWidth, 512);

      // 3. Road Lines (Yellow dashed lines at the very center of the roads)
      // Since roads are at the edges, the center of the road is the edge of the tile
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 6;
      ctx.setLineDash([20, 20]);
      
      // Top edge line
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(512, 0); ctx.stroke();
      // Bottom edge line
      ctx.beginPath(); ctx.moveTo(0, 512); ctx.lineTo(512, 512); ctx.stroke();
      // Left edge line
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 512); ctx.stroke();
      // Right edge line
      ctx.beginPath(); ctx.moveTo(512, 0); ctx.lineTo(512, 512); ctx.stroke();

      const texture = new THREE.CanvasTexture(canvas);
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(5, 5);
      return texture;
    };

    const groundGeo = new THREE.PlaneGeometry(CITY_SIZE * 2, CITY_SIZE * 2);
    const groundMat = new THREE.MeshStandardMaterial({ 
      color: 0xffffff,
      map: createRoadTexture()
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // The Hole
    const holeGeo = new THREE.RingGeometry(0, INITIAL_HOLE_RADIUS, 64);
    const holeMat = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });
    const hole = new THREE.Mesh(holeGeo, holeMat);
    hole.rotation.x = -Math.PI / 2;
    hole.position.y = 0.02;
    scene.add(hole);
    holeRef.current = hole;

    // Hole Glow
    const glowGeo = new THREE.RingGeometry(INITIAL_HOLE_RADIUS, INITIAL_HOLE_RADIUS * 1.2, 64);
    const glowMat = new THREE.MeshBasicMaterial({ 
      color: 0x3b82f6, 
      transparent: true, 
      opacity: 0.4, 
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending
    });
    const glow = new THREE.Mesh(glowGeo, glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.021;
    scene.add(glow);
    holeGlowRef.current = glow;

    // Particle Helper
    const createParticle = (pos: THREE.Vector3, color: number) => {
      const pGeo = new THREE.BoxGeometry(0.2, 0.2, 0.2);
      const pMat = new THREE.MeshBasicMaterial({ color: color });
      const pMesh = new THREE.Mesh(pGeo, pMat);
      pMesh.position.copy(pos);
      scene.add(pMesh);
      
      particlesRef.current.push({
        mesh: pMesh,
        velocity: new THREE.Vector3(
          (Math.random() - 0.5) * 5,
          Math.random() * 5 + 2,
          (Math.random() - 0.5) * 5
        ),
        life: 1.0
      });
    };

    // Generate City
    const generateCity = () => {
      const buildingColors = [0xcccccc, 0xaaaaaa, 0x888888, 0x666666, 0x444444];
      
      // Helper for window texture
      const createWindowTexture = (color: number) => {
        const canvas = document.createElement('canvas');
        canvas.width = 128;
        canvas.height = 128;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
        ctx.fillRect(0, 0, 128, 128);
        
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = 0.3;
        for (let y = 10; y < 120; y += 20) {
          for (let x = 10; x < 120; x += 20) {
            ctx.fillRect(x, y, 10, 10);
          }
        }
        const texture = new THREE.CanvasTexture(canvas);
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(1, 4);
        return texture;
      };

      const GRID_STEP = 40;
      const BOUNDS = CITY_SIZE;

      for (let x = -BOUNDS + GRID_STEP/2; x < BOUNDS; x += GRID_STEP) {
        for (let z = -BOUNDS + GRID_STEP/2; z < BOUNDS; z += GRID_STEP) {
          // Skip center
          if (Math.sqrt(x*x + z*z) < 15) continue;

          // 1. Place ONE building per block (centered)
          const isSkyscraper = Math.random() > 0.8;
          const w = isSkyscraper ? (12 + Math.random() * 6) : (8 + Math.random() * 8);
          const h = isSkyscraper ? (60 + Math.random() * 60) : (10 + Math.random() * 25);
          const d = isSkyscraper ? (12 + Math.random() * 6) : (8 + Math.random() * 8);
          const color = isSkyscraper ? 0x111111 : buildingColors[Math.floor(Math.random() * buildingColors.length)];
          
          const geo = new THREE.BoxGeometry(w, h, d);
          const mat = new THREE.MeshStandardMaterial({ 
            color: color,
            map: createWindowTexture(color)
          });
          const mesh = new THREE.Mesh(geo, mat);
          
          // Position building exactly in the center of the quadra
          mesh.position.set(x, h / 2, z);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          scene.add(mesh);
          
          objectsRef.current.push({ 
            mesh, 
            size: Math.max(w, d), 
            points: isSkyscraper ? 5000 : Math.floor(h * 20), 
            isConsumed: false 
          });

          // 2. Place props in a pattern (Sidewalks/Perimeter)
          const SIDEWALK_OFFSET = 13;
          const corners = [
            { x: -SIDEWALK_OFFSET, z: -SIDEWALK_OFFSET },
            { x: SIDEWALK_OFFSET, z: -SIDEWALK_OFFSET },
            { x: -SIDEWALK_OFFSET, z: SIDEWALK_OFFSET },
            { x: SIDEWALK_OFFSET, z: SIDEWALK_OFFSET }
          ];

          corners.forEach(corner => {
            // Corner Trees
            const trunkGeo = new THREE.CylinderGeometry(0.3, 0.4, 2);
            const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5d4037 });
            const trunk = new THREE.Mesh(trunkGeo, trunkMat);
            trunk.position.y = 1;
            const leavesGeo = new THREE.ConeGeometry(1.8, 4, 8);
            const leavesMat = new THREE.MeshStandardMaterial({ color: 0x2e7d32 });
            const leaves = new THREE.Mesh(leavesGeo, leavesMat);
            leaves.position.y = 4;
            const geo = new THREE.BoxGeometry(3, 6, 3);
            const mat = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0 });
            const pMesh = new THREE.Mesh(geo, mat);
            pMesh.add(trunk);
            pMesh.add(leaves);
            pMesh.position.set(x + corner.x, 0, z + corner.z);
            pMesh.castShadow = true;
            pMesh.receiveShadow = true;
            scene.add(pMesh);
            objectsRef.current.push({ mesh: pMesh, size: 2.5, points: 30, isConsumed: false });
          });

          // People and Lights along the edges
          for (let k = 0; k < 4; k++) {
            const edgePos = (Math.random() * 20 - 10);
            const side = Math.floor(Math.random() * 4);
            let pX = 0, pZ = 0;
            
            if (side === 0) { pX = edgePos; pZ = -SIDEWALK_OFFSET; }
            else if (side === 1) { pX = edgePos; pZ = SIDEWALK_OFFSET; }
            else if (side === 2) { pX = -SIDEWALK_OFFSET; pZ = edgePos; }
            else { pX = SIDEWALK_OFFSET; pZ = edgePos; }

            // Person (Improved)
            const bodyColor = Math.random() * 0xffffff;
            const bodyGeo = new THREE.BoxGeometry(0.4, 0.6, 0.2);
            const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor });
            const body = new THREE.Mesh(bodyGeo, bodyMat);
            body.position.y = 0.8;

            const headGeo = new THREE.SphereGeometry(0.2);
            const headMat = new THREE.MeshStandardMaterial({ color: 0xffdbac });
            const head = new THREE.Mesh(headGeo, headMat);
            head.position.y = 1.3;

            // Legs
            const legGeo = new THREE.BoxGeometry(0.15, 0.5, 0.15);
            const legMat = new THREE.MeshStandardMaterial({ color: 0x333333 });
            const legL = new THREE.Mesh(legGeo, legMat);
            legL.position.set(-0.1, 0.25, 0);
            const legR = new THREE.Mesh(legGeo, legMat);
            legR.position.set(0.1, 0.25, 0);

            // Arms
            const armGeo = new THREE.BoxGeometry(0.1, 0.4, 0.1);
            const armMat = new THREE.MeshStandardMaterial({ color: 0xffdbac });
            const armL = new THREE.Mesh(armGeo, armMat);
            armL.position.set(-0.25, 0.8, 0);
            const armR = new THREE.Mesh(armGeo, armMat);
            armR.position.set(0.25, 0.8, 0);

            const pGeo = new THREE.BoxGeometry(0.8, 1.8, 0.6);
            const pMat = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0 });
            const person = new THREE.Mesh(pGeo, pMat);
            person.add(body);
            person.add(head);
            person.add(legL);
            person.add(legR);
            person.add(armL);
            person.add(armR);
            person.position.set(x + pX, 0, z + pZ);
            person.castShadow = true;

            // Set velocity for people (slower than cars)
            const personSpeed = 1 + Math.random() * 2;
            const personVelocity = new THREE.Vector3(0, 0, 0);
            if (side === 0 || side === 1) {
              personVelocity.x = (Math.random() > 0.5 ? 1 : -1) * personSpeed;
              person.rotation.y = personVelocity.x > 0 ? Math.PI / 2 : -Math.PI / 2;
            } else {
              personVelocity.z = (Math.random() > 0.5 ? 1 : -1) * personSpeed;
              person.rotation.y = personVelocity.z > 0 ? 0 : Math.PI;
            }

            scene.add(person);
            objectsRef.current.push({ 
              mesh: person, 
              size: 0.6, 
              points: 15, 
              isConsumed: false,
              velocity: personVelocity 
            });

            // Light
            const poleGeo = new THREE.CylinderGeometry(0.15, 0.15, 6);
            const poleMat = new THREE.MeshStandardMaterial({ color: 0x333333 });
            const pole = new THREE.Mesh(poleGeo, poleMat);
            pole.position.y = 3;
            const lightGeo = new THREE.BoxGeometry(1.2, 0.3, 0.6);
            const lightMat = new THREE.MeshStandardMaterial({ color: 0xffff00, emissive: 0xffff00 });
            const light = new THREE.Mesh(lightGeo, lightMat);
            light.position.set(0.5, 6, 0);
            const lGeo = new THREE.BoxGeometry(1.5, 6.2, 1.5);
            const lMat = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0 });
            const streetLight = new THREE.Mesh(lGeo, lMat);
            streetLight.add(pole);
            streetLight.add(light);
            // Position light slightly offset from person but still on sidewalk
            const lOffset = 2;
            let lX = pX, lZ = pZ;
            if (side === 0 || side === 1) lX += lOffset;
            else lZ += lOffset;
            
            streetLight.position.set(x + lX, 0, z + lZ);
            streetLight.castShadow = true;
            scene.add(streetLight);
            objectsRef.current.push({ mesh: streetLight, size: 1.8, points: 50, isConsumed: false });
          }

          // Cars parked/moving on the roads
          // Roads are at boundaries: x +/- 20 or z +/- 20
          for (let k = 0; k < 4; k++) {
            const side = k; // 0: Top, 1: Bottom, 2: Left, 3: Right
            const edgePos = (Math.random() * 30 - 15);
            let pX = 0, pZ = 0;
            const ROAD_OFFSET = 20; // Exactly on the road line
            
            if (side === 0) { pX = edgePos; pZ = -ROAD_OFFSET; }
            else if (side === 1) { pX = edgePos; pZ = ROAD_OFFSET; }
            else if (side === 2) { pX = -ROAD_OFFSET; pZ = edgePos; }
            else { pX = ROAD_OFFSET; pZ = edgePos; }

            // Car (Improved)
            const isBus = Math.random() > 0.8;
            const carColor = Math.random() * 0xffffff;
            const cw = isBus ? 2.5 : 1.8;
            const ch = isBus ? 2.2 : 0.8;
            const cd = isBus ? 7 : 3.5;
            
            const bodyGeo = new THREE.BoxGeometry(cw, ch, cd);
            const bodyMat = new THREE.MeshStandardMaterial({ color: carColor });
            const carBody = new THREE.Mesh(bodyGeo, bodyMat);
            carBody.position.y = ch / 2 + 0.3; // Raised for wheels

            // Cabin for car
            if (!isBus) {
              const cabinGeo = new THREE.BoxGeometry(cw * 0.9, 0.6, cd * 0.5);
              const cabinMat = new THREE.MeshStandardMaterial({ color: 0x333333 });
              const cabin = new THREE.Mesh(cabinGeo, cabinMat);
              cabin.position.set(0, ch + 0.3, -0.2);
              carBody.add(cabin);
            }

            // Wheels
            const wheelGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.4, 16);
            const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111111 });
            const wheelPositions = [
              { x: cw/2, y: 0.3, z: cd/2.5 },
              { x: -cw/2, y: 0.3, z: cd/2.5 },
              { x: cw/2, y: 0.3, z: -cd/2.5 },
              { x: -cw/2, y: 0.3, z: -cd/2.5 }
            ];

            const carGroup = new THREE.Group();
            carGroup.add(carBody);

            wheelPositions.forEach(pos => {
              const wheel = new THREE.Mesh(wheelGeo, wheelMat);
              wheel.rotation.z = Math.PI / 2;
              wheel.position.set(pos.x, pos.y, pos.z);
              carGroup.add(wheel);
            });

            // Headlights
            const lightGeo = new THREE.BoxGeometry(0.4, 0.2, 0.1);
            const lightMat = new THREE.MeshStandardMaterial({ color: 0xffffcc, emissive: 0xffffcc });
            const lightL = new THREE.Mesh(lightGeo, lightMat);
            lightL.position.set(cw/3, ch/2 + 0.3, cd/2);
            const lightR = new THREE.Mesh(lightGeo, lightMat);
            lightR.position.set(-cw/3, ch/2 + 0.3, cd/2);
            carGroup.add(lightL);
            carGroup.add(lightR);

            const pGeo = new THREE.BoxGeometry(cw + 0.5, ch + 1.5, cd + 0.5);
            const pMat = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0 });
            const car = new THREE.Mesh(pGeo, pMat);
            car.add(carGroup);
            car.position.set(x + pX, 0, z + pZ);
            car.castShadow = true;
            
            // Set velocity for cars (stay on roads)
            const carSpeed = 8 + Math.random() * 12;
            const velocity = new THREE.Vector3(0, 0, 0);
            if (side === 0 || side === 1) {
              velocity.x = (side === 0 ? 1 : -1) * carSpeed;
              car.rotation.y = velocity.x > 0 ? Math.PI / 2 : -Math.PI / 2;
            } else {
              velocity.z = (side === 2 ? -1 : 1) * carSpeed;
              car.rotation.y = velocity.z > 0 ? 0 : Math.PI;
            }

            scene.add(car);
            objectsRef.current.push({ 
              mesh: car, 
              size: isBus ? 4.5 : 2.5, 
              points: isBus ? 250 : 80, 
              isConsumed: false,
              velocity: velocity
            });
          }
        }
      }
    };

    generateCity();

    // Event Listeners
    const handleKeyDown = (e: KeyboardEvent) => keysRef.current[e.code] = true;
    const handleKeyUp = (e: KeyboardEvent) => keysRef.current[e.code] = false;
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    const handleResize = () => {
      if (!cameraRef.current || !rendererRef.current) return;
      cameraRef.current.aspect = window.innerWidth / window.innerHeight;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    // Game Loop
    const animate = () => {
      if (isGameOver) return;
      requestAnimationFrame(animate);
      const delta = clockRef.current.getDelta();

      if (gameStarted && holeRef.current && cameraRef.current) {
        // Movement
        const speed = 114;
        const moveX = (keysRef.current['KeyD'] ? 1 : 0) - (keysRef.current['KeyA'] ? 1 : 0);
        const moveZ = (keysRef.current['KeyS'] ? 1 : 0) - (keysRef.current['KeyW'] ? 1 : 0);

        if (moveX !== 0 || moveZ !== 0) {
          const vector = new THREE.Vector3(moveX, 0, moveZ).normalize().multiplyScalar(speed * delta);
          holeRef.current.position.add(vector);
          
          // Keep in bounds
          holeRef.current.position.x = Math.max(-CITY_SIZE, Math.min(CITY_SIZE, holeRef.current.position.x));
          holeRef.current.position.z = Math.max(-CITY_SIZE, Math.min(CITY_SIZE, holeRef.current.position.z));
        }

        // Camera Follow
        const targetCamPos = holeRef.current.position.clone().add(new THREE.Vector3(0, 15 + holeRadiusRef.current * 2, 10 + holeRadiusRef.current * 2));
        cameraRef.current.position.lerp(targetCamPos, 0.1);
        cameraRef.current.lookAt(holeRef.current.position);

        // Consuming Logic
        const holePos = holeRef.current.position;
        const currentRadius = holeRadiusRef.current;

        // Update Glow Visual
        if (holeGlowRef.current) {
          const scale = currentRadius / INITIAL_HOLE_RADIUS;
          holeGlowRef.current.scale.set(scale, scale, 1);
          holeGlowRef.current.position.copy(holeRef.current.position);
          holeGlowRef.current.position.y = 0.021;
          holeGlowRef.current.material.opacity = 0.3 + Math.sin(Date.now() * 0.01) * 0.1;
        }

        // Update Particles
        particlesRef.current.forEach((p, index) => {
          p.mesh.position.add(p.velocity.clone().multiplyScalar(delta));
          p.velocity.y -= 9.8 * delta; // Gravity
          p.life -= delta * 1.5;
          p.mesh.scale.setScalar(p.life);
          if (p.life <= 0) {
            scene.remove(p.mesh);
            particlesRef.current.splice(index, 1);
          }
        });

        objectsRef.current.forEach(obj => {
          if (obj.isConsumed) return;

          // Move objects with velocity
          if (obj.velocity) {
            obj.mesh.position.add(obj.velocity.clone().multiplyScalar(delta));
            
            // Walking animation for people
            if (obj.points === 15) {
              const time = Date.now() * 0.01;
              obj.mesh.children.forEach((child, i) => {
                // Legs are children 2 and 3 (legL, legR)
                if (i === 2 || i === 3) {
                  child.rotation.x = Math.sin(time + (i === 2 ? 0 : Math.PI)) * 0.5;
                }
              });
            }

            // Wrap around city bounds
            if (obj.mesh.position.x > CITY_SIZE) obj.mesh.position.x = -CITY_SIZE;
            if (obj.mesh.position.x < -CITY_SIZE) obj.mesh.position.x = CITY_SIZE;
            if (obj.mesh.position.z > CITY_SIZE) obj.mesh.position.z = -CITY_SIZE;
            if (obj.mesh.position.z < -CITY_SIZE) obj.mesh.position.z = CITY_SIZE;
          }

          const dist = holePos.distanceTo(obj.mesh.position);
          
          // If inside hole and object is smaller than hole
          if (dist < currentRadius * 0.9 && obj.size < currentRadius * 1.8) {
            obj.isConsumed = true;
            setScore(s => s + obj.points);
            
            // Spawn particles
            for (let i = 0; i < 5; i++) {
              createParticle(obj.mesh.position, (obj.mesh.material as THREE.MeshStandardMaterial).color.getHex());
            }

            // Growth
            const growth = GROWTH_FACTOR * (obj.size / currentRadius);
            holeRadiusRef.current += growth;
            setHoleSize(holeRadiusRef.current);
            
            // Update hole visual
            if (holeRef.current) {
              holeRef.current.scale.set(holeRadiusRef.current / INITIAL_HOLE_RADIUS, holeRadiusRef.current / INITIAL_HOLE_RADIUS, 1);
            }

            // Fall animation (Improved)
            const fall = () => {
              obj.mesh.position.y -= 1.2;
              obj.mesh.scale.multiplyScalar(0.9);
              obj.mesh.rotation.x += 0.2;
              obj.mesh.rotation.z += 0.2;
              if (obj.mesh.position.y > -20) {
                requestAnimationFrame(fall);
              } else {
                scene.remove(obj.mesh);
              }
            };
            fall();
          }
        });
      }

      rendererRef.current?.render(scene, cameraRef.current!);
    };

    animate();

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('resize', handleResize);
      renderer.dispose();
      if (containerRef.current) containerRef.current.innerHTML = '';
    };
  }, [isGameOver, gameStarted]);

  const startGame = () => {
    setScore(0);
    setTimeLeft(GAME_DURATION);
    setIsGameOver(false);
    setGameStarted(true);
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="relative w-full h-screen overflow-hidden bg-slate-950 font-sans">
      <div ref={containerRef} className="absolute inset-0" />

      {/* UI Overlay */}
      <div className="absolute inset-0 pointer-events-none">
        {/* HUD */}
        <div className="absolute top-6 left-6 right-6 flex justify-between items-start">
          <div className="flex flex-col gap-2">
            <motion.div 
              key={score}
              initial={{ scale: 1.2, color: '#60a5fa' }}
              animate={{ scale: 1, color: '#ffffff' }}
              className="bg-black/40 backdrop-blur-xl px-8 py-4 rounded-3xl border border-white/10 shadow-2xl"
            >
              <div className="text-slate-400 text-[10px] font-black uppercase tracking-[0.2em]">Score</div>
              <div className="text-white text-4xl font-black tabular-nums leading-none">{score}</div>
            </motion.div>
            
            <div className="bg-black/40 backdrop-blur-xl px-6 py-2 rounded-2xl border border-white/10 inline-flex items-center gap-3">
              <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
              <div className="text-blue-400 text-sm font-bold tabular-nums">{holeSize.toFixed(2)}m</div>
            </div>
          </div>

          <div className="bg-black/40 backdrop-blur-xl px-8 py-4 rounded-3xl border border-white/10 shadow-2xl text-center min-w-[120px]">
            <div className="text-slate-400 text-[10px] font-black uppercase tracking-[0.2em] mb-1">Time Left</div>
            <div className={`text-3xl font-black tabular-nums leading-none ${timeLeft < 10 ? 'text-red-500 animate-pulse' : 'text-white'}`}>
              {formatTime(timeLeft)}
            </div>
          </div>
        </div>

        {/* Start Screen */}
        <AnimatePresence>
          {!gameStarted && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 flex items-center justify-center bg-slate-950/80 backdrop-blur-md pointer-events-auto"
            >
              <div className="text-center p-16 bg-slate-900/50 rounded-[60px] border border-white/10 shadow-2xl max-w-lg">
                <motion.div
                  initial={{ y: 20 }}
                  animate={{ y: 0 }}
                  className="mb-8"
                >
                  <h1 className="text-8xl font-black text-white mb-2 tracking-tighter leading-none">CITY<br/><span className="text-blue-500">HOLE</span></h1>
                  <div className="h-1 w-24 bg-blue-600 mx-auto rounded-full" />
                </motion.div>
                
                <p className="text-slate-400 text-lg mb-12 max-w-xs mx-auto">Engula tudo o que for menor que você para se tornar o maior buraco da cidade!</p>
                
                <div className="grid grid-cols-2 gap-6 mb-12">
                  <div className="bg-white/5 p-6 rounded-3xl border border-white/5">
                    <div className="text-blue-400 text-2xl font-black mb-1">WASD</div>
                    <div className="text-xs text-slate-500 font-bold uppercase tracking-widest">Mover</div>
                  </div>
                  <div className="bg-white/5 p-6 rounded-3xl border border-white/5">
                    <div className="text-blue-400 text-2xl font-black mb-1">2 MIN</div>
                    <div className="text-xs text-slate-500 font-bold uppercase tracking-widest">Tempo</div>
                  </div>
                </div>

                <button
                  onClick={startGame}
                  className="w-full py-6 bg-blue-600 hover:bg-blue-500 text-white font-black rounded-3xl transition-all active:scale-95 shadow-2xl shadow-blue-600/40 cursor-pointer text-2xl uppercase tracking-widest"
                >
                  Iniciar Partida
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Game Over Screen */}
        <AnimatePresence>
          {isGameOver && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="absolute inset-0 flex items-center justify-center bg-slate-950/90 backdrop-blur-xl pointer-events-auto"
            >
              <div className="text-center p-16 bg-slate-900 rounded-[60px] border border-white/20 shadow-2xl max-w-md">
                <h2 className="text-5xl font-black text-white mb-2 tracking-tighter">TEMPO ESGOTADO!</h2>
                <div className="text-blue-500 text-xl font-bold mb-12 uppercase tracking-[0.3em]">Fim de Jogo</div>
                
                <div className="bg-white/5 p-10 rounded-[40px] border border-white/5 mb-12">
                  <div className="text-slate-400 text-xs font-black uppercase tracking-widest mb-2">Pontuação Final</div>
                  <div className="text-white text-7xl font-black tracking-tighter">{score}</div>
                </div>

                <button
                  onClick={() => window.location.reload()}
                  className="w-full py-6 bg-white text-black font-black rounded-3xl transition-all hover:bg-slate-200 active:scale-95 text-xl uppercase tracking-widest"
                >
                  Jogar Novamente
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Crosshair / Center Indicator (Optional) */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-1 h-1 bg-white/20 rounded-full" />
      </div>

      <style>{`
        body { margin: 0; overflow: hidden; }
        canvas { display: block; }
      `}</style>
    </div>
  );
}

