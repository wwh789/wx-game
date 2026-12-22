export type TouchPhase = 'start' | 'move' | 'end' | 'cancel';

export interface TouchPoint {
  id: number;
  x: number;
  y: number;
}

export interface TouchEventData {
  phase: TouchPhase;
  /** 本次事件中发生变化的触点 */
  changedTouches: TouchPoint[];
  /** 当前屏幕上的全部有效触点 */
  touches: TouchPoint[];
  timeStamp: number;
}

export type TouchListener = (event: TouchEventData) => void;

function mapTouches(list: WechatMinigame.Touch[]): TouchPoint[] {
  return list.map((t) => ({
    id: t.identifier,
    x: t.clientX,
    y: t.clientY,
  }));
}

/**
 * 统一管理微信小游戏全局触摸输入事件。
 */
export class InputManager {
  private readonly listeners = new Set<TouchListener>();

  private readonly onStart: WechatMinigame.OnTouchStartCallback;
  private readonly onMove: WechatMinigame.OnTouchMoveCallback;
  private readonly onEnd: WechatMinigame.OnTouchEndCallback;
  private readonly onCancel: WechatMinigame.OnTouchCancelCallback;

  constructor() {
    this.onStart = (res) => this.emit('start', res);
    this.onMove = (res) => this.emit('move', res);
    this.onEnd = (res) => this.emit('end', res);
    this.onCancel = (res) => this.emit('cancel', res);

    wx.onTouchStart(this.onStart);
    wx.onTouchMove(this.onMove);
    wx.onTouchEnd(this.onEnd);
    wx.onTouchCancel(this.onCancel);
  }

  public subscribe(listener: TouchListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public destroy(): void {
    wx.offTouchStart(this.onStart);
    wx.offTouchMove(this.onMove);
    wx.offTouchEnd(this.onEnd);
    wx.offTouchCancel(this.onCancel);
    this.listeners.clear();
  }

  private emit(
    phase: TouchPhase,
    res: WechatMinigame.OnTouchStartListenerResult,
  ): void {
    if (this.listeners.size === 0) return;

    const event: TouchEventData = {
      phase,
      changedTouches: mapTouches(res.changedTouches),
      touches: mapTouches(res.touches),
      timeStamp: res.timeStamp,
    };

    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
