import type { Note } from './companion.ts';
import { pc, swara } from './swara.ts';

// ponytail: textbook outlines for listening and review. Not bandishes, not a
// recorded bansuri, and not full raga grammar (chalan, gamaka, gharana).
// Kept out of RAGAS so overlapping note sets cannot change phrase matching.

export type StudyLine = 'aroha' | 'avaroha' | 'pakad' | 'phrase';

export interface StudyRaga {
  id: string;
  name: string;
  tradition: 'hindustani' | 'carnatic';
  /** Named only when another card in this library uses the same swaras. */
  cousin?: string;
  time: string;
  feel: string;
  notes: number[];
  home: string;
  moves: Record<StudyLine, number[]>;
  /** Pitch classes that sway slowly, and only in the phrase line. */
  sway?: number[];
  limit: string;
}

const carnatic = 'Swara outline only. The shakes and slides of Carnatic flute gamaka are not in this sound.';

export const STUDY_RAGAS: StudyRaga[] = [
  {
    id: 'bhupali', name: 'Bhupali', tradition: 'hindustani', cousin: 'Mohanam',
    time: 'evening', feel: 'serene, devotional', notes: [0, 2, 4, 7, 9],
    home: 'Ga is the vadi, Dha the samvadi.',
    moves: {
      aroha: [0, 2, 4, 7, 9, 12],
      avaroha: [12, 9, 7, 4, 2, 0],
      pakad: [4, 2, 0, -3, 0, 2, 4],
      phrase: [4, 2, 0, -3, 0, 2, 4, 7, 9, 7, 4, 2, 0],
    },
    limit: 'Five even notes, no half-steps. A straight evening outline, not a bandish.',
  },
  {
    id: 'durga', name: 'Durga', tradition: 'hindustani', cousin: 'Shuddha Saveri',
    time: 'night', feel: 'bright, joyful', notes: [0, 2, 5, 7, 9],
    home: 'Ma is often taught as the vadi, Sa as the samvadi. Gharanas differ.',
    moves: {
      aroha: [0, 2, 5, 7, 9, 12],
      avaroha: [12, 9, 7, 5, 2, 0],
      pakad: [5, 2, 5, 7, 9, 7, 5, 2, 0],
      phrase: [0, 2, 5, 7, 9, 7, 5, 2, 5, 2, 0],
    },
    limit: 'Bhupali with Ma standing where Ga was. Not a bandish.',
  },
  {
    id: 'yaman', name: 'Yaman', tradition: 'hindustani', cousin: 'Kalyani',
    time: 'evening', feel: 'romantic, prayerful', notes: [0, 2, 4, 6, 7, 9, 11],
    home: 'Ga is the vadi, Ni the samvadi. Tivra Ma is the colour.',
    moves: {
      aroha: [-1, 2, 4, 6, 7, 9, 11, 12],
      avaroha: [12, 11, 9, 7, 6, 4, 2, 0],
      pakad: [-1, 2, 4, 6, 4, 2, 0],
      phrase: [-1, 2, 4, 6, 7, 6, 4, 2, 0],
    },
    limit: 'This climb touches Pa. A stricter Yaman often skips Sa and Pa on the way up.',
  },
  {
    id: 'bhimpalasi', name: 'Bhimpalasi', tradition: 'hindustani',
    time: 'afternoon', feel: 'yearning, tender', notes: [0, 2, 3, 5, 7, 9, 10],
    home: 'Ma is the vadi, Sa the samvadi.',
    moves: {
      aroha: [-2, 0, 3, 5, 7, 10, 12],
      avaroha: [12, 10, 9, 7, 5, 3, 2, 0],
      pakad: [-2, 0, 5, 3, 5, 3, 2, 0],
      phrase: [-2, 0, 3, 5, 7, 10, 7, 5, 3, 2, 0],
    },
    limit: 'Same swaras as Kafi. Re and Dha stay out of the climb, which often begins on mandra komal Ni.',
  },
  {
    id: 'kafi', name: 'Kafi', tradition: 'hindustani',
    time: 'night, spring', feel: 'playful, folk', notes: [0, 2, 3, 5, 7, 9, 10],
    home: 'Pa is the vadi, Sa the samvadi.',
    moves: {
      aroha: [0, 2, 3, 5, 7, 9, 10, 12],
      avaroha: [12, 10, 9, 7, 5, 3, 2, 0],
      pakad: [7, 5, 3, 2, 0, 3, 2, 0],
      phrase: [0, 3, 5, 7, 5, 3, 2, 3, 5, 3, 2, 0],
    },
    limit: 'Komal Ga and komal Ni, taken straight. Bhimpalasi uses these swaras on a different path. Not a Holi song.',
  },
  {
    id: 'bageshri', name: 'Bageshri', tradition: 'hindustani',
    time: 'night', feel: 'longing', notes: [0, 2, 3, 5, 9, 10],
    home: 'Ma is the vadi, Sa the samvadi.',
    moves: {
      aroha: [0, 3, 5, 9, 10, 12],
      avaroha: [12, 10, 9, 5, 3, 2, 0],
      pakad: [5, 9, 10, 12, 10, 9, 5, 3, 2, 0],
      phrase: [9, 10, 12, 10, 9, 5, 3, 5, 2, 0],
    },
    limit: 'Pa is left out. Re is left out of the climb. Some renderings touch a weak Pa on the way down; this one does not.',
  },
  {
    id: 'desh', name: 'Desh', tradition: 'hindustani',
    time: 'late evening, monsoon', feel: 'bright, wistful', notes: [0, 2, 4, 5, 7, 9, 10, 11],
    home: 'Both Nishads are here. I am not naming a vadi; the sources disagree.',
    moves: {
      aroha: [0, 2, 5, 7, 11, 12],
      avaroha: [12, 10, 9, 7, 5, 4, 2, 0],
      pakad: [2, 5, 7, 11, 12, 10, 9, 7, 2, 0],
      phrase: [0, 2, 5, 7, 11, 12, 10, 9, 7, 5, 4, 2, 0],
    },
    limit: 'Shuddha Ni climbs. Komal Ni returns. Ga is skipped on the way up.',
  },
  {
    id: 'bihag', name: 'Bihag', tradition: 'hindustani',
    time: 'night', feel: 'expansive, tender', notes: [0, 2, 4, 5, 6, 7, 9, 11],
    home: 'Ga is the vadi, Ni the samvadi.',
    moves: {
      aroha: [0, 4, 5, 7, 11, 12],
      avaroha: [12, 11, 9, 7, 6, 4, 5, 4, 2, 0],
      pakad: [7, 6, 4, 5, 4, 2, 0],
      phrase: [0, 4, 5, 7, 11, 12, 11, 9, 7, 6, 4, 2, 0],
    },
    limit: 'Tivra Ma appears only on the way down, between Pa and Ga. Re and Dha stay out of the climb.',
  },
  {
    id: 'malkauns', name: 'Malkauns', tradition: 'hindustani', cousin: 'Hindolam',
    time: 'late night', feel: 'deep, meditative', notes: [0, 3, 5, 8, 10],
    home: 'Ma is the vadi, Sa the samvadi.',
    moves: {
      aroha: [0, 3, 5, 8, 10, 12],
      avaroha: [12, 10, 8, 5, 3, 0],
      pakad: [5, 3, 5, 3, 0, -2, 0],
      phrase: [0, 3, 5, 8, 10, 8, 5, 3, 0, -2, 0],
    },
    limit: 'Five komal notes, no Re and no Pa. A straight outline, not a midnight alap.',
  },
  {
    id: 'bhairav', name: 'Bhairav', tradition: 'hindustani', cousin: 'Mayamalavagowla',
    time: 'dawn', feel: 'grave, devotional', notes: [0, 1, 4, 5, 7, 8, 11],
    home: 'Komal Dha is the vadi, komal Re the samvadi.',
    sway: [1, 8],
    moves: {
      aroha: [0, 1, 4, 5, 7, 8, 11, 12],
      avaroha: [12, 11, 8, 7, 5, 4, 1, 0],
      pakad: [4, 5, 1, 0, -4, -1, 0],
      phrase: [0, 1, 4, 5, 1, 0, 8, 7, 5, 4, 1, 0],
    },
    limit: 'The phrase sways on komal Re and komal Dha. The scale lines stay still so each swara is clear.',
  },
  {
    id: 'bhairavi', name: 'Bhairavi', tradition: 'hindustani',
    time: 'morning, closing', feel: 'tender, devotional', notes: [0, 1, 3, 5, 7, 8, 10],
    home: 'I am not naming a vadi. Concert Bhairavi is too flexible for one.',
    moves: {
      aroha: [0, 1, 3, 5, 7, 8, 10, 12],
      avaroha: [12, 10, 8, 7, 5, 3, 1, 0],
      pakad: [5, 3, 1, 0, -2, 0],
      phrase: [8, 7, 5, 3, 1, 0, -2, 0, 1, 3, 5, 3, 1, 0],
    },
    limit: 'Only the thaat notes. A concert Bhairavi often borrows others; those are not here.',
  },
  {
    id: 'todi', name: 'Miyan ki Todi', tradition: 'hindustani',
    time: 'morning', feel: 'grave, inward', notes: [0, 1, 3, 6, 7, 8, 11],
    home: 'Komal Dha is the vadi, komal Ga the samvadi.',
    moves: {
      aroha: [0, 1, 3, 6, 7, 8, 11, 12],
      avaroha: [12, 11, 8, 7, 6, 3, 1, 0],
      pakad: [8, 11, 12, 8, 6, 3, 1, 0],
      phrase: [0, 1, 3, 6, 8, 7, 6, 3, 1, 0],
    },
    limit: 'Tivra Ma, komal Re, komal Ga, komal Dha. Shuddha Ma is not in this outline.',
  },
  {
    id: 'darbari', name: 'Darbari Kanada', tradition: 'hindustani',
    time: 'night', feel: 'deep, vast', notes: [0, 2, 3, 5, 7, 8, 10],
    home: 'Re is the vadi, Pa the samvadi.',
    sway: [3, 8],
    moves: {
      aroha: [0, 2, 3, 5, 7, 10, 8, 12],
      avaroha: [12, 10, 8, 7, 5, 7, 3, 5, 2, 0],
      pakad: [3, 5, 2, 0, -2, 0],
      phrase: [-2, 0, 2, 3, 5, 2, 0, 8, 10, 8, 7, 5, 3, 2, 0],
    },
    limit: 'The path bends: komal Dha is approached from Ni, and komal Ga and Dha sway. Not a full alap.',
  },
  {
    id: 'jog', name: 'Jog', tradition: 'hindustani',
    time: 'night', feel: 'yearning', notes: [0, 3, 4, 6, 7, 10],
    home: 'Both Gandhars belong. I am not naming a vadi.',
    moves: {
      aroha: [0, 4, 6, 7, 10, 12],
      avaroha: [12, 10, 7, 6, 3, 0],
      pakad: [4, 6, 7, 10, 7, 6, 3, 0],
      phrase: [0, 4, 6, 7, 10, 12, 10, 7, 6, 3, 0],
    },
    limit: 'Shuddha Ga climbs, komal Ga returns. Re and Dha are absent. Tivra Ma, not shuddha Ma.',
  },
  {
    id: 'mohanam', name: 'Mohanam', tradition: 'carnatic', cousin: 'Bhupali',
    time: 'auspicious', feel: 'open, bright', notes: [0, 2, 4, 7, 9],
    home: 'S R2 G3 P D2. No vadi is named; that is a Hindustani word.',
    moves: {
      aroha: [0, 2, 4, 7, 9, 12],
      avaroha: [12, 9, 7, 4, 2, 0],
      pakad: [4, 7, 9, 12, 9, 7, 4, 2, 0],
      phrase: [0, 2, 4, 7, 9, 7, 4, 2, 0],
    },
    limit: carnatic,
  },
  {
    id: 'hamsadhvani', name: 'Hamsadhvani', tradition: 'carnatic',
    time: 'opening', feel: 'auspicious, bright', notes: [0, 2, 4, 7, 11],
    home: 'S R2 G3 P N3.',
    moves: {
      aroha: [0, 2, 4, 7, 11, 12],
      avaroha: [12, 11, 7, 4, 2, 0],
      pakad: [4, 7, 11, 12, 11, 7, 4, 2, 0],
      phrase: [0, 2, 4, 7, 11, 12, 11, 7, 4, 2, 0],
    },
    limit: carnatic,
  },
  {
    id: 'hindolam', name: 'Hindolam', tradition: 'carnatic', cousin: 'Malkauns',
    time: 'evening', feel: 'deep, swaying', notes: [0, 3, 5, 8, 10],
    home: 'S G2 M1 D1 N2.',
    moves: {
      aroha: [0, 3, 5, 8, 10, 12],
      avaroha: [12, 10, 8, 5, 3, 0],
      pakad: [5, 8, 10, 12, 10, 8, 5, 3, 0],
      phrase: [0, 3, 5, 8, 10, 8, 5, 3, 0],
    },
    limit: carnatic,
  },
  {
    id: 'saveri', name: 'Shuddha Saveri', tradition: 'carnatic', cousin: 'Durga',
    time: 'morning', feel: 'clear, steady', notes: [0, 2, 5, 7, 9],
    home: 'S R2 M1 P D2.',
    moves: {
      aroha: [0, 2, 5, 7, 9, 12],
      avaroha: [12, 9, 7, 5, 2, 0],
      pakad: [5, 7, 9, 12, 9, 7, 5, 2, 0],
      phrase: [0, 2, 5, 7, 9, 7, 5, 2, 0],
    },
    limit: carnatic,
  },
  {
    id: 'kalyani', name: 'Kalyani', tradition: 'carnatic', cousin: 'Yaman',
    time: 'evening', feel: 'expansive, prayerful', notes: [0, 2, 4, 6, 7, 9, 11],
    home: 'S R2 G3 M2 P D2 N3. Prati madhyamam.',
    moves: {
      aroha: [0, 2, 4, 6, 7, 9, 11, 12],
      avaroha: [12, 11, 9, 7, 6, 4, 2, 0],
      pakad: [6, 7, 9, 11, 12, 11, 9, 7, 6, 4, 2, 0],
      phrase: [0, 2, 4, 6, 7, 11, 9, 7, 6, 4, 2, 0],
    },
    limit: carnatic,
  },
  {
    id: 'mayamalavagowla', name: 'Mayamalavagowla', tradition: 'carnatic', cousin: 'Bhairav',
    time: 'morning', feel: 'the first scale', notes: [0, 1, 4, 5, 7, 8, 11],
    home: 'S R1 G3 M1 P D1 N3. Students often meet sarali here first.',
    moves: {
      aroha: [0, 1, 4, 5, 7, 8, 11, 12],
      avaroha: [12, 11, 8, 7, 5, 4, 1, 0],
      pakad: [0, 1, 4, 5, 7, 8, 7, 5, 4, 1, 0],
      phrase: [0, 1, 4, 5, 7, 8, 11, 12, 11, 8, 7, 5, 4, 1, 0],
    },
    limit: `${carnatic} This is the sarali shape, not an alapana.`,
  },
  {
    id: 'shankarabharanam', name: 'Shankarabharanam', tradition: 'carnatic',
    time: 'evening', feel: 'the other first scale', notes: [0, 2, 4, 5, 7, 9, 11],
    home: 'S R2 G3 M1 P D2 N3. Hindustani Bilawal uses these swaras; it has no separate card here.',
    moves: {
      aroha: [0, 2, 4, 5, 7, 9, 11, 12],
      avaroha: [12, 11, 9, 7, 5, 4, 2, 0],
      pakad: [0, 2, 4, 5, 7, 9, 7, 5, 4, 2, 0],
      phrase: [0, 2, 4, 5, 7, 9, 11, 12, 11, 9, 7, 5, 4, 2, 0],
    },
    limit: carnatic,
  },
  {
    id: 'madhyamavati', name: 'Madhyamavati', tradition: 'carnatic',
    time: 'evening', feel: 'peaceful', notes: [0, 2, 5, 7, 10],
    home: 'S R2 M1 P N2.',
    moves: {
      aroha: [0, 2, 5, 7, 10, 12],
      avaroha: [12, 10, 7, 5, 2, 0],
      pakad: [5, 7, 10, 12, 10, 7, 5, 2, 0],
      phrase: [0, 2, 5, 7, 10, 7, 5, 2, 0],
    },
    limit: carnatic,
  },
];

export const studyById = (id: string) => STUDY_RAGAS.find((raga) => raga.id === id) ?? null;

export function sargam(semis: number[]) {
  return semis.map((semi) => swara(semi).short).join(' ');
}

export function sargamDeva(semis: number[]) {
  return semis.map((semi) => {
    const name = swara(semi);
    const mark = name.register === 'mandra' ? '̣' : name.register === 'taar' ? '̇' : '';
    return name.deva + mark;
  }).join(' ');
}

export function studyNotes(raga: StudyRaga, line: StudyLine): Note[] {
  const semis = raga.moves[line];
  return semis.map((semi, i) => {
    const last = i === semis.length - 1;
    const step = i > 0 ? Math.abs(semi - semis[i - 1]) : 0;
    const base = line === 'pakad' ? 0.46 : line === 'phrase' ? 0.55 : 0.68;
    return {
      semi,
      dur: last ? base + 0.45 : base,
      restAfter: last ? 0.15 : line !== 'pakad' && (i + 1) % 4 === 0 ? 0.16 : 0.05,
      dyn: last ? 0.4 : 0.62,
      shape: last ? 'fade' : undefined,
      air: line === 'pakad' ? 0.12 : 0.26,
      glide: line === 'phrase' && step >= 2 && step <= 7,
      shake: line === 'phrase' && raga.sway?.includes(pc(semi)) ? 22 : undefined,
    };
  });
}
