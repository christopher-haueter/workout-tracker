// The starting plans and exercise names. Only the Worker reads this file; it is never served.
const WARMUP = '5 minutes of easy cardio';
const ROWER = { id: 'rower', unit: 'min', sets: 1, reps: 10, max_reps: 20, rest: 0, start: 0, step: 0, alts: ['exercise-bike'] };
const LIBRARY = {
  'hack-squat': { start: 50, step: 10 },
  'goblet-squat': { start: 20, step: 5 },
  'smith-squat': { start: 45, step: 10 },
  'neutral-pulldown': { start: 60, step: 5 },
  'high-row': { start: 50, step: 5 },
  'chest-press': { start: 40, step: 5 },
  'incline-db-press': { start: 15, step: 5 },
  'barbell-deadlift': { start: 65, step: 10 },
  'cable-pull-through': { start: 30, step: 5 },
  'db-rdl': { start: 15, step: 5 },
  'machine-row': { start: 50, step: 5 },
  'db-row': { start: 20, step: 5 },
  'suitcase-carry': { start: 25, step: 5 },
  'trap-bar-carry': { start: 65, step: 10 },
  'exercise-bike': { start: 0, step: 0 },
  'cable-lateral-raise': { start: 5, step: 5 },
  'side-plank': { start: 0, step: 0 },
  'shoulder-press-machine': { start: 20, step: 5 },
  'hip-thrust': { start: 45, step: 10 },
  'glute-bridge': { start: 0, step: 0 },
  'rear-delt-fly': { start: 30, step: 5 },
  'bird-dog': { start: 0, step: 0 }
};
// rev goes up whenever the seed data changes, so the server adds the new rows once.
export const SEED = {
  rev: 2,
  program: {
    version: 1,
    status: 'active',
    proposed_by: 'user',
    rationale: 'Starting plan',
    created_at: '2026-01-05T00:00:00.000Z',
    decided_at: '2026-01-05T00:00:00.000Z',
    updated_at: '2026-01-05T00:00:00.000Z',
    body: {
      name: 'Full body',
      warmup: WARMUP,
      rules: { gap_days: 10, drop: 0.1, stall: 3, round: 5 },
      lifts: [
        {
          id: 'leg-press',
          sets: 3,
          reps: 10,
          max_reps: 10,
          rest: 120,
          start: 60,
          step: 10,
          alts: ['hack-squat', 'goblet-squat', 'smith-squat']
        },
        {
          id: 'lat-pulldown',
          sets: 3,
          reps: 10,
          max_reps: 10,
          rest: 90,
          start: 65,
          step: 5,
          alts: ['neutral-pulldown', 'high-row']
        },
        {
          id: 'db-bench',
          sets: 3,
          reps: 10,
          max_reps: 12,
          rest: 90,
          start: 20,
          step: 5,
          alts: ['chest-press', 'incline-db-press']
        },
        {
          id: 'db-rdl',
          sets: 2,
          reps: 10,
          max_reps: 12,
          rest: 120,
          start: 15,
          step: 5,
          alts: ['barbell-deadlift', 'cable-pull-through']
        },
        { id: 'cable-row', sets: 2, reps: 10, max_reps: 10, rest: 90, start: 45, step: 5, alts: ['machine-row', 'db-row'] },
        {
          id: 'farmer-carry',
          sets: 3,
          reps: 30,
          max_reps: 30,
          rest: 60,
          start: 30,
          step: 5,
          alts: ['suitcase-carry', 'trap-bar-carry']
        },
        ROWER
      ],
      library: LIBRARY
    }
  },
  // The next plan. It is stored as pending and changes nothing until it is approved in the app.
  proposal: {
    version: 2,
    status: 'pending',
    proposed_by: 'claude',
    created_at: '2026-01-06T00:00:00.000Z',
    decided_at: null,
    updated_at: '2026-01-06T00:00:00.000Z',
    rationale: 'Two alternating workouts, with more work for the shoulders and the upper back.',
    body: {
      name: 'Full body',
      warmup: WARMUP,
      rules: { gap_days: 10, drop: 0.1, stall: 3, round: 5, easy_steps: 2 },
      days: [
        {
          id: 'a',
          name: 'Workout A',
          lifts: [
            {
              id: 'leg-press',
              sets: 3,
              reps: 10,
              max_reps: 10,
              rest: 120,
              start: 60,
              step: 10,
              alts: ['hack-squat', 'goblet-squat', 'smith-squat']
            },
            {
              id: 'db-bench',
              sets: 3,
              reps: 10,
              max_reps: 12,
              rest: 90,
              start: 20,
              step: 5,
              alts: ['chest-press', 'incline-db-press']
            },
            { id: 'cable-row', sets: 3, reps: 10, max_reps: 10, rest: 90, start: 45, step: 5, alts: ['machine-row', 'db-row'] },
            {
              id: 'lateral-raise',
              pair: 'plank',
              sets: 2,
              reps: 10,
              max_reps: 15,
              rest: 20,
              start: 5,
              step: 5,
              alts: ['cable-lateral-raise']
            },
            {
              id: 'plank',
              pair: 'lateral-raise',
              unit: 's',
              rep_step: 10,
              sets: 2,
              reps: 30,
              max_reps: 60,
              rest: 60,
              start: 0,
              step: 0,
              alts: ['side-plank']
            },
            {
              id: 'farmer-carry',
              unit: 'm',
              sets: 3,
              reps: 30,
              max_reps: 30,
              rest: 60,
              start: 30,
              step: 5,
              alts: ['suitcase-carry', 'trap-bar-carry']
            },
            ROWER
          ]
        },
        {
          id: 'b',
          name: 'Workout B',
          lifts: [
            {
              id: 'barbell-deadlift',
              sets: 2,
              reps: 8,
              max_reps: 8,
              rest: 120,
              start: 75,
              step: 10,
              alts: ['db-rdl', 'cable-pull-through']
            },
            {
              id: 'lat-pulldown',
              sets: 3,
              reps: 10,
              max_reps: 10,
              rest: 90,
              start: 65,
              step: 5,
              alts: ['neutral-pulldown', 'high-row']
            },
            { id: 'db-ohp', sets: 3, reps: 10, max_reps: 12, rest: 90, start: 15, step: 5, alts: ['shoulder-press-machine'] },
            {
              id: 'split-squat',
              sets: 2,
              reps: 8,
              max_reps: 12,
              rest: 75,
              start: 0,
              step: 5,
              alts: ['hip-thrust', 'glute-bridge']
            },
            {
              id: 'face-pull',
              pair: 'dead-bug',
              sets: 2,
              reps: 12,
              max_reps: 15,
              rest: 20,
              start: 25,
              step: 5,
              alts: ['rear-delt-fly']
            },
            {
              id: 'dead-bug',
              pair: 'face-pull',
              sets: 2,
              reps: 8,
              max_reps: 12,
              rest: 60,
              start: 0,
              step: 0,
              alts: ['bird-dog']
            },
            ROWER
          ]
        }
      ],
      library: LIBRARY
    }
  },
  lifts: [
    ['leg-press', 'Leg press', 'machine'],
    ['lat-pulldown', 'Lat pulldown', 'cable'],
    ['db-bench', 'Dumbbell bench press', 'dumbbell'],
    ['db-rdl', 'Dumbbell Romanian deadlift', 'dumbbell'],
    ['cable-row', 'Seated cable row', 'cable'],
    ['farmer-carry', 'Farmer carry', 'carry'],
    ['hack-squat', 'Hack squat', 'machine'],
    ['goblet-squat', 'Goblet squat', 'free'],
    ['smith-squat', 'Smith machine squat', 'machine'],
    ['neutral-pulldown', 'Neutral-grip pulldown', 'cable'],
    ['high-row', 'Machine high row', 'machine'],
    ['chest-press', 'Chest press machine', 'machine'],
    ['incline-db-press', 'Incline dumbbell press', 'dumbbell'],
    ['barbell-deadlift', 'Barbell deadlift', 'barbell'],
    ['cable-pull-through', 'Cable pull-through', 'cable'],
    ['machine-row', 'Machine row', 'machine'],
    ['db-row', 'One-arm dumbbell row', 'free'],
    ['suitcase-carry', 'Suitcase carry', 'free'],
    ['trap-bar-carry', 'Trap bar carry', 'barbell'],
    ['rower', 'Rowing machine', 'cardio'],
    ['exercise-bike', 'Exercise bike', 'cardio'],
    ['lateral-raise', 'Dumbbell lateral raise', 'dumbbell'],
    ['cable-lateral-raise', 'Cable lateral raise', 'cable'],
    ['plank', 'Plank', 'bodyweight'],
    ['side-plank', 'Side plank (each side)', 'bodyweight'],
    ['db-ohp', 'Seated dumbbell press', 'dumbbell'],
    ['shoulder-press-machine', 'Shoulder press machine', 'machine'],
    ['split-squat', 'Split squat (each leg)', 'dumbbell'],
    ['hip-thrust', 'Barbell hip thrust', 'barbell'],
    ['glute-bridge', 'Glute bridge', 'bodyweight'],
    ['face-pull', 'Cable face pull', 'cable'],
    ['rear-delt-fly', 'Rear delt fly machine', 'machine'],
    ['dead-bug', 'Dead bug (each side)', 'bodyweight'],
    ['bird-dog', 'Bird dog (each side)', 'bodyweight']
  ]
};
