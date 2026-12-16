/**
 * Realistic players plan step 3: the bat is carried by the top hand; the bottom hand's grip socket is pinned just
 * below it on the handle by three's CCDIKSolver, run after the mixer and the posture / reach solve (poses.ts
 * seatBottomHand). The chain is upperarm -> lowerarm -> hand, the effector the hand's grip socket, the target an
 * unskinned helper bone placed at the bottom-hand point on the handle every frame.
 */
import * as THREE from 'three';
import { CCDIKSolver, type IK } from 'three/addons/animation/CCDIKSolver.js';

export const GRIP_TOLERANCE = 0.02; // m: a hand further than this from its handle point is off the bat

export class BottomHandIk {
  private readonly target = new THREE.Bone();
  private readonly solver: CCDIKSolver;
  private readonly effector: THREE.Object3D;

  /** `bone(name)` looks up a rig bone; `side` is the bottom hand ('r' for a right-handed batter). */
  constructor(private readonly root: THREE.Object3D, bone: (name: string) => THREE.Object3D, side: 'l' | 'r') {
    this.target.name = 'IK_BottomGrip';
    root.add(this.target);
    const upper = bone(`upperarm_${side}`), lower = bone(`lowerarm_${side}`), hand = bone(`hand_${side}`);
    this.effector = bone(side === 'r' ? 'Socket_BatGrip' : 'Socket_BatGrip_L');
    const bones = [upper, lower, hand, this.effector, this.target] as THREE.Bone[];
    const ik: IK = { target: 4, effector: 3, iteration: 6, links: [{ index: 2 }, { index: 1 }, { index: 0 }] };
    // CCDIKSolver only reads mesh.skeleton.bones: a light proxy keeps the helper bone out of the skinned skeleton.
    this.solver = new CCDIKSolver({ skeleton: { bones } } as unknown as THREE.SkinnedMesh, [ik]);
  }

  /** Pin the bottom hand's socket onto `targetWorld` (world space). Returns the remaining distance (m). */
  solve(targetWorld: THREE.Vector3): number {
    this.target.position.copy(this.root.worldToLocal(targetWorld.clone()));
    this.target.updateWorldMatrix(true, false);
    this.effector.updateWorldMatrix(true, false);
    this.solver.update();
    return this.effector.getWorldPosition(new THREE.Vector3()).distanceTo(targetWorld);
  }

  dispose() { this.target.removeFromParent(); }
}
