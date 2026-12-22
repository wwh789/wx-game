import { InputManager } from './core/input';
import { GameLoop } from './core/loop';
import { SceneManager } from './core/scene';
import { Screen } from './core/screen';
import { MainScene } from './scenes/mainScene';

function bootstrap(): void {
  const screen = new Screen();
  const input = new InputManager();
  const scenes = new SceneManager(screen);

  scenes.switchTo(new MainScene());

  input.subscribe((event) => {
    scenes.handleTouch(event);
  });

  screen.onResize((metrics) => {
    scenes.handleResize(metrics);
  });

  const loop = new GameLoop({
    onUpdate: (dt) => {
      scenes.update(dt);
    },
    onRender: (fps) => {
      scenes.render(fps);
    },
  });

  if (typeof wx.showShareMenu === 'function') {
    wx.showShareMenu({
      withShareTicket: false,
      menus: ['shareAppMessage', 'shareTimeline'],
    });
  }

  if (__DEV__) {
    console.log('[wx-game] started', screen.getMetrics());
  }

  loop.start();
}

bootstrap();
