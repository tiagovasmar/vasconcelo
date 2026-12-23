/**
 * Personaje del asistente: dibujo ORIGINAL en SVG hecho para la tienda (vendedor con gorra y auriculares).
 * No es ni imita a un personaje de Pokémon, One Piece u otra marca, ni representa a una persona real.
 */
export function AssistantAvatar({ className = "h-10 w-10" }: { className?: string }) {
  return <svg aria-hidden="true" viewBox="9 9 78 78" className={`shrink-0 rounded-full ${className}`}>
    <rect width="96" height="96" fill="#d4b872" />
    <path d="M0 62 96 22v74H0Z" fill="#e6d09a" />
    <g stroke="#121715" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round">
      <path d="M16 98c1-17 13-25 32-25s31 8 32 25Z" fill="#0f5a45" />
      <path d="M38 73c1 7 19 7 20 0v-8H38Z" fill="#e9ad84" />
      <path d="M26 42c-3 12 0 19 4 24 1-5 2-8 4-11h28c2 3 3 6 4 11 4-5 7-12 4-24Z" fill="#4a2c1d" />
      <path d="M29 42c0 20 7 30 19 30s19-10 19-30Z" fill="#f6c39c" />
      <path d="M29 47c4 0 8-2 10-6 5 4 18 5 28 5v-9H29Z" fill="#4a2c1d" />
      <path d="M25 39c0-17 10-26 23-26s23 9 23 26c-14-4-32-4-46 0Z" fill="#0b4032" />
      <path d="M25 39c14-5 32-5 46 0 1 2 0 5-2 6-13-5-29-5-42 0-2-1-3-4-2-6Z" fill="#d4b872" />
      <path d="m51 17-9 10h6l-3 8 10-11h-6l3-7Z" fill="#f3d978" strokeWidth="1.6" />
      <rect x="21" y="45" width="9" height="15" rx="4.5" fill="#b8321c" />
      <rect x="66" y="45" width="9" height="15" rx="4.5" fill="#b8321c" />
      <path d="M71 60c0 6-6 9-13 9" fill="none" />
    </g>
    <g fill="#121715"><ellipse cx="40" cy="53" rx="2.9" ry="4" /><ellipse cx="56" cy="53" rx="2.9" ry="4" /><circle cx="57.500" cy="69" r="2.700" /></g>
    <g fill="#fff"><circle cx="41" cy="51.500" r="1.100" /><circle cx="57" cy="51.500" r="1.100" /></g>
    <g fill="#ee8f73" opacity=".7"><ellipse cx="35" cy="59.500" rx="3" ry="1.900" /><ellipse cx="61" cy="59.500" rx="3" ry="1.900" /></g>
    <path d="M42.500 60.500c2 5 9 5 11 0Z" fill="#8f2a1c" stroke="#121715" strokeWidth="1.8" strokeLinejoin="round" />
  </svg>;
}
