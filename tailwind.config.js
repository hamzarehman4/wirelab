const plugin = require("tailwindcss/plugin");

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{js,jsx}", "./components/**/*.{js,jsx}", "./lib/markdown.js"],
  theme: {
    extend: {
      colors: {
        // WireLab's board: the navy solder mask, cyan copper, white silkscreen, gold pads.
        mask: { DEFAULT: "#14213c", deep: "#0d1729", raised: "#1b2b4b" },
        trace: { DEFAULT: "#00cffa", ink: "#00799a" },
        silk: { DEFAULT: "#eef3f9", muted: "#9fb0c9" },
        pad: "#d9b45f",
        bench: "#f3f6fa",
        line: "#dbe2ec",
        ink: { DEFAULT: "#14213c", body: "#46546b", muted: "#5b6880" }
      },
      fontFamily: {
        brand: ['"Archivo Variable"', "Archivo", "system-ui", "sans-serif"]
      }
    }
  },
  plugins: [
    // Archivo's width axis: normal text, and the wide cut used for headings.
    plugin(({ addUtilities }) =>
      addUtilities({
        ".stretch-normal": { "font-stretch": "100%" },
        ".stretch-wide": { "font-stretch": "112%" },
        ".stretch-expanded": { "font-stretch": "125%" }
      })
    )
  ]
};
