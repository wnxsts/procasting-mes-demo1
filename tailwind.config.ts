import type { Config } from "tailwindcss";

/**
 * Caspiy-MES light corporate theme.
 * Tailwind v4 reads theme primarily from globals.css @theme; this config
 * mirrors brand tokens for editor tooling / IntelliSense and content scanning.
 */
const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          navy: "#202740",
          accent: "#38A3CC",
          slate: "#516075",
        },
        surface: {
          DEFAULT: "#FFFFFF",
          muted: "#F7F8FA",
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
