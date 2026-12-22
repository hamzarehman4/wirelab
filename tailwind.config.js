const plugin = require("tailwindcss/plugin");

/** A colour from app/globals.css, which holds the light and the dark value under one name. */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
const scale = (name, steps) => Object.fromEntries(steps.map((n) => [n, v(`${name}-${n}`)]));
const STEPS = [50, 100, 200, 400, 500, 600, 700, 800, 900, 950];

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{js,jsx}", "./components/**/*.{js,jsx}", "./lib/markdown.js"],
  theme: {
    extend: {
      colors: {
        // WireLab's board: the navy solder mask, cyan copper, white silkscreen, gold pads.
        mask: { DEFAULT: "#14213c", deep: "#0d1729", raised: "#1b2b4b" },
        trace: { DEFAULT: "#00cffa", ink: v("accent") },
        silk: { DEFAULT: "#eef3f9", muted: "#9fb0c9" },
        pad: "#d9b45f",
        // These follow the theme.
        surface: v("surface"),
        bench: v("bench"),
        line: v("line"),
        ink: { DEFAULT: v("ink"), body: v("ink-body"), muted: v("ink-muted") },
        accent: { DEFAULT: v("accent"), soft: v("accent-soft") },
        slate: scale("slate", [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]),
        rose: scale("rose", STEPS),
        amber: scale("amber", STEPS),
        emerald: scale("emerald", STEPS),
        blue: scale("blue", [50, 100, 200, 400, 500, 600, 700])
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
