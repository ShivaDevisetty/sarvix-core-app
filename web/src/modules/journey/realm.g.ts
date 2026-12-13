// Generated from contract/realm.json and realm.svg by web/scripts/life-data.ts. Do not edit.
export const REALM = {
 "$comment": "Living Realm hotspots and palettes for My Journey. Coordinates are in realm.svg's 1000x640 frame. Palettes replace the day colours in realm.svg on both platforms.",
 "version": 1,
 "width": 1000,
 "height": 640,
 "landmarks": [
  {
   "id": "academy",
   "name": "Academy",
   "text": "Education, certifications, courses and skills",
   "x": 300,
   "y": 195,
   "r": 62
  },
  {
   "id": "guild",
   "name": "Guild Hall",
   "text": "Career, promotions and projects",
   "x": 520,
   "y": 160,
   "r": 58
  },
  {
   "id": "observatory",
   "name": "Observatory",
   "text": "Future goals and dreams",
   "x": 740,
   "y": 160,
   "r": 52
  },
  {
   "id": "arena",
   "name": "Arena",
   "text": "Achievements, sports and fitness",
   "x": 230,
   "y": 400,
   "r": 70
  },
  {
   "id": "hearth",
   "name": "Hearth",
   "text": "Life events, childhood and memories",
   "x": 480,
   "y": 355,
   "r": 56
  },
  {
   "id": "treasury",
   "name": "Treasury",
   "text": "Financial milestones, home, vehicles and assets",
   "x": 700,
   "y": 375,
   "r": 56
  },
  {
   "id": "harbour",
   "name": "Harbour",
   "text": "Travel and places you have lived",
   "x": 590,
   "y": 545,
   "r": 64
  }
 ],
 "palettes": {
  "day": {},
  "dawn": {
   "#7cc4e4": "#e8b7b0",
   "#a9dbf0": "#f6d6cc",
   "#f1dfa6": "#f3cfa2",
   "#b9dc8f": "#c9cf8e",
   "#93c26a": "#aeb672",
   "#5f9e4e": "#7f9356",
   "#9aa0a8": "#a8939b",
   "#8a9098": "#977f8a",
   "#a7adb5": "#b49fa6",
   "#e8e1d3": "#f2dccd",
   "#d6cdbb": "#e2c7b5",
   "#fff3b0": "#ffe1a6"
  },
  "twilight": {
   "#7cc4e4": "#2c3e6b",
   "#a9dbf0": "#4a5f92",
   "#f1dfa6": "#8b7f6a",
   "#b9dc8f": "#4f6b52",
   "#93c26a": "#415a45",
   "#5f9e4e": "#2f4636",
   "#9aa0a8": "#5c6070",
   "#8a9098": "#4f5363",
   "#a7adb5": "#666a7a",
   "#e8e1d3": "#9d97a3",
   "#d6cdbb": "#857f8c",
   "#e9d7a8": "#7d7563",
   "#c8553d": "#8f3d36",
   "#e8b931": "#d9a628",
   "#fff3b0": "#ffe27a",
   "#ffffff": "#d8dcef",
   "#9b6b43": "#6c4c34",
   "#7a5a9e": "#574276",
   "#5a6fb0": "#3f4f86",
   "#f4f6f8": "#c9cddc"
  }
 }
} as const;
export const REALM_SVG = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1000 640\">\n  <!-- The Living Realm: an original illustration for Sarvix My Journey.\n       Colours are the \"day\" palette; contract/realm.json maps them for dawn and twilight. -->\n  <rect width=\"1000\" height=\"640\" fill=\"#7cc4e4\"/>\n  <g fill=\"none\" stroke=\"#a9dbf0\" stroke-width=\"2\" stroke-linecap=\"round\" opacity=\"0.8\">\n    <path d=\"M60 90 q20 -8 40 0 t40 0\"/><path d=\"M880 70 q20 -8 40 0 t40 0\"/><path d=\"M70 560 q20 -8 40 0 t40 0\"/>\n    <path d=\"M900 520 q20 -8 40 0 t40 0\"/><path d=\"M820 600 q20 -8 40 0 t40 0\"/><path d=\"M40 330 q20 -8 40 0 t40 0\"/>\n  </g>\n  <!-- Island -->\n  <path d=\"M170 150 C210 80 330 70 420 92 C520 60 640 70 730 70 C840 72 905 130 890 220 C905 300 880 380 860 430 C840 500 760 520 690 530 C650 560 600 600 540 596 C480 600 430 570 380 560 C300 560 210 545 160 490 C110 440 100 360 118 300 C120 240 130 190 170 150 Z\" fill=\"#f1dfa6\"/>\n  <path d=\"M188 160 C226 100 336 92 420 112 C520 82 636 92 726 92 C826 96 880 146 866 222 C880 298 858 372 838 420 C820 484 750 500 684 510 C640 538 596 574 540 574 C486 578 438 552 384 540 C306 540 222 526 178 476 C134 432 126 360 140 304 C142 248 152 198 188 160 Z\" fill=\"#b9dc8f\"/>\n  <g fill=\"#93c26a\" opacity=\"0.7\">\n    <ellipse cx=\"260\" cy=\"290\" rx=\"70\" ry=\"30\"/><ellipse cx=\"640\" cy=\"250\" rx=\"90\" ry=\"34\"/><ellipse cx=\"400\" cy=\"470\" rx=\"80\" ry=\"28\"/><ellipse cx=\"780\" cy=\"300\" rx=\"50\" ry=\"24\"/>\n  </g>\n  <!-- River -->\n  <path d=\"M640 96 C620 170 600 220 560 260 C520 300 600 330 590 390 C580 450 560 500 560 560\" fill=\"none\" stroke=\"#7cc4e4\" stroke-width=\"14\" stroke-linecap=\"round\"/>\n  <path d=\"M640 96 C620 170 600 220 560 260 C520 300 600 330 590 390 C580 450 560 500 560 560\" fill=\"none\" stroke=\"#a9dbf0\" stroke-width=\"4\" stroke-linecap=\"round\" opacity=\"0.8\"/>\n  <!-- Paths between landmarks -->\n  <g fill=\"none\" stroke=\"#e9d7a8\" stroke-width=\"7\" stroke-linecap=\"round\" stroke-dasharray=\"1 0\">\n    <path d=\"M300 230 C350 290 420 320 470 350\"/><path d=\"M520 200 C510 260 500 300 490 340\"/><path d=\"M740 175 C720 260 710 320 700 360\"/>\n    <path d=\"M250 390 C320 380 400 370 460 368\"/><path d=\"M510 370 C580 372 640 376 680 380\"/><path d=\"M490 390 C510 450 540 500 556 520\"/>\n    <path d=\"M330 200 C400 190 450 180 495 176\"/>\n  </g>\n  <!-- Mountains (north-east) -->\n  <g>\n    <path d=\"M690 190 L740 110 L790 190 Z\" fill=\"#9aa0a8\"/><path d=\"M722 140 L740 110 L758 140 L748 134 L740 142 L732 134 Z\" fill=\"#f4f6f8\"/>\n    <path d=\"M780 200 L822 132 L862 200 Z\" fill=\"#8a9098\"/><path d=\"M808 155 L822 132 L836 155 L828 150 L822 157 L815 150 Z\" fill=\"#f4f6f8\"/>\n    <path d=\"M650 200 L684 150 L716 200 Z\" fill=\"#a7adb5\"/>\n  </g>\n  <!-- Trees -->\n  <g fill=\"#5f9e4e\">\n    <circle cx=\"200\" cy=\"250\" r=\"13\"/><circle cx=\"222\" cy=\"236\" r=\"11\"/><circle cx=\"180\" cy=\"232\" r=\"10\"/><circle cx=\"380\" cy=\"270\" r=\"11\"/>\n    <circle cx=\"420\" cy=\"250\" r=\"9\"/><circle cx=\"640\" cy=\"300\" r=\"12\"/><circle cx=\"664\" cy=\"318\" r=\"10\"/><circle cx=\"820\" cy=\"360\" r=\"12\"/>\n    <circle cx=\"300\" cy=\"480\" r=\"12\"/><circle cx=\"330\" cy=\"500\" r=\"10\"/><circle cx=\"440\" cy=\"300\" r=\"8\"/><circle cx=\"790\" cy=\"420\" r=\"10\"/>\n    <circle cx=\"170\" cy=\"380\" r=\"11\"/><circle cx=\"360\" cy=\"130\" r=\"10\"/><circle cx=\"600\" cy=\"130\" r=\"11\"/><circle cx=\"460\" cy=\"440\" r=\"9\"/>\n  </g>\n  <g fill=\"#9b6b43\">\n    <rect x=\"198\" y=\"260\" width=\"4\" height=\"8\"/><rect x=\"378\" y=\"279\" width=\"4\" height=\"7\"/><rect x=\"638\" y=\"310\" width=\"4\" height=\"8\"/><rect x=\"818\" y=\"370\" width=\"4\" height=\"8\"/>\n    <rect x=\"298\" y=\"490\" width=\"4\" height=\"8\"/><rect x=\"168\" y=\"389\" width=\"4\" height=\"7\"/><rect x=\"358\" y=\"138\" width=\"4\" height=\"7\"/><rect x=\"598\" y=\"140\" width=\"4\" height=\"7\"/>\n  </g>\n\n  <!-- Academy: education, certifications, courses, skills -->\n  <g id=\"lm-academy\">\n    <ellipse cx=\"300\" cy=\"232\" rx=\"70\" ry=\"12\" fill=\"#93c26a\"/>\n    <rect x=\"250\" y=\"180\" width=\"100\" height=\"50\" fill=\"#e8e1d3\"/>\n    <path d=\"M240 182 L300 148 L360 182 Z\" fill=\"#c8553d\"/>\n    <g fill=\"#d6cdbb\"><rect x=\"258\" y=\"186\" width=\"8\" height=\"44\"/><rect x=\"278\" y=\"186\" width=\"8\" height=\"44\"/><rect x=\"314\" y=\"186\" width=\"8\" height=\"44\"/><rect x=\"334\" y=\"186\" width=\"8\" height=\"44\"/></g>\n    <rect x=\"292\" y=\"202\" width=\"16\" height=\"28\" fill=\"#9b6b43\"/>\n    <circle cx=\"300\" cy=\"168\" r=\"6\" fill=\"#fff3b0\"/>\n  </g>\n  <!-- Guild Hall: career, promotions, projects -->\n  <g id=\"lm-guild\">\n    <ellipse cx=\"520\" cy=\"206\" rx=\"64\" ry=\"11\" fill=\"#93c26a\"/>\n    <rect x=\"474\" y=\"150\" width=\"92\" height=\"54\" fill=\"#e8e1d3\"/>\n    <path d=\"M466 152 L520 118 L574 152 Z\" fill=\"#7a5a9e\"/>\n    <rect x=\"510\" y=\"176\" width=\"20\" height=\"28\" fill=\"#9b6b43\"/>\n    <g fill=\"#fff3b0\"><rect x=\"484\" y=\"164\" width=\"14\" height=\"14\"/><rect x=\"542\" y=\"164\" width=\"14\" height=\"14\"/></g>\n    <line x1=\"520\" y1=\"118\" x2=\"520\" y2=\"92\" stroke=\"#9b6b43\" stroke-width=\"3\"/><path d=\"M520 92 L544 99 L520 106 Z\" fill=\"#e8b931\"/>\n  </g>\n  <!-- Observatory: future goals -->\n  <g id=\"lm-observatory\">\n    <ellipse cx=\"740\" cy=\"200\" rx=\"46\" ry=\"9\" fill=\"#93c26a\"/>\n    <rect x=\"712\" y=\"160\" width=\"56\" height=\"38\" fill=\"#e8e1d3\"/>\n    <path d=\"M708 162 A32 32 0 0 1 772 162 Z\" fill=\"#5a6fb0\"/>\n    <rect x=\"744\" y=\"132\" width=\"26\" height=\"9\" rx=\"3\" fill=\"#3f4f86\" transform=\"rotate(-28 744 136)\"/>\n    <rect x=\"732\" y=\"176\" width=\"16\" height=\"22\" fill=\"#9b6b43\"/>\n    <g fill=\"#fff3b0\"><circle cx=\"700\" cy=\"110\" r=\"2.5\"/><circle cx=\"782\" cy=\"96\" r=\"2\"/><circle cx=\"760\" cy=\"80\" r=\"2.5\"/></g>\n  </g>\n  <!-- Arena: achievements, sports, fitness -->\n  <g id=\"lm-arena\">\n    <ellipse cx=\"230\" cy=\"410\" rx=\"74\" ry=\"44\" fill=\"#d6cdbb\"/>\n    <ellipse cx=\"230\" cy=\"402\" rx=\"74\" ry=\"40\" fill=\"#e8e1d3\"/>\n    <ellipse cx=\"230\" cy=\"402\" rx=\"50\" ry=\"25\" fill=\"#93c26a\"/>\n    <ellipse cx=\"230\" cy=\"402\" rx=\"30\" ry=\"14\" fill=\"none\" stroke=\"#ffffff\" stroke-width=\"2\"/>\n    <g fill=\"#c8553d\"><rect x=\"168\" y=\"364\" width=\"3\" height=\"18\"/><rect x=\"289\" y=\"364\" width=\"3\" height=\"18\"/></g>\n    <g fill=\"#e8b931\"><path d=\"M171 364 L186 369 L171 374 Z\"/><path d=\"M292 364 L307 369 L292 374 Z\"/></g>\n  </g>\n  <!-- Hearth: life events and memories -->\n  <g id=\"lm-hearth\">\n    <ellipse cx=\"480\" cy=\"388\" rx=\"58\" ry=\"10\" fill=\"#93c26a\"/>\n    <rect x=\"446\" y=\"346\" width=\"68\" height=\"40\" fill=\"#e8e1d3\"/>\n    <path d=\"M438 350 L480 318 L522 350 Z\" fill=\"#c8553d\"/>\n    <rect x=\"498\" y=\"322\" width=\"10\" height=\"20\" fill=\"#9b6b43\"/>\n    <g fill=\"#ffffff\" opacity=\"0.8\"><circle cx=\"503\" cy=\"312\" r=\"5\"/><circle cx=\"510\" cy=\"300\" r=\"6\"/><circle cx=\"518\" cy=\"287\" r=\"7\"/></g>\n    <rect x=\"472\" y=\"362\" width=\"16\" height=\"24\" fill=\"#9b6b43\"/>\n    <g fill=\"#fff3b0\"><rect x=\"452\" y=\"356\" width=\"12\" height=\"12\"/><rect x=\"496\" y=\"356\" width=\"12\" height=\"12\"/></g>\n  </g>\n  <!-- Treasury: financial milestones and assets -->\n  <g id=\"lm-treasury\">\n    <ellipse cx=\"700\" cy=\"414\" rx=\"58\" ry=\"10\" fill=\"#93c26a\"/>\n    <rect x=\"664\" y=\"362\" width=\"72\" height=\"50\" fill=\"#d6cdbb\"/>\n    <rect x=\"658\" y=\"354\" width=\"84\" height=\"10\" fill=\"#e8e1d3\"/>\n    <path d=\"M664 354 L700 330 L736 354 Z\" fill=\"#e8b931\"/>\n    <rect x=\"688\" y=\"378\" width=\"24\" height=\"34\" rx=\"12\" fill=\"#9b6b43\"/>\n    <circle cx=\"700\" cy=\"344\" r=\"6\" fill=\"#fff3b0\"/>\n  </g>\n  <!-- Harbour: travel and places lived -->\n  <g id=\"lm-harbour\">\n    <rect x=\"540\" y=\"540\" width=\"70\" height=\"10\" fill=\"#9b6b43\"/>\n    <g fill=\"#9b6b43\"><rect x=\"548\" y=\"550\" width=\"5\" height=\"18\"/><rect x=\"580\" y=\"550\" width=\"5\" height=\"18\"/><rect x=\"600\" y=\"550\" width=\"5\" height=\"18\"/></g>\n    <path d=\"M620 568 L680 568 L670 584 L630 584 Z\" fill=\"#c8553d\"/>\n    <line x1=\"650\" y1=\"568\" x2=\"650\" y2=\"526\" stroke=\"#9b6b43\" stroke-width=\"3\"/>\n    <path d=\"M652 528 L652 562 L678 562 Z\" fill=\"#ffffff\"/>\n    <rect x=\"512\" y=\"500\" width=\"18\" height=\"44\" fill=\"#ffffff\"/>\n    <g fill=\"#c8553d\"><rect x=\"512\" y=\"510\" width=\"18\" height=\"7\"/><rect x=\"512\" y=\"526\" width=\"18\" height=\"7\"/></g>\n    <path d=\"M508 500 L521 486 L534 500 Z\" fill=\"#c8553d\"/>\n    <circle cx=\"521\" cy=\"494\" r=\"4\" fill=\"#fff3b0\"/>\n  </g>\n</svg>\n";
