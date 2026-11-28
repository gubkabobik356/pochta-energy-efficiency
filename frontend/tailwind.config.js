/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        pochta: {
          blue: "#0055A6",
          dark: "#003B73",
          light: "#E6F0FA",
        },
      },
    },
  },
  plugins: [],
};
