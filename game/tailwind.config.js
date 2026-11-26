/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      // Earth palette: moss = player, terracotta = AI, ochre = selection / preview.
      colors: {
        ground: '#2E2419',
        bark: '#3B2F23',
        sand: '#E8DCC7',
        oat: '#D4B895',
        clay: '#B08B6E',
        sage: '#8B9D83',
        moss: '#606C38',
        terracotta: '#C66B3D',
        ochre: '#C08E3A',
      },
      fontFamily: {
        // IM Fell: 17th-century English book types. Korean falls through to Nanum Myeongjo.
        serif: ['"IM Fell English"', '"Nanum Myeongjo"', 'serif'],
        display: ['"IM Fell English SC"', '"Nanum Myeongjo"', 'serif'],
        // IM Fell only has old-style figures (a 1 reads like an I); numbers use lining figures.
        num: ['"Nanum Myeongjo"', 'serif'],
      },
      boxShadow: {
        // Soft, warm drop shadows: things rest on a table rather than glow.
        rest: '0 2px 0 rgba(46, 36, 25, 0.55), 0 8px 20px rgba(20, 14, 8, 0.35)',
        sunk: 'inset 0 2px 6px rgba(46, 36, 25, 0.45)',
        board: '0 0 0 6px #3B2F23, 0 0 0 7px #B08B6E, 0 18px 40px rgba(20, 14, 8, 0.55)',
      },
      keyframes: {
        pop: {
          '0%': { transform: 'scale(0.94)', opacity: '0' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
      },
      animation: {
        pop: 'pop 0.4s ease-out',
      },
    },
  },
  plugins: [],
}
