import type { ClassKind, DayOfWeek, LabLanguage, LabStatus } from '../types';

export type LabBatch = 'B1' | 'B2' | 'Both';

export const SEM6_META = {
  institution: 'NMAMIT · Dept. of CSE',
  title: 'Even Sem 2026–27 · Sem VI · Sec B',
  advisor: 'Dr. Vijaya Murari T',
  homeRoom: 'Room 22',
  defaultBatch: 'B2' as LabBatch,
  electives: ['Space Technologies', 'Big Data Analytics', 'Cloud Computing'],
} as const;

export const SEM6_SUBJECTS = [
  'Machine Learning',
  'Compiler Design',
  'Management & Entrepreneurship',
  'Cloud Computing',
  'Big Data Analytics',
  'Space Technologies',
  'Life Skills for Engineers',
  'CD Lab',
  'ML Lab',
] as const;

export interface Sem6PeriodCol {
  key: string;
  label: string;
  isBreak?: boolean;
}

export const SEM6_PERIODS: Sem6PeriodCol[] = [
  { key: 'p1', label: '9:00–9:55' },
  { key: 'p2', label: '9:55–10:50' },
  { key: 'p3', label: '11:10–12:05' },
  { key: 'p4', label: '12:05–1:00' },
  { key: 'lunch', label: 'Lunch 1:00–1:55', isBreak: true },
  { key: 'p5', label: '1:55–2:50' },
  { key: 'p6', label: '2:50–3:40' },
  { key: 'p7', label: '3:40–4:30' },
];

export interface Sem6GridCell {
  id: string;
  short: string;
  title: string;
  code: string;
  courseType: string;
  time: string;
  room: string;
  faculty: string;
  kind: ClassKind | 'Break' | 'Free';
  colSpan?: number;
}

export interface Sem6CourseInfo {
  short: string;
  code: string;
  type: string;
  title: string;
  faculty: string;
  room: string;
}

export const SEM6_COURSES_LEGEND: Sem6CourseInfo[] = [
  { short: 'ML', code: 'CS2003-1', type: 'IPCC', title: 'Machine Learning', faculty: 'Ms. Soumya Ashwath', room: 'Room 22' },
  { short: 'CD', code: 'CS3101-1', type: 'IPCC', title: 'Compiler Design', faculty: 'Dr. Sannidhan M S', room: 'Room 22' },
  { short: 'ME', code: 'MG1003-1', type: 'PCC', title: 'Management & Entrepreneurship', faculty: 'Dr. Ramakrishna B', room: 'Room 22' },
  { short: 'CC', code: 'CS2201-1', type: 'PEC', title: 'Cloud Computing', faculty: 'Mr. Pawan Hegde / Ms. Rajeshwari', room: 'Room 21/22' },
  { short: 'BDA', code: 'CS2331-1', type: 'PEC', title: 'Big Data Analytics', faculty: 'Dr. Vijaya Murari T', room: 'Room 22' },
  { short: 'Space', code: 'OE', type: 'Open Elective', title: 'Space Technologies', faculty: 'Open Elective Faculty', room: 'OE Room' },
  { short: 'LS', code: 'HU1008-1', type: 'AEC', title: 'Life Skills for Engineers', faculty: 'Dr. Sannidhan M S', room: 'Online' },
  { short: 'CD Lab', code: 'CS3602-1', type: 'PCC Lab', title: 'Compiler Design Lab', faculty: 'B1: Dr. Sannidhan M S, Mr. Sunil Kumar Aithal · B2: Dr. Sannidhan M S, Ms. Sowmya P', room: 'CSL46' },
  { short: 'ML Lab', code: 'CS2003-1', type: 'IPCC Lab', title: 'Machine Learning Lab', faculty: 'B1: Ms. Soumya Ashwath, Mr. Ashwin Shenoy M · B2: Ms. Soumya Ashwath, Dr. Sudeepa K B', room: 'CSL47' },
];

export function buildSem6Grid(batch: LabBatch): Array<{ day: DayOfWeek; cells: Sem6GridCell[] }> {
  const c = (
    id: string,
    short: string,
    time: string,
    overrides?: Partial<Sem6GridCell>
  ): Sem6GridCell => {
    const info = SEM6_COURSES_LEGEND.find((item) => item.short === short);
    if (!info) {
      return {
        id,
        short,
        title: short === 'Free' ? 'No Class' : short,
        code: '—',
        courseType: 'Free Slot',
        time,
        room: '—',
        faculty: '—',
        kind: 'Free',
        ...overrides,
      };
    }
    return {
      id,
      short: info.short,
      title: info.title,
      code: info.code,
      courseType: info.type,
      time,
      room: info.room,
      faculty: info.faculty,
      kind: info.short.includes('Lab') ? 'Lab' : info.short === 'LS' ? 'Study' : 'Lecture',
      ...overrides,
    };
  };

  const lunchCell = (day: string): Sem6GridCell => ({
    id: `${day}-lunch`,
    short: 'Lunch',
    title: 'Lunch Break',
    code: '—',
    courseType: 'Break',
    time: '1:00–1:55 PM',
    room: '—',
    faculty: '—',
    kind: 'Break',
  });

  const wedLab =
    batch === 'B1'
      ? c('wed-lab', 'CD Lab', '1:55–3:40 PM', {
          colSpan: 2,
          short: 'CD Lab (B1)',
          faculty: 'Dr. Sannidhan M S, Mr. Sunil Kumar Aithal',
        })
      : batch === 'B2'
        ? c('wed-lab', 'ML Lab', '1:55–3:40 PM', {
            colSpan: 2,
            short: 'ML Lab (B2)',
            faculty: 'Ms. Soumya Ashwath, Dr. Sudeepa K B',
          })
        : c('wed-lab', 'CD Lab', '1:55–3:40 PM', {
            colSpan: 2,
            short: 'CD (B1) / ML (B2)',
            title: 'Compiler Design Lab (B1) / Machine Learning Lab (B2)',
            code: 'CS3602-1 / CS2003-1',
            room: 'CSL46 / CSL47',
            faculty: 'B1: Dr. Sannidhan M S, Mr. Sunil Kumar Aithal · B2: Ms. Soumya Ashwath, Dr. Sudeepa K B',
          });

  const thuLab =
    batch === 'B1'
      ? c('thu-lab', 'ML Lab', '9:00–10:50 AM', {
          colSpan: 2,
          short: 'ML Lab (B1)',
          faculty: 'Ms. Soumya Ashwath, Mr. Ashwin Shenoy M',
        })
      : batch === 'B2'
        ? c('thu-lab', 'CD Lab', '9:00–10:50 AM', {
            colSpan: 2,
            short: 'CD Lab (B2)',
            faculty: 'Dr. Sannidhan M S, Ms. Sowmya P',
          })
        : c('thu-lab', 'ML Lab', '9:00–10:50 AM', {
            colSpan: 2,
            short: 'CD (B2) / ML (B1)',
            title: 'Compiler Design Lab (B2) / Machine Learning Lab (B1)',
            code: 'CS3602-1 / CS2003-1',
            room: 'CSL46 / CSL47',
            faculty: 'B2: Dr. Sannidhan M S, Ms. Sowmya P · B1: Ms. Soumya Ashwath, Mr. Ashwin Shenoy M',
          });

  return [
    {
      day: 'Mon',
      cells: [
        c('mon-1', 'ME', '9:00–9:55 AM'),
        c('mon-2', 'CD', '9:55–10:50 AM'),
        c('mon-34', 'Space', '11:10–1:00 PM', { colSpan: 2, short: 'Space Tech' }),
        lunchCell('mon'),
        c('mon-5', 'CC', '1:55–2:50 PM'),
        c('mon-6', 'ML', '2:50–3:40 PM'),
        c('mon-7', 'BDA', '3:40–4:30 PM'),
      ],
    },
    {
      day: 'Tue',
      cells: [
        c('tue-1', 'ML', '9:00–9:55 AM'),
        c('tue-2', 'CD', '9:55–10:50 AM'),
        c('tue-3', 'Space', '11:10–12:05 PM', { short: 'Space Tech' }),
        c('tue-4', 'CC', '12:05–1:00 PM'),
        lunchCell('tue'),
        c('tue-5', 'Space', '1:55–2:50 PM', { short: 'Space Tech' }),
        c('tue-67', 'Free', '2:50–4:30 PM', {
          colSpan: 2,
          short: 'Free Slot',
          title: 'Free Slot (IoT Lab not selected)',
          courseType: 'Elective Free Window',
        }),
      ],
    },
    {
      day: 'Wed',
      cells: [
        c('wed-1', 'CD', '9:00–9:55 AM'),
        c('wed-2', 'BDA', '9:55–10:50 AM'),
        c('wed-3', 'Space', '11:10–12:05 PM', { short: 'Space Tech' }),
        c('wed-4', 'CC', '12:05–1:00 PM'),
        lunchCell('wed'),
        wedLab,
        c('wed-7', 'Free', '3:40–4:30 PM', { short: '—' }),
      ],
    },
    {
      day: 'Thu',
      cells: [
        thuLab,
        c('thu-3', 'BDA', '11:10–12:05 PM'),
        c('thu-4', 'ML', '12:05–1:00 PM'),
        lunchCell('thu'),
        c('thu-5', 'CD', '1:55–2:50 PM'),
        c('thu-6', 'ME', '2:50–3:40 PM'),
        c('thu-7', 'Free', '3:40–4:30 PM', { short: '—' }),
      ],
    },
    {
      day: 'Fri',
      cells: [
        c('fri-1', 'ML', '9:00–9:55 AM'),
        c('fri-2', 'CD', '9:55–10:50 AM'),
        c('fri-3', 'CC', '11:10–12:05 PM'),
        c('fri-4', 'ME', '12:05–1:00 PM'),
        lunchCell('fri'),
        c('fri-5', 'BDA', '1:55–2:50 PM'),
        c('fri-6', 'ML', '2:50–3:40 PM'),
        c('fri-7', 'Free', '3:40–4:30 PM', { short: '—' }),
      ],
    },
    {
      day: 'Sat',
      cells: [
        c('sat-13', 'Free', '9:00–12:05 PM', { colSpan: 3, short: '—' }),
        c('sat-4', 'LS', '12:05–1:00 PM', { short: 'LS (Online)' }),
        lunchCell('sat'),
        c('sat-57', 'Free', '1:55–4:30 PM', { colSpan: 3, short: '—' }),
      ],
    },
  ];
}

export interface RawTimetableSlot {
  day: DayOfWeek;
  startTime: string;
  endTime: string;
  subject: string;
  room: string;
  instructor: string;
  kind: ClassKind;
}

export function buildSem6Timetable(batch: LabBatch): RawTimetableSlot[] {
  const wedLab: RawTimetableSlot =
    batch === 'B1'
      ? {
          day: 'Wed',
          startTime: '13:55',
          endTime: '15:40',
          subject: 'CD Lab: Compiler Design Lab (B1)',
          room: 'CSL46',
          instructor: 'Dr. Sannidhan M S, Mr. Sunil Kumar Aithal',
          kind: 'Lab',
        }
      : batch === 'B2'
        ? {
            day: 'Wed',
            startTime: '13:55',
            endTime: '15:40',
            subject: 'ML Lab: Machine Learning Lab (B2)',
            room: 'CSL47',
            instructor: 'Ms. Soumya Ashwath, Dr. Sudeepa K B',
            kind: 'Lab',
          }
        : {
            day: 'Wed',
            startTime: '13:55',
            endTime: '15:40',
            subject: 'CD Lab (B1) / ML Lab (B2)',
            room: 'CSL46 / CSL47',
            instructor: 'Dr. Sannidhan M S / Ms. Soumya Ashwath',
            kind: 'Lab',
          };

  const thuLab: RawTimetableSlot =
    batch === 'B1'
      ? {
          day: 'Thu',
          startTime: '09:00',
          endTime: '10:50',
          subject: 'ML Lab: Machine Learning Lab (B1)',
          room: 'CSL47',
          instructor: 'Ms. Soumya Ashwath, Mr. Ashwin Shenoy M',
          kind: 'Lab',
        }
      : batch === 'B2'
        ? {
            day: 'Thu',
            startTime: '09:00',
            endTime: '10:50',
            subject: 'CD Lab: Compiler Design Lab (B2)',
            room: 'CSL46',
            instructor: 'Dr. Sannidhan M S, Ms. Sowmya P',
            kind: 'Lab',
          }
        : {
            day: 'Thu',
            startTime: '09:00',
            endTime: '10:50',
            subject: 'CD Lab (B2) / ML Lab (B1)',
            room: 'CSL46 / CSL47',
            instructor: 'Dr. Sannidhan M S / Ms. Soumya Ashwath',
            kind: 'Lab',
          };

  return [
    // Monday
    { day: 'Mon', startTime: '09:00', endTime: '09:55', subject: 'Management & Entrepreneurship (ME)', room: 'Room 22', instructor: 'Dr. Ramakrishna B', kind: 'Lecture' },
    { day: 'Mon', startTime: '09:55', endTime: '10:50', subject: 'Compiler Design (CD)', room: 'Room 22', instructor: 'Dr. Sannidhan M S', kind: 'Lecture' },
    { day: 'Mon', startTime: '11:10', endTime: '13:00', subject: 'Space Technologies (Open Elective)', room: 'OE Room', instructor: 'Open Elective', kind: 'Lecture' },
    { day: 'Mon', startTime: '13:55', endTime: '14:50', subject: 'Cloud Computing (CC)', room: 'Room 21/22', instructor: 'Mr. Pawan Hegde / Ms. Rajeshwari', kind: 'Lecture' },
    { day: 'Mon', startTime: '14:50', endTime: '15:40', subject: 'Machine Learning (ML)', room: 'Room 22', instructor: 'Ms. Soumya Ashwath', kind: 'Lecture' },
    { day: 'Mon', startTime: '15:40', endTime: '16:30', subject: 'Big Data Analytics (BDA)', room: 'Room 22', instructor: 'Dr. Vijaya Murari T', kind: 'Lecture' },

    // Tuesday (2:50–4:30 IOT Lab skipped since Cloud Computing selected)
    { day: 'Tue', startTime: '09:00', endTime: '09:55', subject: 'Machine Learning (ML)', room: 'Room 22', instructor: 'Ms. Soumya Ashwath', kind: 'Lecture' },
    { day: 'Tue', startTime: '09:55', endTime: '10:50', subject: 'Compiler Design (CD)', room: 'Room 22', instructor: 'Dr. Sannidhan M S', kind: 'Lecture' },
    { day: 'Tue', startTime: '11:10', endTime: '12:05', subject: 'Space Technologies (Open Elective)', room: 'OE Room', instructor: 'Open Elective', kind: 'Lecture' },
    { day: 'Tue', startTime: '12:05', endTime: '13:00', subject: 'Cloud Computing (CC)', room: 'Room 21/22', instructor: 'Mr. Pawan Hegde / Ms. Rajeshwari', kind: 'Lecture' },
    { day: 'Tue', startTime: '13:55', endTime: '14:50', subject: 'Space Technologies (Open Elective)', room: 'OE Room', instructor: 'Open Elective', kind: 'Lecture' },

    // Wednesday
    { day: 'Wed', startTime: '09:00', endTime: '09:55', subject: 'Compiler Design (CD)', room: 'Room 22', instructor: 'Dr. Sannidhan M S', kind: 'Lecture' },
    { day: 'Wed', startTime: '09:55', endTime: '10:50', subject: 'Big Data Analytics (BDA)', room: 'Room 22', instructor: 'Dr. Vijaya Murari T', kind: 'Lecture' },
    { day: 'Wed', startTime: '11:10', endTime: '12:05', subject: 'Space Technologies (Open Elective)', room: 'OE Room', instructor: 'Open Elective', kind: 'Lecture' },
    { day: 'Wed', startTime: '12:05', endTime: '13:00', subject: 'Cloud Computing (CC)', room: 'Room 21/22', instructor: 'Mr. Pawan Hegde / Ms. Rajeshwari', kind: 'Lecture' },
    wedLab,

    // Thursday
    thuLab,
    { day: 'Thu', startTime: '11:10', endTime: '12:05', subject: 'Big Data Analytics (BDA)', room: 'Room 22', instructor: 'Dr. Vijaya Murari T', kind: 'Lecture' },
    { day: 'Thu', startTime: '12:05', endTime: '13:00', subject: 'Machine Learning (ML)', room: 'Room 22', instructor: 'Ms. Soumya Ashwath', kind: 'Lecture' },
    { day: 'Thu', startTime: '13:55', endTime: '14:50', subject: 'Compiler Design (CD)', room: 'Room 22', instructor: 'Dr. Sannidhan M S', kind: 'Lecture' },
    { day: 'Thu', startTime: '14:50', endTime: '15:40', subject: 'Management & Entrepreneurship (ME)', room: 'Room 22', instructor: 'Dr. Ramakrishna B', kind: 'Lecture' },

    // Friday
    { day: 'Fri', startTime: '09:00', endTime: '09:55', subject: 'Machine Learning (ML)', room: 'Room 22', instructor: 'Ms. Soumya Ashwath', kind: 'Lecture' },
    { day: 'Fri', startTime: '09:55', endTime: '10:50', subject: 'Compiler Design (CD)', room: 'Room 22', instructor: 'Dr. Sannidhan M S', kind: 'Lecture' },
    { day: 'Fri', startTime: '11:10', endTime: '12:05', subject: 'Cloud Computing (CC)', room: 'Room 21/22', instructor: 'Mr. Pawan Hegde / Ms. Rajeshwari', kind: 'Lecture' },
    { day: 'Fri', startTime: '12:05', endTime: '13:00', subject: 'Management & Entrepreneurship (ME)', room: 'Room 22', instructor: 'Dr. Ramakrishna B', kind: 'Lecture' },
    { day: 'Fri', startTime: '13:55', endTime: '14:50', subject: 'Big Data Analytics (BDA)', room: 'Room 22', instructor: 'Dr. Vijaya Murari T', kind: 'Lecture' },
    { day: 'Fri', startTime: '14:50', endTime: '15:40', subject: 'Machine Learning (ML)', room: 'Room 22', instructor: 'Ms. Soumya Ashwath', kind: 'Lecture' },

    // Saturday
    { day: 'Sat', startTime: '12:05', endTime: '13:00', subject: 'Life Skills for Engineers (LS)', room: 'Online', instructor: 'Dr. Sannidhan M S', kind: 'Study' },
  ];
}

export interface RawLabStarter {
  title: string;
  subject: string;
  experimentNo: string;
  language: LabLanguage;
  code: string;
  notes: string;
  tags: string[];
  status: LabStatus;
}

export const SEM6_STARTER_LABS: RawLabStarter[] = [
  {
    title: 'Lexical Token Classifier (CD)',
    subject: 'Compiler Design',
    experimentNo: 'CD-01',
    language: 'C',
    code: `#include <stdio.h>\n#include <ctype.h>\n#include <string.h>\n\nint isKeyword(const char* word) {\n  const char* kw[] = {"int", "float", "if", "else", "while", "return"};\n  for (int i = 0; i < 6; i++) {\n    if (strcmp(word, kw[i]) == 0) return 1;\n  }\n  return 0;\n}\n\nint main() {\n  char token[64];\n  printf("Enter token: ");\n  if (scanf("%63s", token) != 1) return 0;\n  if (isKeyword(token)) printf("Keyword\\n");\n  else if (isdigit((unsigned char)token[0])) printf("Number\\n");\n  else if (isalpha((unsigned char)token[0]) || token[0] == '_') printf("Identifier\\n");\n  else printf("Symbol / Operator\\n");\n  return 0;\n}\n`,
    notes: 'CS3602-1 CD Lab warm-up (CSL46). Good starter before moving to Lex/Flex specifications and FIRST/FOLLOW sets.',
    tags: ['cd-lab', 'lexer', 'cs3602'],
    status: 'Draft',
  },
  {
    title: 'Linear Regression Gradient Step (ML)',
    subject: 'Machine Learning',
    experimentNo: 'ML-01',
    language: 'Python',
    code: `def fit_linear_regression(xs, ys, lr=0.01, epochs=500):\n  m, b = 0.0, 0.0\n  n = len(xs)\n  for _ in range(epochs):\n    dm = sum(-2 * x * (y - (m * x + b)) for x, y in zip(xs, ys)) / n\n    db = sum(-2 * (y - (m * x + b)) for x, y in zip(xs, ys)) / n\n    m -= lr * dm\n    b -= lr * db\n  return m, b\n\nm, b = fit_linear_regression([1, 2, 3, 4], [3, 5, 7, 9])\nprint(f"y = {m:.2f}x + {b:.2f}")\n`,
    notes: 'CS2003-1 ML Lab starter (CSL47). Keep this handy when explaining MSE loss gradients in viva.',
    tags: ['ml-lab', 'regression', 'cs2003'],
    status: 'Draft',
  },
];

export interface RawNoteStarter {
  title: string;
  subject: string;
  content: string;
  tags: string[];
  isFlashcard: boolean;
  question: string;
  answer: string;
}

export const SEM6_STARTER_NOTES: RawNoteStarter[] = [
  {
    title: '6 Phases of a Compiler',
    subject: 'Compiler Design',
    content: `A compiler transforms source code into machine code through six clean phases.\n\n1. Lexical Analysis: Converts raw characters into tokens.\n2. Syntax Analysis: Builds the parse tree from grammar rules.\n3. Semantic Analysis: Checks types, scopes, and declarations.\n4. Intermediate Code Gen: Emits 3-address code independent of CPU.\n5. Code Optimization: Shrinks work without changing behavior.\n6. Code Generation: Outputs target assembly or machine instructions.\n\nKey: Symbol Table and Error Handler interact with every phase.`,
    tags: ['cd', 'cs3101', 'unit-1'],
    isFlashcard: true,
    question: 'List the 6 phases of a compiler in order.',
    answer: 'Lexical, Syntax, Semantic, Intermediate Code Gen, Code Optimization, and Code Generation.',
  },
  {
    title: 'Bias vs Variance Tradeoff',
    subject: 'Machine Learning',
    content: `Every ML model balances two sources of prediction error.\n\n- High Bias (Underfitting): Model is too simple and misses the real pattern on both train and test sets.\n- High Variance (Overfitting): Model memorizes training noise and flops on unseen test data.\n\nTakeaway: Add features or reduce regularization to fix high bias; add data, prune, or regularize to fix high variance.`,
    tags: ['ml', 'cs2003', 'exams'],
    isFlashcard: true,
    question: 'What is the quick difference between high bias and high variance?',
    answer: 'High bias underfits (too simple); high variance overfits (memorizes noise and fails on test data).',
  },
  {
    title: 'IaaS vs PaaS vs SaaS',
    subject: 'Cloud Computing',
    content: `Cloud service models differ by how much of the stack you manage.\n\n- IaaS: You rent raw VMs, storage, and networking (e.g. EC2).\n- PaaS: You push code; provider handles OS and runtime (e.g. App Engine).\n- SaaS: Ready-to-use software over the browser (e.g. Gmail, Figma).\n\nKey: Pizza analogy — home-made, take-and-bake, delivery, dine-out.`,
    tags: ['cc', 'cs2201', 'elective'],
    isFlashcard: true,
    question: 'In Cloud Computing, what is the difference between IaaS and PaaS?',
    answer: 'IaaS gives you VMs/storage to manage OS & apps; PaaS manages the OS/runtime so you only deploy code.',
  },
  {
    title: 'The 5 Vs of Big Data',
    subject: 'Big Data Analytics',
    content: `Big Data goes beyond what a single SQL box can comfortably handle.\n\n1. Volume: Massive scale (TB to PB).\n2. Velocity: Fast continuous streaming arrival.\n3. Variety: Structured tables, JSON logs, video, and text.\n4. Veracity: Data quality, noise, and trustworthiness.\n5. Value: Turning raw dumps into real decisions.\n\nTakeaway: Expect a short-answer question on the 5 Vs in early BDA internals.`,
    tags: ['bda', 'cs2331', 'elective'],
    isFlashcard: true,
    question: 'Name the 5 Vs of Big Data.',
    answer: 'Volume, Velocity, Variety, Veracity, and Value.',
  },
  {
    title: 'Satellite Orbital Regimes (Space Tech)',
    subject: 'Space Technologies',
    content: `Satellites sit at different altitudes depending on their mission.\n\n- LEO (Low Earth Orbit, ~160–2,000 km): Fast period (~90 min), great for imaging & Starlink.\n- MEO (Medium Earth Orbit, ~2,000–35,786 km): Used for GPS/GNSS navigation.\n- GEO (Geostationary, ~35,786 km): Matches Earth rotation, ideal for weather & TV broadcast.\n\nKey: Higher orbit means wider ground coverage, but higher signal latency.`,
    tags: ['space-tech', 'open-elective'],
    isFlashcard: true,
    question: 'Which orbital regime hovers over the same spot on Earth?',
    answer: 'Geostationary Orbit (GEO) at roughly 35,786 km altitude.',
  },
];
