"use client";

import { useSyncExternalStore } from "react";

import { CartBasket } from "./cart-basket";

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
  const skin = index === 0 ? "#ffda23" : "#ffb67e";
  const shirt = ["#ffd727", "#ff7824", "#ee352f"][index];
  return <svg aria-hidden="true" viewBox="0 0 122 86" width="78" height="55" data-portrait={portraits[index]} stroke="#191926" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round">
    <g transform="translate(49 16)" stroke="none" fill="none"><CartBasket count={count} /></g>
    {index === 0 && <path fill="#ffce1b" d="M19 64 4 56l7-6L1 41l9-10 10 18-7 5 11 5Z"/>}
    <path stroke={index===0?skin:index===1?"#ff7923":"#458ada"} strokeWidth="10" d="M29 60 18 72 10 69m22-9 9 5 2 12"/>
    <path fill={index===0?skin:index===1?"#234b95":"#ce783b"} d="M6 63q12 1 11 8L9 78Q1 74 6 63m32 11q14-2 16 7H38Z"/>
    <path fill={shirt} d="M22 35 42 40 39 61Q27 71 14 61Z"/>
    {index!==0 && <path fill={index===1?"#153775":"#ffc03a"} d="m17 54 22 3v6l-23-3Z"/>}
    <g transform={index===0?"translate(5 0) scale(.52)":"translate(6 0) scale(.48)"} strokeWidth="4">
      {index === 0 ? <Pikachu /> : index === 1 ? <Goku /> : <Luffy />}
    </g>
    <path fill={skin} d="M31 46q-5 4 2 10l18-9q10 1 8-8-4-7-11 0Z"/>
    {index!==0 && <path fill={index===1?"#285196":shirt} d="M26 46q3-4 10-1l5 9-9 4q-8-2-6-12Z"/>}
  </svg>;
}

function Pikachu() {
  return <>
    <path fill="#ffda23" d="M29 37Q8 30 4 4q26 6 36 28 11-2 20 0Q72 9 96 4q-4 26-25 34 11 8 12 23 10 14-1 23-9 9-32 9T18 84Q7 75 17 61q1-15 12-24Z"/>
    <path fill="#201b22" d="M4 4q3 14 9 19l9-11Q13 6 4 4ZM96 4q-3 14-9 19l-9-11Q87 6 96 4Z"/>
    <path fill="#ed9f15" stroke="none" d="M15 74q10 16 35 15t35-15q-1 17-35 17T15 74Z"/>
    {[0,1].map(i=><g key={i} transform={i ? "translate(100 0) scale(-1 1)" : ""} stroke="none">
      <ellipse fill="#f53825" cx="24" cy="73" rx="8.7" ry="8"/>
      <ellipse fill="#211620" cx="33" cy="56" rx="7" ry="7.7"/>
      <circle fill="white" cx={i ? 35 : 31} cy="53" r="3.2"/>
    </g>)}
    <path d="m47 61 3 2 3-2Z" strokeWidth="2"/>
    <path d="M41 68q4 1 9-3 5 4 9 3-2 15-9 15t-9-15Z" fill="#a32c3e" strokeWidth="2.8"/>
    <path d="M44 74q6-4 12 0-6 15-12 0" fill="#ff8893" stroke="none"/>
  </>;
}

function Goku() {
  return <>
    <path fill="#f07c18" d="M15 97q33-30 70 0" />
    <path fill="#fbb786" d="M20 48Q5 44 18 68l9 5q8 14 23 20 15-6 23-20l9-5Q95 44 80 48L66 26 33 28Z"/>
    <path fill="#ffe1b4" stroke="none" d="M36 44q6 16 13 22l-3 7h7l-3 13 16-13 3-27Z"/>
    <path fill="#eaf5ff" d="m24 62-15-7 9-4L2 38l17 1L7 15l23 14L27 4l17 17L53 2l6 18L82 5l-6 22 19-10-11 19 13 1-17 14 9 3-14 7-4-21-12 12 1-19Q45 42 39 59l-3-17-9 10Z"/>
    <path fill="#8ba3c3" stroke="none" d="m11 42 12 1-8-19 17 15-6 8-4 7ZM33 17l11 11 8-16-3 17-9 10Zm28 10 15-15-9 19-5 11Zm13 8 14-10-9 14 10 1-12 9Z"/>
    <path fill="white" strokeWidth="2.5" d="m27 58 18 7-12 1Zm46 0-18 7 12 1Z"/>
    <path stroke="#384058" strokeWidth="4" d="m27 54 18 9m28-9-18 9"/>
    <path strokeWidth="2.2" d="m49 68-1 4 3 1m-6 6 10-1M34 71l4-2m28 2-4-2"/>
  </>;
}

function Luffy() {
  return <>
    <path fill="#edba49" d="M16 42Q17 5 51 5t34 39Z"/>
    <path fill="#ef3b31" d="m17 29 66 1 2 13-70-1Z"/>
    <path fill="#211c25" d="M15 46 9 67l8-3-2 13 17 2 35 3 18-5-3-9 9 1-7-22Z"/>
    <path fill="#ffbd89" d="M22 52Q5 52 17 69l7 2q7 22 26 23t27-23l7-2Q95 52 79 52L67 36H35Z"/>
    <path fill="#211c25" d="M18 46q-2 12 6 16l4-13 5 5 6-13 10 12 4-12 10 10 2-9 11 18 7-16Z"/>
    <path fill="#ffd971" d="M3 45q1-12 47-12t47 12q1 8-12 9-35-20-70 0Q1 53 3 45Z"/>
    <path d="m23 22 4 2m5-10 2 4m40 3 3-2m-9-3 1-3" strokeWidth="2"/>
    <g fill="white" strokeWidth="2.4"><circle cx="35" cy="60" r="8"/><circle cx="65" cy="60" r="8"/>
      <path d="M29 71q20 5 42 0-20 32-42 0Z"/></g>
    <circle cx="35" cy="60" r="1.7"/><circle cx="65" cy="60" r="1.7"/>
    <path strokeWidth="1.7" d="m64 69 10-3m-7 1 1 3m2-4 1 3M36 77q14 4 28 0"/>
  </>;
}
