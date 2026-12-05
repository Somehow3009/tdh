import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/app/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        tdh: {
          50: "#eff8f4",
          100: "#dcefe5",
          200: "#bfdfce",
          300: "#91c8ae",
          400: "#5eaa88",
          500: "#378b68",
          600: "#267253",
          700: "#1e5b44",
          800: "#194938",
          900: "#153c2f",
        },
        tdhAccent: {
          50: "#fff7ed",
          100: "#ffedd5",
          200: "#fed7aa",
          300: "#fdba74",
          400: "#fb923c",
          500: "#ea7a24",
          600: "#c65e1b",
          700: "#9e471a",
          800: "#7f3b1b",
          900: "#683319",
        },
      },
    },
  },
  plugins: [],
};

export default config;
