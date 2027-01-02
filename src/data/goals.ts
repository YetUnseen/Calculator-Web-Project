/** Something to reach while driving, in steps of growing size. What is counted is kept between visits. */
export interface Goal {
  id: GoalId;
  name: string;
  /** What to do for a step. */
  task(target: string): string;
  /** Of a speed or a height the best one counts, of everything else all of it together. */
  unit: 'count' | 'km' | 'kmh' | 'm';
  /** How much each step takes, and what it pays. */
  steps: readonly (readonly [target: number, reward: number])[];
}

export const GOAL_IDS = [
  'distance', 'passes', 'close', 'thread', 'slipstream', 'clean', 'places', 'bridge', 'loop', 'ends', 'tolls', 'barrier', 'cameras', 'courtesy', 'papers', 'helper', 'night', 'weather', 'manual', 'speed'
] as const;
export type GoalId = (typeof GOAL_IDS)[number];

const many = (n: string, one: string, more: string) => (n === '1' ? one : more.replace('#', n));

export const GOALS: readonly Goal[] = [
  { id: 'distance', name: 'Long way', unit: 'km', task: (n) => `Drive ${n}`, steps: [[10, 500], [50, 1500], [150, 4000], [500, 12000], [1500, 30000]] },
  { id: 'passes', name: 'Overtaker', unit: 'count', task: (n) => `Pass ${n} cars cleanly`, steps: [[25, 500], [100, 1500], [400, 5000], [1500, 15000]] },
  { id: 'close', name: 'Hair’s breadth', unit: 'count', task: (n) => `Make ${n} close passes`, steps: [[10, 500], [50, 2000], [200, 6000], [800, 18000]] },
  { id: 'thread', name: 'Needle', unit: 'count', task: (n) => `Drive between two cars ${many(n, 'once', '# times')}`, steps: [[3, 500], [15, 2500], [60, 8000], [200, 20000]] },
  { id: 'slipstream', name: 'Slingshot', unit: 'count', task: (n) => `Pass out of the slipstream ${n} times`, steps: [[5, 500], [25, 2500], [100, 8000]] },
  { id: 'clean', name: 'Not a scratch', unit: 'km', task: (n) => `Drive ${n} without touching anything`, steps: [[5, 750], [15, 2500], [40, 8000], [100, 25000]] },
  { id: 'places', name: 'City by city', unit: 'count', task: (n) => `Reach ${n} places on the real roads`, steps: [[5, 500], [25, 2000], [80, 6000], [250, 18000]] },
  { id: 'bridge', name: 'Two continents', unit: 'count', task: (n) => `Cross the Bosphorus ${many(n, 'once', '# times')}`, steps: [[1, 1000], [5, 3000], [20, 10000]] },
  { id: 'loop', name: 'Round again', unit: 'count', task: (n) => `On the way back from Akyazı, take the Kurtköy exit to turn round${many(n, '', ', # times')}`, steps: [[1, 3000], [5, 12000]] },
  { id: 'ends', name: 'End of the road', unit: 'count', task: (n) => `Drive a real road to its end and turn back${many(n, '', ', # times')}`, steps: [[1, 2500], [3, 6000], [10, 20000]] },
  { id: 'tolls', name: 'Exact change', unit: 'count', task: (n) => `Go through ${n} toll gates without breaking a barrier`, steps: [[2, 500], [10, 2500], [40, 9000]] },
  { id: 'barrier', name: 'Lift-off', unit: 'm', task: (n) => `Ram a toll barrier so that it flies ${n} high`, steps: [[8, 500], [12, 2000], [15, 6000]] },
  { id: 'cameras', name: 'Smile', unit: 'count', task: (n) => `Pass ${n} speed cameras within the limit`, steps: [[5, 500], [30, 2500], [120, 9000]] },
  { id: 'courtesy', name: 'After you', unit: 'count', task: (n) => `Make room for ${n} drivers who want to change lanes`, steps: [[5, 500], [25, 2000], [100, 7000]] },
  { id: 'papers', name: 'Papers, please', unit: 'count', task: (n) => `Get through ${many(n, 'a police check', '# police checks')} without a ticket`, steps: [[1, 750], [5, 3000], [20, 10000]] },
  { id: 'helper', name: 'Jump leads', unit: 'count', task: (n) => `Help ${many(n, 'somebody', '# people')} who broke down on the shoulder`, steps: [[1, 750], [5, 3000], [20, 10000]] },
  { id: 'night', name: 'Night shift', unit: 'km', task: (n) => `Drive ${n} at night`, steps: [[10, 750], [50, 3000], [200, 10000]] },
  { id: 'weather', name: 'Foul weather', unit: 'km', task: (n) => `Drive ${n} in rain or snow`, steps: [[10, 1000], [50, 4000], [200, 12000]] },
  { id: 'manual', name: 'Three pedals', unit: 'km', task: (n) => `Drive ${n} with the manual gearbox`, steps: [[5, 750], [30, 3000], [150, 10000]] },
  { id: 'speed', name: 'Flat out', unit: 'kmh', task: (n) => `Reach ${n}`, steps: [[200, 500], [250, 1500], [300, 5000], [350, 15000]] }
];

export const goalOf = (id: GoalId) => GOALS.find((goal) => goal.id === id)!;

/** What is remembered of each: how far one got, and how many steps were paid. */
export interface GoalState {
  have: number;
  paid: number;
}
