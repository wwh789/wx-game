export interface SafeAreaInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ScreenMetrics {
  /** 逻辑宽度 (px) */
  width: number;
  /** 逻辑高度 (px) */
  height: number;
  /** 设备像素比 */
  dpr: number;
  /** 安全区域边距（适配刘海屏与底部指示条） */
  safeArea: SafeAreaInsets;
}

type ResizeListener = (metrics: ScreenMetrics) => void;

function readWindowMetrics(): ScreenMetrics {
  const info =
    typeof wx.getWindowInfo === 'function'
      ? wx.getWindowInfo()
      : wx.getSystemInfoSync();

  const width = info.windowWidth;
  const height = info.windowHeight;
  const dpr = Math.min(info.pixelRatio || 1, 3);
  const rawSafe = info.safeArea;

  const safeArea: SafeAreaInsets = rawSafe
    ? {
        top: Math.max(0, rawSafe.top),
        right: Math.max(0, width - rawSafe.right),
        bottom: Math.max(0, height - rawSafe.bottom),
        left: Math.max(0, rawSafe.left),
      }
    : { top: 0, right: 0, bottom: 0, left: 0 };

  return { width, height, dpr, safeArea };
}

/**
 * 管理微信小游戏唯一的主屏 Canvas 与高清 DPR 缩放。
 * 注意：在微信小游戏中，首次调用 wx.createCanvas() 创建的是主屏画布，
 * 后续调用创建的均为离屏画布，因此应由 Screen 统一持有主画布。
 */
export class Screen {
  public readonly canvas: WechatMinigame.Canvas;
  public readonly ctx: CanvasRenderingContext2D;

  private metrics: ScreenMetrics;
  private readonly resizeListeners = new Set<ResizeListener>();
  private readonly handleWindowResize: () => void;

  constructor() {
    this.canvas = wx.createCanvas();
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire 2D rendering context from main canvas');
    }
    this.ctx = ctx;

    this.metrics = readWindowMetrics();
    this.applyCanvasResolution();

    this.handleWindowResize = () => {
      this.metrics = readWindowMetrics();
      this.applyCanvasResolution();
      for (const listener of this.resizeListeners) {
        listener(this.metrics);
      }
    };

    if (typeof wx.onWindowResize === 'function') {
      wx.onWindowResize(this.handleWindowResize);
    }
  }

  public get width(): number {
    return this.metrics.width;
  }

  public get height(): number {
    return this.metrics.height;
  }

  public get dpr(): number {
    return this.metrics.dpr;
  }

  public get safeArea(): SafeAreaInsets {
    return this.metrics.safeArea;
  }

  public getMetrics(): ScreenMetrics {
    return this.metrics;
  }

  public onResize(listener: ResizeListener): () => void {
    this.resizeListeners.add(listener);
    return () => {
      this.resizeListeners.delete(listener);
    };
  }

  /** 每帧渲染前重置 DPR 变换矩阵并清空画布 */
  public beginFrame(): void {
    const { dpr, width, height } = this.metrics;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.clearRect(0, 0, width, height);
  }

  public destroy(): void {
    if (typeof wx.offWindowResize === 'function') {
      wx.offWindowResize(this.handleWindowResize);
    }
    this.resizeListeners.clear();
  }

  private applyCanvasResolution(): void {
    const { width, height, dpr } = this.metrics;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
}
