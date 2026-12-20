import { type ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { BranchAnchor } from '../../types/scene';

interface CameraRigProps {
  focusAnchor: BranchAnchor | null;
  autoRotateEnabled: boolean;
  isModalOpen: boolean;
  reducedMotion: boolean;
  onUserInteract?: () => void;
}

const MIN_USER_DIST = 2.2;
const MAX_USER_DIST = 24.0;
const TARGET_MAX_RADIUS = 2.15;
const TARGET_MIN_Y = 0.85;
const TARGET_MAX_Y = 6.45;
const CAM_FLOOR_Y = 0.45;
const ZOOM_HIT_MAX_RADIUS = 2.25;
const ZOOM_HIT_MIN_Y = 0.75;
const ZOOM_HIT_MAX_Y = 6.55;
const FOV_DEG = 40;

// Pre-allocated scratch objects (zero per-frame heap allocations)
const _homeCamPos = new THREE.Vector3();
const _homeTarget = new THREE.Vector3();
const _desiredCamPos = new THREE.Vector3();
const _desiredTarget = new THREE.Vector3();
const _ndc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _planePoint = new THREE.Vector3();
const _plane = new THREE.Plane();
const _zoomPoint = new THREE.Vector3();
const _offset = new THREE.Vector3();
const _nextTarget = new THREE.Vector3();
const _nextCam = new THREE.Vector3();
const _panDelta = new THREE.Vector3();

function computeHomeView(aspect: number): { camPos: THREE.Vector3; target: THREE.Vector3 } {
  // FOV 40° (natural telephoto look, zero wide-angle distortion)
  // Frame tree + star topper cleanly at ~70–74% of viewport height
  const fovRad = THREE.MathUtils.degToRad(FOV_DEG);
  const tanHalfV = Math.tan(fovRad * 0.5);
  const safeAspect = Math.max(aspect, 0.35);

  const halfHeightNeeded = 5.55;
  const halfWidthNeeded = 2.9;
  const distV = halfHeightNeeded / tanHalfV;
  const distH = halfWidthNeeded / (tanHalfV * safeAspect);
  const dist = Math.min(MAX_USER_DIST, Math.max(distV, distH));

  const targetY = safeAspect < 0.78 ? 2.75 : 2.95;
  const camY = safeAspect < 0.78 ? 3.1 : 3.25;

  _homeCamPos.set(0, camY, dist);
  _homeTarget.set(0, targetY, 0);
  return { camPos: _homeCamPos, target: _homeTarget };
}

function clampTargetVec(v: THREE.Vector3): void {
  const r = Math.hypot(v.x, v.z);
  if (r > TARGET_MAX_RADIUS) {
    const s = TARGET_MAX_RADIUS / r;
    v.x *= s;
    v.z *= s;
  }
  v.y = THREE.MathUtils.clamp(v.y, TARGET_MIN_Y, TARGET_MAX_Y);
}

export function CameraRig({
  focusAnchor,
  autoRotateEnabled,
  isModalOpen,
  reducedMotion,
  onUserInteract,
}: CameraRigProps) {
  const { camera, gl, size } = useThree();
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);

  const hasInitializedRef = useRef(false);
  const hasUserMovedRef = useRef(false);
  const lastFocusRef = useRef<BranchAnchor | null>(null);
  const savedCamPosRef = useRef(new THREE.Vector3(0, 3.25, 15.25));
  const savedTargetRef = useRef(new THREE.Vector3(0, 2.95, 0));
  const hasSavedOverviewRef = useRef(false);

  const isReturningRef = useRef(false);
  const isDraggingRef = useRef(false);
  const suppressReturnRef = useRef(false);
  const elapsedRef = useRef(0);
  const lastInteractTimeRef = useRef(-10); // negative so idle auto-rotate starts smoothly on load
  const [canAutoRotate, setCanAutoRotate] = useState(true);

  // Pointer-aware zoom goal state (accumulates rapid wheel/pinch smoothly)
  const zoomGoalActiveRef = useRef(false);
  const zoomGoalCamRef = useRef(new THREE.Vector3(0, 3.25, 15.25));
  const zoomGoalTargetRef = useRef(new THREE.Vector3(0, 2.95, 0));
  const pinchRef = useRef<{ dist: number; midX: number; midY: number } | null>(null);

  const isModalOpenRef = useRef(isModalOpen);
  isModalOpenRef.current = isModalOpen;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const onUserInteractRef = useRef(onUserInteract);
  onUserInteractRef.current = onUserInteract;
  const focusAnchorRef = useRef(focusAnchor);
  focusAnchorRef.current = focusAnchor;
  const aspect = size.height > 0 ? size.width / size.height : 1.6;
  const aspectRef = useRef(aspect);
  aspectRef.current = aspect;

  // Disable built-in OrbitControls 2-finger pinch so custom midpoint zoom/pan owns it cleanly
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.touches.ONE = THREE.TOUCH.ROTATE;
    controls.touches.TWO = undefined as unknown as THREE.TOUCH;
  }, []);

  // Initialize home framing and adapt cleanly on viewport resize before user drags
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    if (hasInitializedRef.current && (hasUserMovedRef.current || focusAnchor)) return;

    const { camPos, target } = computeHomeView(aspect);
    camera.position.copy(camPos);
    controls.target.copy(target);
    savedCamPosRef.current.copy(camPos);
    savedTargetRef.current.copy(target);
    zoomGoalCamRef.current.copy(camPos);
    zoomGoalTargetRef.current.copy(target);
    controls.update();
    hasInitializedRef.current = true;
  }, [aspect, camera, focusAnchor]);

  // React to focusAnchor transitions (enter focus, switch anchor, exit back to saved overview)
  useEffect(() => {
    const controls = controlsRef.current;
    const prev = lastFocusRef.current;
    lastFocusRef.current = focusAnchor;

    if (focusAnchor) {
      suppressReturnRef.current = false;
      zoomGoalActiveRef.current = false;
      // Save overview position only when transitioning from unfocused -> focused
      if (!prev && !hasSavedOverviewRef.current) {
        savedCamPosRef.current.copy(camera.position);
        if (controls) {
          savedTargetRef.current.copy(controls.target);
        } else {
          savedTargetRef.current.copy(computeHomeView(aspect).target);
        }
        hasSavedOverviewRef.current = true;
      }
      isReturningRef.current = false;
      setCanAutoRotate(false);
    } else if (prev) {
      if (suppressReturnRef.current) {
        // User manually dragged/zoomed away from auto-focused letter — stay right where they aimed
        suppressReturnRef.current = false;
        isReturningRef.current = false;
        hasSavedOverviewRef.current = false;
      } else {
        // Returning smoothly from letter modal close to prior overview
        isReturningRef.current = true;
      }
    }
  }, [aspect, camera, focusAnchor]);

  const markUserInteraction = useCallback(() => {
    hasUserMovedRef.current = true;
    isReturningRef.current = false;
    lastInteractTimeRef.current = elapsedRef.current;
    setCanAutoRotate(false);
    if (focusAnchorRef.current) {
      suppressReturnRef.current = true;
    }
    onUserInteractRef.current?.();
  }, []);

  const handleStart = useCallback(() => {
    isDraggingRef.current = true;
    zoomGoalActiveRef.current = false;
    markUserInteraction();
  }, [markUserInteraction]);

  const handleEnd = useCallback(() => {
    isDraggingRef.current = false;
    lastInteractTimeRef.current = elapsedRef.current;
    if (!focusAnchorRef.current) {
      hasSavedOverviewRef.current = false;
    }
  }, []);

  // Attach pointer-aware wheel zoom & 2-finger pinch-zoom/pan directly on the canvas
  useEffect(() => {
    const dom = gl.domElement;

    const computeZoomPoint = (
      clientX: number,
      clientY: number,
      refTarget: THREE.Vector3,
      refDist: number,
      out: THREE.Vector3,
    ) => {
      const rect = dom.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        out.copy(refTarget);
        return;
      }
      _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_ndc, camera);
      camera.getWorldDirection(_camForward);

      // Plane shifted slightly toward the camera so cursor picks front branch shell & envelopes
      _planePoint.copy(refTarget).addScaledVector(_camForward, -Math.min(1.1, refDist * 0.14));
      _plane.setFromNormalAndCoplanarPoint(_camForward, _planePoint);

      const hit = _raycaster.ray.intersectPlane(_plane, out);
      if (!hit) {
        out.copy(refTarget);
        return;
      }

      const r = Math.hypot(out.x, out.z);
      if (r > ZOOM_HIT_MAX_RADIUS) {
        const s = ZOOM_HIT_MAX_RADIUS / r;
        out.x *= s;
        out.z *= s;
      }
      out.y = THREE.MathUtils.clamp(out.y, ZOOM_HIT_MIN_Y, ZOOM_HIT_MAX_Y);
    };

    const applyZoomStep = (clientX: number, clientY: number, scale: number) => {
      const controls = controlsRef.current;
      if (!controls) return;

      const baseTarget = zoomGoalActiveRef.current ? zoomGoalTargetRef.current : controls.target;
      const baseCam = zoomGoalActiveRef.current ? zoomGoalCamRef.current : camera.position;

      _offset.subVectors(baseCam, baseTarget);
      const curDist = _offset.length();
      if (curDist < 1e-4) return;

      const nextDist = THREE.MathUtils.clamp(curDist * scale, MIN_USER_DIST, MAX_USER_DIST);
      if (Math.abs(nextDist - curDist) < 1e-4) return;
      const ratio = nextDist / curDist;

      computeZoomPoint(clientX, clientY, baseTarget, curDist, _zoomPoint);

      if (ratio < 1) {
        // Zoom IN toward the cursor / pinch midpoint so corner letters stay locked under pointer
        _nextTarget.copy(baseTarget).lerp(_zoomPoint, 1 - ratio);
      } else {
        // Zoom OUT smoothly recentering back toward the home framing target
        const home = computeHomeView(aspectRef.current);
        const homeDist = home.camPos.distanceTo(home.target);
        const recenterT =
          THREE.MathUtils.clamp((nextDist - curDist) / Math.max(1.2, homeDist - curDist), 0, 1) *
          0.85;
        _nextTarget.copy(baseTarget).lerp(home.target, recenterT);
      }

      clampTargetVec(_nextTarget);
      _nextCam.copy(_nextTarget).addScaledVector(_offset, ratio);
      if (_nextCam.y < CAM_FLOOR_Y) {
        _nextCam.y = CAM_FLOOR_Y;
      }

      zoomGoalTargetRef.current.copy(_nextTarget);
      zoomGoalCamRef.current.copy(_nextCam);
      zoomGoalActiveRef.current = true;

      if (reducedMotionRef.current) {
        camera.position.copy(_nextCam);
        controls.target.copy(_nextTarget);
        zoomGoalActiveRef.current = false;
        controls.update();
      }
    };

    const applyTwoFingerPan = (dxPx: number, dyPx: number) => {
      const controls = controlsRef.current;
      if (!controls || (Math.abs(dxPx) < 0.01 && Math.abs(dyPx) < 0.01)) return;

      const baseTarget = zoomGoalActiveRef.current ? zoomGoalTargetRef.current : controls.target;
      const baseCam = zoomGoalActiveRef.current ? zoomGoalCamRef.current : camera.position;
      const dist = baseCam.distanceTo(baseTarget);
      const viewportH = Math.max(1, dom.getBoundingClientRect().height);
      const worldPerPx = (2 * dist * Math.tan(THREE.MathUtils.degToRad(FOV_DEG) * 0.5)) / viewportH;

      camera.getWorldDirection(_camForward);
      _camRight.crossVectors(_camForward, camera.up).normalize();
      _camUp.crossVectors(_camRight, _camForward).normalize();

      _panDelta
        .set(0, 0, 0)
        .addScaledVector(_camRight, -dxPx * worldPerPx)
        .addScaledVector(_camUp, dyPx * worldPerPx);

      _nextTarget.copy(baseTarget).add(_panDelta);
      clampTargetVec(_nextTarget);
      _panDelta.subVectors(_nextTarget, baseTarget);

      _nextCam.copy(baseCam).add(_panDelta);
      if (_nextCam.y < CAM_FLOOR_Y) {
        _nextCam.y = CAM_FLOOR_Y;
      }

      zoomGoalTargetRef.current.copy(_nextTarget);
      zoomGoalCamRef.current.copy(_nextCam);
      zoomGoalActiveRef.current = true;

      if (reducedMotionRef.current) {
        camera.position.copy(_nextCam);
        controls.target.copy(_nextTarget);
        zoomGoalActiveRef.current = false;
        controls.update();
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (isModalOpenRef.current) return;
      e.preventDefault();
      markUserInteraction();

      const rawDelta =
        e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 100 : e.deltaY;
      const clampedDelta = THREE.MathUtils.clamp(rawDelta, -120, 120);
      if (Math.abs(clampedDelta) < 0.01) return;

      const scale = Math.exp(clampedDelta * 0.00145);
      applyZoomStep(e.clientX, e.clientY, scale);
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (isModalOpenRef.current) return;
      if (e.touches.length === 2) {
        const a = e.touches[0];
        const b = e.touches[1];
        pinchRef.current = {
          dist: Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY),
          midX: (a.clientX + b.clientX) * 0.5,
          midY: (a.clientY + b.clientY) * 0.5,
        };
        markUserInteraction();
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (isModalOpenRef.current) return;
      if (e.touches.length === 2 && pinchRef.current) {
        e.preventDefault();
        const a = e.touches[0];
        const b = e.touches[1];
        const curDist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
        const curMidX = (a.clientX + b.clientX) * 0.5;
        const curMidY = (a.clientY + b.clientY) * 0.5;

        const prev = pinchRef.current;
        if (prev.dist > 10 && curDist > 10) {
          const scale = THREE.MathUtils.clamp(prev.dist / curDist, 0.72, 1.38);
          applyZoomStep(curMidX, curMidY, scale);
        }
        applyTwoFingerPan(curMidX - prev.midX, curMidY - prev.midY);

        pinchRef.current = {
          dist: curDist,
          midX: curMidX,
          midY: curMidY,
        };
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchRef.current = null;
      }
    };

    dom.addEventListener('wheel', handleWheel, { passive: false });
    dom.addEventListener('touchstart', handleTouchStart, { passive: true });
    dom.addEventListener('touchmove', handleTouchMove, { passive: false });
    dom.addEventListener('touchend', handleTouchEnd, { passive: true });
    dom.addEventListener('touchcancel', handleTouchEnd, { passive: true });

    return () => {
      dom.removeEventListener('wheel', handleWheel);
      dom.removeEventListener('touchstart', handleTouchStart);
      dom.removeEventListener('touchmove', handleTouchMove);
      dom.removeEventListener('touchend', handleTouchEnd);
      dom.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [camera, gl.domElement, markUserInteraction]);

  useFrame((_state, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;

    const dt = Math.min(delta, 0.05);
    elapsedRef.current += dt;

    // Keep OrbitControls minDistance synchronized during close-up & return glides vs free explore
    const targetMinDist = focusAnchor || isReturningRef.current ? 0.78 : MIN_USER_DIST;
    if (controls.minDistance !== targetMinDist) {
      controls.minDistance = targetMinDist;
    }

    // 1. Focus glide onto hanging envelope (lifted slightly so hanging tag clears bottom banner)
    if (focusAnchor) {
      _desiredTarget.set(
        focusAnchor.position[0],
        focusAnchor.position[1] - 0.14,
        focusAnchor.position[2],
      );
      _desiredCamPos.set(
        focusAnchor.position[0] + focusAnchor.outwardDir[0] * 1.38,
        Math.max(0.65, focusAnchor.position[1] + focusAnchor.outwardDir[1] * 1.38 - 0.08),
        focusAnchor.position[2] + focusAnchor.outwardDir[2] * 1.38,
      );

      if (reducedMotion) {
        camera.position.copy(_desiredCamPos);
        controls.target.copy(_desiredTarget);
      } else {
        const lambda = 4.6;
        const alpha = 1 - Math.exp(-lambda * dt);
        camera.position.lerp(_desiredCamPos, alpha);
        controls.target.lerp(_desiredTarget, alpha);
      }
      controls.update();
      return;
    }

    // 2. Smooth return glide back to saved user/home overview
    if (isReturningRef.current && !isDraggingRef.current) {
      if (reducedMotion) {
        camera.position.copy(savedCamPosRef.current);
        controls.target.copy(savedTargetRef.current);
        isReturningRef.current = false;
        hasSavedOverviewRef.current = false;
      } else {
        const lambda = 3.8;
        const alpha = 1 - Math.exp(-lambda * dt);
        camera.position.lerp(savedCamPosRef.current, alpha);
        controls.target.lerp(savedTargetRef.current, alpha);

        const posDone = camera.position.distanceToSquared(savedCamPosRef.current) < 0.0012;
        const targetDone = controls.target.distanceToSquared(savedTargetRef.current) < 0.0012;
        if (posDone && targetDone) {
          camera.position.copy(savedCamPosRef.current);
          controls.target.copy(savedTargetRef.current);
          isReturningRef.current = false;
          hasSavedOverviewRef.current = false;
        }
      }
      controls.update();
    } else if (zoomGoalActiveRef.current && !isDraggingRef.current) {
      // 3. Smooth pointer-aware zoom-to-cursor / pinch interpolation
      const lambda = 11.5;
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-lambda * dt);
      camera.position.lerp(zoomGoalCamRef.current, alpha);
      controls.target.lerp(zoomGoalTargetRef.current, alpha);

      if (camera.position.y < CAM_FLOOR_Y) {
        camera.position.y = CAM_FLOOR_Y;
      }

      const posDone = camera.position.distanceToSquared(zoomGoalCamRef.current) < 0.0004;
      const targetDone = controls.target.distanceToSquared(zoomGoalTargetRef.current) < 0.0004;
      if (posDone && targetDone) {
        camera.position.copy(zoomGoalCamRef.current);
        controls.target.copy(zoomGoalTargetRef.current);
        zoomGoalActiveRef.current = false;
      }
      controls.update();
    } else {
      // Keep right-drag / Shift pan anchored cleanly around the tree volume
      clampTargetVec(controls.target);
      if (camera.position.y < CAM_FLOOR_Y) {
        camera.position.y = CAM_FLOOR_Y;
      }
    }

    // 4. Resume slow idle auto-rotate smoothly after 6s idle
    const idleReady =
      autoRotateEnabled &&
      !isModalOpen &&
      !reducedMotion &&
      !isDraggingRef.current &&
      !isReturningRef.current &&
      !zoomGoalActiveRef.current &&
      elapsedRef.current - lastInteractTimeRef.current >= 6.0;

    if (idleReady !== canAutoRotate) {
      setCanAutoRotate(idleReady);
    }
  });

  const minDistance = focusAnchor || isReturningRef.current ? 0.78 : MIN_USER_DIST;
  const shouldAutoRotate =
    autoRotateEnabled && !isModalOpen && !reducedMotion && !focusAnchor && canAutoRotate;

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableZoom={false}
      enablePan
      screenSpacePanning
      enableDamping
      dampingFactor={0.055}
      minPolarAngle={Math.PI * 0.22}
      maxPolarAngle={Math.PI * 0.56}
      minDistance={minDistance}
      maxDistance={MAX_USER_DIST}
      autoRotate={shouldAutoRotate}
      autoRotateSpeed={0.28}
      onStart={handleStart}
      onEnd={handleEnd}
    />
  );
}
