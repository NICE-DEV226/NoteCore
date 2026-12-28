import { mount } from 'svelte';
import App from './App.svelte';
import './fonts.css';
import './app.css';
import { lang } from './lib/i18n.ts';
import { installLinkGuard } from './lib/utils/links';

document.documentElement.lang = lang;
installLinkGuard();

const app = mount(App, {
  target: document.getElementById('app') as HTMLElement
});

export default app;
