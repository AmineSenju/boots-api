'use strict';

// The route's grade is the highest SAC grade actually supplied by OSM.
// Missing/zero ratings mean "not recorded", not an easy trail.
const routeDifficulty = (details) => {
  const ratings = (Array.isArray(details?.hike_rating) ? details.hike_rating : [])
    .filter(segment => Array.isArray(segment) && segment[1] > segment[0])
    .map(segment => segment[2])
    .filter(rating => Number.isInteger(rating) && rating >= 1 && rating <= 6);
  if (!ratings.length) return { difficulty: null, hiking_grade: null };
  const grade = ratings.reduce((maximum, rating) => Math.max(maximum, rating), 0);
  return {
    difficulty: grade === 1 ? 'facile' : grade <= 3 ? 'moyen' : 'difficile',
    hiking_grade: `T${grade}`,
  };
};

const difficultyLevels = [
  { value: 'facile', label: 'Facile', hiking_grades: ['T1'] },
  { value: 'moyen', label: 'Moyen', hiking_grades: ['T2', 'T3'] },
  { value: 'difficile', label: 'Difficile', hiking_grades: ['T4', 'T5', 'T6'] },
];

module.exports = { routeDifficulty, difficultyLevels };
