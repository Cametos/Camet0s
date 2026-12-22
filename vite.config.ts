import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Вся игра собирается в один HTML-файл: его можно открыть по ссылке без сервера.
export default defineConfig({ base: './', plugins: [viteSingleFile()] });
