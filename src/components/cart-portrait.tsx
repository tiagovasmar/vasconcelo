"use client";

import { useSyncExternalStore } from "react";

const colors = ["#ff604f", "#479dff", "#fcdf6d"];

const portraits = ["pikachu", "goku", "luffy"] as const;
const subscribe = () => () => {};
let selected: number | undefined;
function portraitForVisit() {
  if (selected !== undefined) return selected;
  const key = "vas-cart-portrait";
  let previous = -1;
  try { previous = Number(sessionStorage.getItem(key) ?? -1); } catch { /* ephemeral */ }
  selected = previous >= 0 && previous < 3 && Number.isInteger(previous)
    ? (previous + 1 + Math.floor(Math.random() * 2)) % 3
    : Math.floor(Math.random() * 3);
  try { sessionStorage.setItem(key, String(selected)); } catch { /* private browsing */ }
  return selected;
}

export function CartPortrait({ count }: { count: number }) {
  const index = useSyncExternalStore(subscribe, portraitForVisit, () => 0);
  const hand = index === 0 ? "#ffdb20" : "#ffbf88";
  const visible = Math.min(6, count);
  return (
    <svg aria-hidden="true" viewBox="-4 -5 124 90" width="78" height="55" data-portrait={portraits[index]} data-boxes={visible} strokeLinecap="round" strokeLinejoin="round">
      {index === 0 ? <Pikachu /> : index === 1 ? <Goku /> : <Luffy />}
      {Array.from({ length: visible }, (_, i) => {
        const row = Math.floor(i / 3);
        const offset = i % 3 - (Math.min(3, visible - row * 3) - 1) / 2;
        return (
          <g key={i} transform={`translate(${86 + offset * 14} ${41 - row * 14}) rotate(${offset * 10})`}>
            <path d="M-7 1V-13H6V1Z" fill={colors[i % 3]} stroke="#171528" strokeWidth="1.6" />
            <path d="M-1 -12V-7" stroke="#fffaf0" strokeWidth="3" />
          </g>
        );
      })}
      <path d="M63 43H113L105 62H68Z" fill="#ffbf42" stroke="#171528" strokeWidth="3"/>
      <path d="M54 43H63L70 67H104" fill="none" stroke="#fffaf0" strokeWidth="3.3"/>
      <circle cx="75" cy="74" r="4.7" fill="#fffaf0" stroke="#171528" strokeWidth="1.4"/>
      <circle cx="75" cy="74" r="2" fill="#171528" stroke="none"/>
      <circle cx="100" cy="74" r="4.7" fill="#fffaf0" stroke="#171528" strokeWidth="1.4"/>
      <circle cx="100" cy="74" r="2" fill="#171528" stroke="none"/>
      <path d="M81 47H95L91 51H85L87 55 92 52 87 59Z" fill="#171528" stroke="none"/>
      <path d="M31 49 41 54 56 46" fill="none" stroke="#171528" strokeWidth="9"/>
      <path d="M31 49 41 54 56 46" fill="none" stroke={hand} strokeWidth="6"/>
      <circle cx="55" cy="46" r="4.6" fill={hand} stroke="#171528" strokeWidth="1.6"/>
      {index === 1 && <path d="M48 47 51 52" stroke="#2e66cf" strokeWidth="4"/>}
    </svg>
  );
}

function Pikachu() {
  return (
    <>
      <path d="M24 61 13 68 15 57 4 59 1 35 12 40 11 50 21 48 19 58 25 55Z" fill="#ffdb20" stroke="#171528" strokeWidth="2"/>
      <path d="M29 58 18 68 11 62" fill="none" stroke="#171528" strokeWidth="10"/>
      <path d="M29 58 18 68 11 62" fill="none" stroke="#ffdb20" strokeWidth="7"/>
      <path d="M33 60 46 63 47 73" fill="none" stroke="#171528" strokeWidth="10"/>
      <path d="M33 60 46 63 47 73" fill="none" stroke="#ffdb20" strokeWidth="7"/>
      <path d="M25 40Q13 58 24 63Q36 69 42 58L42 41Z" fill="#ffdb20" stroke="#171528" strokeWidth="2"/>
      <path d="M17 27Q9 23 4 6Q19 9 27 21L39 19Q46 5 57 3Q55 16 48 24Q53 29 54 39Q52 50 30 49Q7 48 13 32Z" fill="#ffdb20" stroke="#171528" strokeWidth="2"/>
      <path d="M4 6 16 11 10 18Z M57 3 54 14 48 9Z" fill="#171528" stroke="#171528" strokeWidth="2"/>
      <circle cx="20" cy="39" r="5" fill="#ff4330" stroke="none"/>
      <circle cx="50" cy="39" r="3" fill="#ff4330" stroke="none"/>
      <path d="M26 36q3-6 7-1M43 35q3-5 6 0" fill="none" stroke="#171528" strokeWidth="2.6"/>
      <path d="M34 39Q39 41 44 38Q39 49 34 39" fill="#fd635a" stroke="#171528" strokeWidth="1.4"/>
    </>
  );
}

function Goku() {
  return (
    <>
      <path d="M29 58 18 68 11 62" fill="none" stroke="#171528" strokeWidth="10"/>
      <path d="M29 58 18 68 11 62" fill="none" stroke="#2e66cf" strokeWidth="7"/>
      <path d="M33 60 46 63 47 73" fill="none" stroke="#171528" strokeWidth="10"/>
      <path d="M33 60 46 63 47 73" fill="none" stroke="#2e66cf" strokeWidth="7"/>
      <path d="M23 50 39 51 46 62 35 66 31 61 25 67 16 62Z" fill="#ff741b" stroke="#171528" strokeWidth="2"/>
      <path d="M25 40Q13 58 24 63Q36 69 42 58L42 41Z" fill="#ff741b" stroke="#171528" strokeWidth="2"/>
      <path d="M21 53 41 55" fill="none" stroke="#2e66cf" strokeWidth="4"/>
      <path d="M16 27Q14 15 33 15Q54 13 53 32Q56 48 35 48Q19 48 16 37Q8 31 16 27Z" fill="#ffbf88" stroke="#171528" strokeWidth="2"/>
      <path d="M16 38 5 36 12 31 2 24 14 24 6 10 23 18 22 3 33 14 43 1 44 14 59 8 53 20 63 18 54 28 56 35 45 25 39 29 39 23 28 29 30 24 19 34Z" fill="#f3f7ff" stroke="#171528" strokeWidth="2"/>
      <path d="M9 26 20 29 15 18 28 23 26 11 34 19 41 8 39 19 53 13 46 21 56 21 52 25 45 22 41 26 41 20 32 26 33 21 18 31Z" fill="#a2b4d5" stroke="none"/>
      <path d="M26 36q3-6 7-1M43 35q3-5 6 0" fill="none" stroke="#171528" strokeWidth="2.6"/>
      <path d="M34 39Q39 41 44 38Q39 49 34 39" fill="#fd635a" stroke="#171528" strokeWidth="1.4"/>
    </>
  );
}

function Luffy() {
  return (
    <>
      <path d="M29 58 18 68 11 62" fill="none" stroke="#171528" strokeWidth="10"/>
      <path d="M29 58 18 68 11 62" fill="none" stroke="#ffbf88" strokeWidth="7"/>
      <path d="M33 60 46 63 47 73" fill="none" stroke="#171528" strokeWidth="10"/>
      <path d="M33 60 46 63 47 73" fill="none" stroke="#ffbf88" strokeWidth="7"/>
      <path d="M23 50 39 51 46 62 35 66 31 61 25 67 16 62Z" fill="#2e66cf" stroke="#171528" strokeWidth="2"/>
      <path d="M25 40Q13 58 24 63Q36 69 42 58L42 41Z" fill="#fa4138" stroke="#171528" strokeWidth="2"/>
      <path d="M21 53 41 55" fill="none" stroke="#ffd647" strokeWidth="4"/>
      <path d="M16 27Q14 15 33 15Q54 13 53 32Q56 48 35 48Q19 48 16 37Q8 31 16 27Z" fill="#ffbf88" stroke="#171528" strokeWidth="2"/>
      <path d="M15 23 10 44 17 41 17 46 24 42 25 27 32 28 35 25 42 28 41 24 51 28 54 21Z" fill="#171528" stroke="#171528" strokeWidth="2"/>
      <path d="M13 24Q12 5 31 5Q49 4 51 22Z" fill="#ffc04a" stroke="#171528" strokeWidth="2"/>
      <path d="M13 16Q32 11 50 16L52 22H12Z" fill="#ed362c" stroke="#171528" strokeWidth="2"/>
      <path d="M4 24Q9 17 35 17Q60 16 61 23Q61 26 51 25Q31 22 9 29Q4 30 4 24Z" fill="#ffda76" stroke="#171528" strokeWidth="2"/>
      <path d="M26 36q3-6 7-1M43 35q3-5 6 0" fill="none" stroke="#171528" strokeWidth="2.6"/>
      <path d="M34 39Q39 41 44 38Q39 49 34 39" fill="#fd635a" stroke="#171528" strokeWidth="1.4"/>
    </>
  );
}
