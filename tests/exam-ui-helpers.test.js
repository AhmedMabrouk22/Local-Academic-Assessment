import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  LOW_TIME_SECONDS,
  buildAnswersPayload,
  clampQuestionIndex,
  extractAnswers,
  formatTimer,
  getAnsweredCount,
  getNavigatorItems,
  getPrevNextState,
  getUnansweredIndexes,
  isQuestionAnswered,
  isTimerLow
} from '../src/client/src/utils/exam.js';

const QUESTIONS = [
  { id: 101, position: 0, type: 'mcq', text: 'Q1', points: 2, options: [{ id: 1 }, { id: 2 }] },
  { id: 55, position: 1, type: 'true_false', text: 'Q2', points: 1 },
  { id: 9, position: 2, type: 'mcq', text: 'Q3', points: 3, options: [{ id: 3 }, { id: 4 }] },
  { id: 77, position: 3, type: 'true_false', text: 'Q4', points: 1 }
];

test('isQuestionAnswered handles MCQ, true, and false selections correctly', () => {
  assert.equal(isQuestionAnswered(QUESTIONS[0], undefined), false);
  assert.equal(isQuestionAnswered(QUESTIONS[0], { selectedOptionId: null }), false);
  assert.equal(isQuestionAnswered(QUESTIONS[0], { selectedOptionId: 2 }), true);
  assert.equal(isQuestionAnswered(QUESTIONS[1], { selectedBool: null }), false);
  assert.equal(isQuestionAnswered(QUESTIONS[1], { selectedBool: true }), true);
  assert.equal(isQuestionAnswered(QUESTIONS[1], { selectedBool: false }), true);
  assert.equal(isQuestionAnswered(null, { selectedBool: true }), false);
});

test('navigator uses sequential numbers and accurate answered/current states', () => {
  const answers = {
    101: { selectedOptionId: 2 },
    55: { selectedBool: false },
    9: { selectedOptionId: null },
    77: { selectedBool: null }
  };
  assert.deepEqual(getNavigatorItems(QUESTIONS, answers, 1), [
    { index: 0, number: 1, answered: true, isCurrent: false },
    { index: 1, number: 2, answered: true, isCurrent: true },
    { index: 2, number: 3, answered: false, isCurrent: false },
    { index: 3, number: 4, answered: false, isCurrent: false }
  ]);
  assert.equal(getAnsweredCount(QUESTIONS, answers), 2);
  assert.deepEqual(getUnansweredIndexes(QUESTIONS, answers), [2, 3]);
  assert.deepEqual(
    getUnansweredIndexes(QUESTIONS, {
      101: { selectedOptionId: 1 },
      55: { selectedBool: true },
      9: { selectedOptionId: 3 },
      77: { selectedBool: false }
    }),
    []
  );
});

test('prev/next bounds and index clamping protect exam navigation', () => {
  assert.deepEqual(getPrevNextState(0, 4), { canPrev: false, canNext: true });
  assert.deepEqual(getPrevNextState(3, 4), { canPrev: true, canNext: false });
  assert.deepEqual(getPrevNextState(1, 4, true), { canPrev: false, canNext: false });
  assert.deepEqual(getPrevNextState(0, 1), { canPrev: false, canNext: false });
  assert.deepEqual(getPrevNextState(4, 4), { canPrev: false, canNext: false });
  assert.equal(clampQuestionIndex(-3, 4), 0);
  assert.equal(clampQuestionIndex(99, 4), 3);
  assert.equal(clampQuestionIndex(Number.NaN, 4), 0);
  assert.equal(clampQuestionIndex(0, 0), 0);
});

test('timer formatting and low-time threshold', () => {
  assert.equal(LOW_TIME_SECONDS, 60);
  assert.equal(formatTimer(65), '01:05');
  assert.equal(formatTimer(0), '00:00');
  assert.equal(isTimerLow(61), false);
  assert.equal(isTimerLow(60), true);
  assert.equal(isTimerLow(1), true);
  assert.equal(isTimerLow(0), true);
  assert.equal(isTimerLow(Number.NaN), false);
});

test('answer payload and extractAnswers preserve false and unanswered nulls', () => {
  const attempt = { questions: QUESTIONS };
  const answers = {
    101: { selectedOptionId: 2 },
    55: { selectedBool: false },
    9: { selectedOptionId: null },
    77: { selectedBool: null }
  };
  assert.deepEqual(buildAnswersPayload(attempt, answers), [
    { questionId: 101, selectedOptionId: 2 },
    { questionId: 55, selectedBool: false },
    { questionId: 9, selectedOptionId: null },
    { questionId: 77, selectedBool: null }
  ]);
  const resumed = {
    questions: [
      { id: 101, type: 'mcq', selectedOptionId: 2 },
      { id: 55, type: 'true_false', selectedBool: false },
      { id: 9, type: 'mcq', selectedOptionId: null },
      { id: 77, type: 'true_false', selectedBool: null }
    ]
  };
  assert.deepEqual(extractAnswers(resumed), answers);
});

test('client HTML shell declares English language and LTR direction', () => {
  const html = fs.readFileSync(path.resolve('src/client/index.html'), 'utf8');
  assert.match(html, /<html[^>]*\blang="en"[^>]*>/);
  assert.match(html, /<html[^>]*\bdir="ltr"[^>]*>/);
  assert.match(html, /<title>Local Academic Assessment<\/title>/);
});

test('client and server runtime sources contain no Arabic UI or error strings', () => {
  const arabic = /[\u0600-\u06FF]/;
  const offenders = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|jsx|html)$/.test(entry.name)) {
        const lines = fs.readFileSync(full, 'utf8').split('\n');
        lines.forEach((line, i) => {
          if (arabic.test(line)) offenders.push(`${full}:${i + 1}`);
        });
      }
    }
  }
  walk(path.resolve('src/client'));
  walk(path.resolve('src/server'));
  assert.deepEqual(offenders, []);
});
