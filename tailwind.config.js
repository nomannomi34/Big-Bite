/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        pos: {
          bg: '#FFFFFF',
          primary: '#1769E8', // Royal Blue
          success: '#16B957', // Fresh Green
          warning: '#FF9418', // Bright Orange
          danger: '#EF4444',  // Red
          purple: '#7B45D9',  // Purple
          text: '#1E293B',    // Dark Navy
          sidebar: '#F8FAFC', 
        }
      },
    },
  },
  plugins: [],
};