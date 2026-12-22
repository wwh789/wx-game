export interface LoopCallbacks {
  /** 每帧逻辑更新，dt 为距离上一帧的秒数（已限制上限防止切后台跳帧） */
  onUpdate: (dt: number) => void;
  /** 每帧画面渲染 */
  onRender: (fps: number) => void;
}

const MAX_DELTA_SECONDS = 0.05;

/**
 * 基于 requestAnimationFrame 的游戏主循环，自动响应微信前后台切换（onHide / onShow）。
 */
export class GameLoop {
  private readonly callbacks: LoopCallbacks;
  private rafId: number | null = null;
  private running = false;
  private pausedByHide = false;
  private lastTime = 0;

  private fps = 60;
  private fpsFrames = 0;
  private fpsAccum = 0;

  private readonly handleShow: () => void;
  private readonly handleHide: () => void;

  constructor(callbacks: LoopCallbacks) {
    this.callbacks = callbacks;

    this.handleHide = () => {
      if (this.running) {
        this.pausedByHide = true;
        this.stopFrame();
      }
    };

    this.handleShow = () => {
      if (this.running && this.pausedByHide) {
        this.pausedByHide = false;
        this.lastTime = Date.now();
        this.scheduleNextFrame();
      }
    };

    wx.onHide(this.handleHide);
    wx.onShow(this.handleShow);
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.pausedByHide = false;
    this.lastTime = Date.now();
    this.scheduleNextFrame();
  }

  public stop(): void {
    this.running = false;
    this.pausedByHide = false;
    this.stopFrame();
  }

  public destroy(): void {
    this.stop();
    wx.offHide(this.handleHide);
    wx.offShow(this.handleShow);
  }

  private scheduleNextFrame(): void {
    this.rafId = requestAnimationFrame(this.tick);
  }

  private stopFrame(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private readonly tick = (): void => {
    if (!this.running || this.pausedByHide) return;

    const now = Date.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;

    const dt = Math.max(0, Math.min(rawDt, MAX_DELTA_SECONDS));

    this.fpsFrames += 1;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }

    this.callbacks.onUpdate(dt);
    this.callbacks.onRender(this.fps);

    this.scheduleNextFrame();
  };
}
