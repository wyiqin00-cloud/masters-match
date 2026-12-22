import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Warm vintage kraft / postcard rag paper (calm, literary, timeless)
        paper: {
          DEFAULT: "#F4ECDD",
          light: "#FAF6EE",
          card: "#FCF9F2",
          well: "#EAE0CC",
          dark: "#DDD0B8",
        },
        // Deep risograph teal-charcoal ink
        ink: {
          DEFAULT: "#17323B",
          secondary: "#415A61",
          muted: "#6B7E82",
          faint: "#94A2A3",
        },
        rule: {
          DEFAULT: "#DED2BC",
          strong: "#C8B89C",
        },
        // Primary accent: Prussian teal-navy (matches Edinburgh risograph illustration!)
        oxford: {
          DEFAULT: "#134957",
          hover: "#0E3843",
          soft: "#E4EFF1",
          border: "#B7CFD4",
        },
        // Secondary risograph accent: Poppy vermilion red (domes, stamps, thistle tips)
        vermilion: {
          DEFAULT: "#C93B3B",
          soft: "#F9E7E5",
          border: "#E6BBB7",
        },
        // Warm ochre / vintage brass
        brass: {
          DEFAULT: "#A6732D",
          soft: "#F6EBD7",
          border: "#DFC89F",
        },
        // Soft sage lawn green
        sage: {
          DEFAULT: "#5E8B52",
          soft: "#E7F0E4",
        },
        status: {
          pass: "#2F6F4E",
          passBg: "#E6F2EB",
          fail: "#B83535",
          failBg: "#F9E8E6",
          pending: "#9C6B20",
          pendingBg: "#F8EED9",
          na: "#5F6F73",
          naBg: "#EAE4D8",
        },
      },
      fontFamily: {
        display: [
          "var(--font-cn-display)",
          "var(--font-rounded)",
          "var(--font-sans)",
          "'PingFang SC'",
          "sans-serif",
        ],
        serif: [
          "var(--font-cn-display)",
          "var(--font-rounded)",
          "var(--font-sans)",
          "'PingFang SC'",
          "sans-serif",
        ],
        sans: [
          "var(--font-cn-ui)",
          "var(--font-sans)",
          "var(--font-rounded)",
          "'PingFang SC'",
          "sans-serif",
        ],
        mono: [
          "var(--font-cn-ui)",
          "var(--font-sans)",
          "ui-rounded",
          "sans-serif",
        ],
      },
      boxShadow: {
        paper:
          "0 1px 2px rgba(23, 50, 59, 0.04), 0 8px 24px -14px rgba(23, 50, 59, 0.14)",
        drawer: "-12px 0 42px -12px rgba(23, 50, 59, 0.16)",
        float:
          "0 16px 44px -14px rgba(23, 50, 59, 0.18), 0 2px 6px rgba(23, 50, 59, 0.05)",
        glow: "0 10px 30px -12px rgba(19, 73, 87, 0.25)",
      },
      borderRadius: {
        "4xl": "2rem",
      },
    },
  },
  plugins: [],
};

export default config;
