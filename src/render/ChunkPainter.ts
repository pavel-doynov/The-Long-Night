import Phaser from 'phaser';

/** Not a power of two on purpose: those textures wrap at the edges, which bleeds a dark line into the seam. */
const CHUNK = 2000;
/** Chunks overlap by this many px so no seam shows between them when the camera is between pixels. */
const OVERLAP = 4;

/**
 * Paints a large static picture (a level's ground) into a few big render textures.
 * Stamps are queued and then drawn per chunk in one batch: stamping one at a time flushes the
 * GPU batch on every call and takes seconds.
 */
export class ChunkPainter {
  private readonly chunks: Phaser.GameObjects.RenderTexture[] = [];
  private readonly queue: { key: string; frame?: string; x: number; y: number; reach: number; cfg: Phaser.Types.Textures.StampConfig }[] = [];

  constructor(scene: Phaser.Scene, area: { left: number; right: number; top: number; bottom: number }, background: number) {
    for (let y = area.top; y < area.bottom; y += CHUNK - OVERLAP) {
      for (let x = area.left; x < area.right; x += CHUNK - OVERLAP) {
        const rt = scene.add
          .renderTexture(x, y, Math.min(CHUNK, area.right - x), Math.min(CHUNK, area.bottom - y))
          .setOrigin(0, 0)
          .setDepth(0);
        rt.fill(background, 1);
        this.chunks.push(rt);
      }
    }
  }

  /** Queue a stamp. `reach` is how far from its centre it can draw, px. */
  stamp(key: string, x: number, y: number, reach: number, cfg: Phaser.Types.Textures.StampConfig, frame?: string): void {
    this.queue.push({ key, frame, x, y, reach, cfg: { ...cfg, skipBatch: true } });
  }

  paint(): void {
    for (const rt of this.chunks) {
      rt.beginDraw();
      for (const q of this.queue) {
        if (q.x + q.reach < rt.x || q.x - q.reach > rt.x + rt.width || q.y + q.reach < rt.y || q.y - q.reach > rt.y + rt.height) continue;
        rt.stamp(q.key, q.frame, q.x - rt.x, q.y - rt.y, q.cfg);
      }
      rt.endDraw();
    }
    this.queue.length = 0;
  }
}
