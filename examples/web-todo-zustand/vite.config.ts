import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Port 5199 is the origin the example server allows.
export default defineConfig({ plugins: [react()], server: { port: 5199, strictPort: true } });
