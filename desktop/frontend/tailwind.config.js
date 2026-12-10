export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        mocha: {
          bg: "#0c0a09",
          surface: "#141210",
          elevated: "#1d1916",
          border: "#24201c",
          bordervisible: "#322c27",
          primary: "#ede5da",
          secondary: "#b8aea1",
          muted: "#82776c",
          dim: "#544c44",
          gold: "#c9a86c",
          goldbright: "#e8c98a",
          success: "#8abf8a",
          danger: "#d47c6b",
        },
      },
      fontFamily: {
        ui: ["Outfit", "Plus Jakarta Sans", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "monospace"],
        serif: ["Lora", "Georgia", "serif"],
      },
    },
  },
  plugins: [],
};
