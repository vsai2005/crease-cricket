import { listCameraDevices, MotionController, type MotionStatus } from '../../packages/motion/index.ts';
import type { PoseFrame } from '../../packages/motion-sdk/index.ts';
import './lab.css';

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = byId<HTMLVideoElement>('camera');
const view = byId('view');
const canvas = byId<HTMLCanvasElement>('pose');
const context = canvas.getContext('2d');
const start = byId<HTMLButtonElement>('start');
const stop = byId<HTMLButtonElement>('stop');
const calibrate = byId<HTMLButtonElement>('calibrate');
const device = byId<HTMLSelectElement>('device');
const mode = byId<HTMLSelectElement>('mode');
const hand = byId<HTMLSelectElement>('hand');
const state = byId('state');
const progress = byId<HTMLProgressElement>('calibration');
const links = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [24, 26], [25, 27], [26, 28]];
const labels: Record<MotionStatus['state'], string> = {
  requesting: 'Waiting for permission', loading: 'Loading pose model', calibrating: 'Calibrating stance',
  ready: 'Tracking ready', 'tracking-lost': 'Tracking lost', error: 'Camera unavailable', stopped: 'Camera off',
};

function setText(id: string, value: string): void {
  const element = byId(id);
  if (element.textContent !== value) element.textContent = value;
}

function drawPose(frame: PoseFrame): void {
  if (!context) return;
  if (canvas.height !== video.videoHeight || canvas.width !== video.videoWidth) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    view.style.aspectRatio = `${canvas.width} / ${canvas.height}`;
  }
  context.clearRect(0, 0, canvas.width, canvas.height);
  const points = frame.landmarks;
  context.lineWidth = Math.max(2, canvas.width / 250);
  context.lineCap = 'round';
  context.strokeStyle = '#ffca65';
  const valid = (offset: number) => points[offset + 3] >= 0.5;
  for (const [from, to] of links) {
    const a = from * 4;
    const b = to * 4;
    if (!valid(a) || !valid(b)) continue;
    context.beginPath();
    context.moveTo(points[a] * canvas.width, points[a + 1] * canvas.height);
    context.lineTo(points[b] * canvas.width, points[b + 1] * canvas.height);
    context.stroke();
  }
}

function updateStatus(status: MotionStatus): void {
  const busy = status.state !== 'stopped' && status.state !== 'error';
  const active = !!video.srcObject;
  start.disabled = device.disabled = mode.disabled = hand.disabled = busy;
  stop.disabled = !busy;
  calibrate.disabled = !status.backend;
  view.dataset.active = String(active);
  if (state.textContent !== labels[status.state]) {
    state.textContent = labels[status.state];
    if (active) void refreshDevices().catch(() => undefined);
  }
  if (!active || status.state === 'tracking-lost') context?.clearRect(0, 0, canvas.width, canvas.height);
  setText('camera-light', active ? 'Camera on' : 'Camera off');
  setText('message', status.message);
  setText('calibration-text', `${Math.round(status.calibration * 100)}%`);
  setText('confidence', status.backend ? `${Math.round(status.confidence * 100)}%` : '—');
  setText('backend', status.backend === 'worker' ? 'Worker' : status.backend === 'main-thread' ? 'Browser thread' : '—');
  setText('phase', status.swingPhase ?? '—');
  progress.value = status.calibration;
}

async function refreshDevices(): Promise<void> {
  const selected = device.value;
  const cameras = await listCameraDevices();
  device.replaceChildren(new Option('System default', ''), ...cameras.filter((camera) => camera.deviceId)
    .map((camera, index) => new Option(camera.label || `Camera ${index + 1}`, camera.deviceId)));
  if (cameras.some((camera) => camera.deviceId === selected)) device.value = selected;
}

let lastDiagnostic = -Infinity;
const controller = new MotionController({
  onStatus: updateStatus,
  onDiagnostic({ frame, inferenceMs, frameAgeMs, droppedFrames }) {
    drawPose(frame);
    const now = performance.now();
    if (now - lastDiagnostic < 125) return;
    lastDiagnostic = now;
    setText('inference', `${inferenceMs.toFixed(1)} ms`);
    setText('frame-age', `${frameAgeMs.toFixed(1)} ms`);
    setText('dropped', String(droppedFrames));
  },
  onSwing(event) {
    setText('timestamp', `${Math.round(event.timestamp)} ms`);
    setText('power', `${Math.round(event.power * 100)}%`);
    setText('direction', event.direction.toFixed(2));
  },
});

start.addEventListener('click', () => {
  for (const id of ['inference', 'frame-age', 'dropped', 'timestamp', 'power', 'direction']) setText(id, '—');
  void controller.start(video, {
    handedness: hand.value === 'left' ? 'left' : 'right',
    mode: mode.value === 'full' ? 'full' : 'compact',
    deviceId: device.value || undefined,
  });
});
calibrate.addEventListener('click', () => controller.calibrate());
stop.addEventListener('click', () => controller.stop());
void refreshDevices().catch(() => undefined);
