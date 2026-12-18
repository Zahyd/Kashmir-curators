import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      fontFamily: {
        display: ["'Outfit'", "sans-serif"],
        editorial: ["'Playfair Display'", "'Cormorant Garamond'", "Georgia", "serif"],
        sans: ["'Plus Jakarta Sans'", "sans-serif"],
      },
      fontSize: {
        xs: ["0.725rem", { lineHeight: "1rem" }],
        sm: ["0.825rem", { lineHeight: "1.25rem" }],
        base: ["0.925rem", { lineHeight: "1.5rem" }],
        lg: ["1.05rem", { lineHeight: "1.75rem" }],
        xl: ["1.15rem", { lineHeight: "1.75rem" }],
        "2xl": ["1.35rem", { lineHeight: "2rem" }],
        "3xl": ["1.6rem", { lineHeight: "2.25rem" }],
        "4xl": ["1.95rem", { lineHeight: "2.5rem" }],
        "5xl": ["2.4rem", { lineHeight: "1" }],
        "6xl": ["3rem", { lineHeight: "1" }],
        "7xl": ["3.6rem", { lineHeight: "1" }],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
        kashmir: {
          teal: "hsl(var(--kashmir-teal))",
          "teal-light": "hsl(var(--kashmir-teal-light))",
          gold: "hsl(var(--kashmir-gold))",
          "gold-light": "hsl(var(--kashmir-gold-light))",
          snow: "hsl(var(--kashmir-snow))",
          pine: "hsl(var(--kashmir-pine))",
          lake: "hsl(var(--kashmir-lake))",
          earth: "hsl(var(--kashmir-earth))",
        },
        daylight: {
          canvas: "#F8F8F9",
          card: "#FFFFFF",
          navy: "#111439",
          slate: "#4A5568",
          muted: "#718096",
          border: "#E2E8F0",
        },
        marketplace: {
          ivory: "#FAF7F2",
          sand: "#F3EDE2",
          border: "#E7E2D8",
          pine: "#14362B",
          "pine-dark": "#0C231B",
          saffron: "#D9822B",
          "saffron-hover": "#C06E1E",
          ink: "#111827",
          muted: "#4B5563",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      boxShadow: {
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
        gold: "var(--shadow-gold)",
        teal: "var(--shadow-teal)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        shimmer: "shimmer 2s infinite linear",
      },
      backgroundImage: {
        shimmer: "linear-gradient(90deg, transparent, hsl(var(--muted) / 0.5), transparent)",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
} satisfies Config;
