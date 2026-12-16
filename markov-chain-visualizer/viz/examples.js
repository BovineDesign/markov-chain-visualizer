/* Sample chains for the viewer. Generic examples, not game content. */
window.EXAMPLES = {
  "Population levels": {
    states: ["Extinct", "Low", "Medium", "High"],
    matrix: [
      [1, 0, 0, 0],
      [0.1, 0.5, 0.4, 0],
      [0, 0.2, 0.6, 0.2],
      [0, 0, 0.5, 0.5],
    ],
  },
  "Weather": {
    states: ["Sunny", "Cloudy", "Rainy"],
    matrix: [
      [0.7, 0.2, 0.1],
      [0.3, 0.4, 0.3],
      [0.2, 0.4, 0.4],
    ],
  },
  "Cycle": {
    states: ["A", "B", "C", "D", "E"],
    matrix: [
      [0, 1, 0, 0, 0],
      [0, 0, 1, 0, 0],
      [0, 0, 0, 1, 0],
      [0, 0, 0, 0, 1],
      [1, 0, 0, 0, 0],
    ],
  },
  // Three species, each its own Low/Medium/High chain (one turn = one season).
  // Rows are listed Low, Medium, High. Links tilt a species' odds for one turn
  // (positive = more likely to move up a level). Starts unbalanced: too many foxes,
  // too few rabbits. See GAME_DESIGN.md, "Starting scenario: grass, rabbits, foxes".
  "Grass, rabbits, foxes": {
    states: [
      "Grass Low", "Grass Medium", "Grass High",
      "Rabbits Low", "Rabbits Medium", "Rabbits High",
      "Foxes Low", "Foxes Medium", "Foxes High",
    ],
    matrix: [
      // Grass: regrows on its own
      [0.4, 0.5, 0.1, 0, 0, 0, 0, 0, 0],
      [0.1, 0.6, 0.3, 0, 0, 0, 0, 0, 0],
      [0.05, 0.35, 0.6, 0, 0, 0, 0, 0, 0],
      // Rabbits
      [0, 0, 0, 0.5, 0.4, 0.1, 0, 0, 0],
      [0, 0, 0, 0.2, 0.5, 0.3, 0, 0, 0],
      [0, 0, 0, 0.1, 0.5, 0.4, 0, 0, 0],
      // Foxes: decline unless fed
      [0, 0, 0, 0, 0, 0, 0.6, 0.3, 0.1],
      [0, 0, 0, 0, 0, 0, 0.3, 0.5, 0.2],
      [0, 0, 0, 0, 0, 0, 0.2, 0.4, 0.4],
    ],
    groups: [
      { name: "Grass", color: "#3c8d4f", states: ["Grass Low", "Grass Medium", "Grass High"] },
      { name: "Rabbits", color: "#9a7b4f", states: ["Rabbits Low", "Rabbits Medium", "Rabbits High"] },
      { name: "Foxes", color: "#c0562b", states: ["Foxes Low", "Foxes Medium", "Foxes High"] },
    ],
    links: [
      { if: "Rabbits High", then: "Grass", shift: -0.3 },
      { if: "Rabbits Low", then: "Grass", shift: 0.2 },
      { if: "Grass High", then: "Rabbits", shift: 0.3 },
      { if: "Grass Low", then: "Rabbits", shift: -0.3 },
      { if: "Foxes High", then: "Rabbits", shift: -0.4 },
      { if: "Foxes Low", then: "Rabbits", shift: 0.2 },
      { if: "Rabbits High", then: "Foxes", shift: 0.3 },
      { if: "Rabbits Low", then: "Foxes", shift: -0.4 },
    ],
    start: ["Grass High", "Rabbits Low", "Foxes High"],
  },
  // The simplest version: two species, each only Low or High. Each species'
  // state nudges the other's odds for the next turn (see the links), which makes
  // the populations chase each other in a cycle. See GAME_DESIGN.md.
  "Rabbits and foxes (simple)": {
    states: ["Rabbits Low", "Rabbits High", "Foxes Low", "Foxes High"],
    matrix: [
      [0.6, 0.4, 0, 0], // Rabbits Low:  stay Low 0.6, grow to High 0.4
      [0.3, 0.7, 0, 0], // Rabbits High: drop to Low 0.3, stay High 0.7
      [0, 0, 0.7, 0.3], // Foxes Low:    stay Low 0.7, grow to High 0.3
      [0, 0, 0.4, 0.6], // Foxes High:   drop to Low 0.4, stay High 0.6
    ],
    groups: [
      { name: "Rabbits", color: "#9a7b4f", states: ["Rabbits Low", "Rabbits High"] },
      { name: "Foxes", color: "#c0562b", states: ["Foxes Low", "Foxes High"] },
    ],
    links: [
      { if: "Foxes High", then: "Rabbits", shift: -0.5 }, // lots of foxes eat rabbits
      { if: "Foxes Low", then: "Rabbits", shift: 0.5 }, // few foxes: rabbits thrive
      { if: "Rabbits High", then: "Foxes", shift: 0.5 }, // lots of food for foxes
      { if: "Rabbits Low", then: "Foxes", shift: -0.5 }, // foxes go hungry
    ],
    start: ["Rabbits Low", "Foxes High"],
  },
};
