import './style.css';
import { TreeSceneApp, type LuminaTreeController } from './scene/TreeSceneApp';

declare global {
  interface Window {
    __LUMINA_TREE__?: LuminaTreeController;
  }
}

const container = document.getElementById('app');

if (container) {
  const app = new TreeSceneApp(container);
  window.__LUMINA_TREE__ = app;

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      app.dispose();
      delete window.__LUMINA_TREE__;
    });
  }
}
