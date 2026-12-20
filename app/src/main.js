import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/instrument-sans';
import './styles.css';
import { mount } from 'svelte';
import App from './App.svelte';

mount(App, { target: document.getElementById('app') });
