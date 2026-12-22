import type { TouchEventData } from './input';
import type { Screen, ScreenMetrics } from './screen';

export interface Scene {
  onEnter?(screen: Screen): void;
  onUpdate(dt: number): void;
  onRender(ctx: CanvasRenderingContext2D, screen: Screen, fps: number): void;
  onTouch?(event: TouchEventData): void;
  onResize?(metrics: ScreenMetrics): void;
  onExit?(): void;
}

/**
 * 轻量级场景管理器，用于在标题页、游戏主场景、结算页等之间切换。
 */
export class SceneManager {
  private current: Scene | null = null;
  private readonly screen: Screen;

  constructor(screen: Screen) {
    this.screen = screen;
  }

  public switchTo(next: Scene): void {
    this.current?.onExit?.();
    this.current = next;
    this.current.onEnter?.(this.screen);
  }

  public update(dt: number): void {
    this.current?.onUpdate(dt);
  }

  public render(fps: number): void {
    this.screen.beginFrame();
    this.current?.onRender(this.screen.ctx, this.screen, fps);
  }

  public handleTouch(event: TouchEventData): void {
    this.current?.onTouch?.(event);
  }

  public handleResize(metrics: ScreenMetrics): void {
    this.current?.onResize?.(metrics);
  }
}
