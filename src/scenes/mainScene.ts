import type { TouchEventData } from '../core/input';
import type { Scene } from '../core/scene';
import type { Screen, ScreenMetrics } from '../core/screen';

interface Ripple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
}

/**
 * 示例主场景：演示高清 Canvas 渲染、安全区适配、平滑跟随与触摸波纹。
 * 开始正式开发时可直接替换或扩展此类。
 */
export class MainScene implements Scene {
  private orbX = 0;
  private orbY = 0;
  private targetX = 0;
  private targetY = 0;
  private elapsed = 0;
  private tapCount = 0;
  private readonly ripples: Ripple[] = [];

  public onEnter(screen: Screen): void {
    this.orbX = screen.width / 2;
    this.orbY = screen.height / 2;
    this.targetX = this.orbX;
    this.targetY = this.orbY;
  }

  public onResize(metrics: ScreenMetrics): void {
    this.targetX = Math.min(this.targetX, metrics.width);
    this.targetY = Math.min(this.targetY, metrics.height);
  }

  public onTouch(event: TouchEventData): void {
    const primary = event.changedTouches[0];
    if (!primary) return;

    if (event.phase === 'start' || event.phase === 'move') {
      this.targetX = primary.x;
      this.targetY = primary.y;
    }

    if (event.phase === 'start') {
      this.tapCount += 1;
      this.ripples.push({
        x: primary.x,
        y: primary.y,
        radius: 12,
        maxRadius: 96,
        alpha: 0.9,
      });
    }
  }

  public onUpdate(dt: number): void {
    this.elapsed += dt;

    // 帧率无关的指数平滑插值
    const follow = 1 - Math.exp(-10 * dt);
    this.orbX += (this.targetX - this.orbX) * follow;
    this.orbY += (this.targetY - this.orbY) * follow;

    for (let i = this.ripples.length - 1; i >= 0; i -= 1) {
      const r = this.ripples[i];
      r.radius += 180 * dt;
      r.alpha = Math.max(0, 1 - r.radius / r.maxRadius);
      if (r.radius >= r.maxRadius) {
        this.ripples.splice(i, 1);
      }
    }
  }

  public onRender(
    ctx: CanvasRenderingContext2D,
    screen: Screen,
    fps: number,
  ): void {
    const { width, height, safeArea } = screen;

    // 1. 背景渐变
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, '#0f172a');
    bg.addColorStop(1, '#1e293b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // 2. 背景网格
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    const gridSize = 40;
    ctx.beginPath();
    for (let x = gridSize; x < width; x += gridSize) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = gridSize; y < height; y += gridSize) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    // 3. 触摸波纹
    for (const r of this.ripples) {
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(56, 189, 248, ${r.alpha.toFixed(3)})`;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // 4. 呼吸光球
    const pulse = 26 + Math.sin(this.elapsed * 3.5) * 4;
    const glow = ctx.createRadialGradient(
      this.orbX,
      this.orbY,
      4,
      this.orbX,
      this.orbY,
      pulse * 2.4,
    );
    glow.addColorStop(0, 'rgba(56, 189, 248, 0.95)');
    glow.addColorStop(0.45, 'rgba(59, 130, 246, 0.35)');
    glow.addColorStop(1, 'rgba(59, 130, 246, 0)');

    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(this.orbX, this.orbY, pulse * 2.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.arc(this.orbX, this.orbY, pulse * 0.45, 0, Math.PI * 2);
    ctx.fill();

    // 5. 顶部安全区标题与提示
    const topY = safeArea.top + 36;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('WX Game Starter', width / 2, topY);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '14px sans-serif';
    ctx.fillText(
      `点击或拖动屏幕测试交互 · 点击次数: ${this.tapCount}`,
      width / 2,
      topY + 30,
    );

    // 6. 开发模式 FPS 指示
    if (__DEV__) {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#38bdf8';
      ctx.font = '12px monospace';
      ctx.fillText(
        `FPS: ${fps} | ${Math.round(width)}x${Math.round(height)} @${screen.dpr}x`,
        Math.max(12, safeArea.left + 12),
        Math.max(12, safeArea.top + 8),
      );
    }
  }
}
