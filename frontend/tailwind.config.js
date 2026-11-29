/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        pochta: {
          blue: "#0055A5",
          dark: "#003B73",
          accent: "#0A74DA",
          sky: "#38A1F3",
          light: "#E6F0FA",
          lighter: "#F2F7FD",
        },
      },
      fontFamily: {
        sans: [
          "Inter",
          "-apple-system",
          "BlinkMacSystemFont",
          '"Segoe UI"',
          "Roboto",
          "sans-serif",
        ],
      },
      boxShadow: {
        card: "0 1px 3px 0 rgba(0, 59, 115, 0.06), 0 1px 2px -1px rgba(0, 59, 115, 0.04)",
        "card-hover":
          "0 10px 25px -5px rgba(0, 85, 165, 0.1), 0 4px 10px -6px rgba(0, 85, 165, 0.06)",
      },
    },
  },
  plugins: [],
};
