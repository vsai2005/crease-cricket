import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyProportions, FOREARM_SLIM, HEAD_SCALE, setKit, stripUnitScaleTracks } from '../apps/web/src/render/proportions';

describe('players step 2: proportions and kit', () => {
  it('drops only constant unit-scale tracks', () => {
    const clip = new THREE.AnimationClip('c', 1, [
      new THREE.VectorKeyframeTrack('Head.scale', [0, 1], [1, 1, 1, 1, 1, 1]),
      new THREE.VectorKeyframeTrack('hand_l.scale', [0, 1], [1, 1, 1, 1.2, 1.2, 1.2]),
      new THREE.QuaternionKeyframeTrack('Head.quaternion', [0], [0, 0, 0, 1]),
    ]);
    expect(stripUnitScaleTracks([clip])).toBe(1);
    expect(clip.tracks.map(t => t.name)).toEqual(['hand_l.scale', 'Head.quaternion']);
  });

  it('scales the head up and slims the forearm while the hand keeps its size', () => {
    const root = new THREE.Group(), lower = new THREE.Bone(), hand = new THREE.Bone(), head = new THREE.Bone();
    lower.name = 'lowerarm_l'; hand.name = 'hand_l'; head.name = 'Head';
    root.add(lower, head); lower.add(hand);
    expect(applyProportions(root)).toBe(3);
    expect(head.scale.x).toBe(HEAD_SCALE);
    expect(lower.scale.toArray()).toEqual([FOREARM_SLIM, 1, FOREARM_SLIM]);
    root.updateMatrixWorld(true);
    const ws = hand.getWorldScale(new THREE.Vector3());
    expect(ws.x).toBeCloseTo(1, 9); expect(ws.y).toBeCloseTo(1, 9); expect(ws.z).toBeCloseTo(1, 9);
  });

  it('tints kit for coloured play and restores the whites', () => {
    const kit = new THREE.MeshStandardMaterial({ name: 'Batter_KitWhite', color: '#e6dcc7' }), skin = new THREE.MeshStandardMaterial({ name: 'Batter_Skin', color: '#c09070' });
    const root = new THREE.Group(); root.add(new THREE.Mesh(new THREE.BoxGeometry(), [kit, skin]));
    const whites = kit.color.getHex(), skinHex = skin.color.getHex();
    setKit(root, 'coloured', 'home');
    expect(kit.color.getHex()).not.toBe(whites);
    expect(skin.color.getHex()).toBe(skinHex);
    setKit(root, 'whites', 'home');
    expect(kit.color.getHex()).toBe(whites);
    setKit(root, 'coloured', 'umpire');
    expect(kit.color.getHex()).toBe(whites);
  });

  it('dresses the umpires dark for a white ball and pale for a red one', () => {
    const shirt = new THREE.MeshStandardMaterial({ name: 'Umpire_Shirt', color: '#cfe1f5' }), trousers = new THREE.MeshStandardMaterial({ name: 'Umpire_Trousers', color: '#2b2f38' });
    const root = new THREE.Group(); root.add(new THREE.Mesh(new THREE.BoxGeometry(), [shirt, trousers]));
    const light = (c: THREE.Color) => c.getHSL({ h: 0, s: 0, l: 0 }).l, pale = light(shirt.color);
    setKit(root, 'coloured', 'umpire');
    expect(light(shirt.color)).toBeLessThan(pale / 3);
    expect('#' + trousers.color.getHexString()).toBe('#2b2f38');
    setKit(root, 'whites', 'umpire');
    expect(light(shirt.color)).toBeCloseTo(pale);
  });
});
