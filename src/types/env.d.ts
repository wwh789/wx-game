/** 编译期注入的开发模式标记（production 构建为 false） */
declare const __DEV__: boolean;

declare namespace WechatMinigame {
  interface Canvas {
    getContext(
      contextType: '2d',
      contextAttributes?: ContextAttributes,
    ): CanvasRenderingContext2D | null;
    getContext(
      contextType: 'webgl',
      contextAttributes?: ContextAttributes,
    ): WebGLRenderingContext | null;
    getContext(
      contextType: 'webgl2',
      contextAttributes?: ContextAttributes,
    ): WebGL2RenderingContext | null;
  }
}
