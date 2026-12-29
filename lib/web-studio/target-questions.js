// lib/web-studio/target-questions.js
// The owner's list of questions their site should answer (docs/web-studio-redblue-gap.md item 5).
// Pure: checks and cleans the list; the route saves it. All or nothing, so a list that is over a
// limit is never saved in part.
'use strict';

const MAX_QUESTIONS = 50;
const MAX_LENGTH = 200;

// Returns { questions } or { errors }. An empty list is valid: it clears the saved one.
function normalizeTargetQuestions(input) {
  if (!Array.isArray(input) || input.some((q) => typeof q !== 'string')) return { errors: ['Questions must be a list of text'] };
  const seen = new Set();
  const questions = [];
  for (const raw of input) {
    const q = raw.normalize('NFC').replace(/\s+/g, ' ').trim(); // one line each, as the panel shows them
    if (!q || seen.has(q.toLowerCase())) continue;
    if (q.length > MAX_LENGTH) return { errors: [`A question is ${q.length} characters long, and the limit is ${MAX_LENGTH}: "${q.slice(0, 40)}..."`] };
    seen.add(q.toLowerCase());
    questions.push(q);
  }
  if (questions.length > MAX_QUESTIONS) return { errors: [`There are ${questions.length} questions, and the limit is ${MAX_QUESTIONS}`] };
  return { questions };
}

module.exports = { normalizeTargetQuestions };
