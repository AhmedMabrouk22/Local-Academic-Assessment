export const LOW_TIME_SECONDS = 60;

export function isQuestionAnswered(question, answer) {
  if (!question) return false;
  if (question.type === 'mcq') {
    return answer?.selectedOptionId != null;
  }
  return answer?.selectedBool !== null && answer?.selectedBool !== undefined;
}

export function getAnsweredCount(questions, answers) {
  return (questions ?? []).filter((question) =>
    isQuestionAnswered(question, answers?.[question.id])
  ).length;
}

export function getUnansweredIndexes(questions, answers) {
  const list = questions ?? [];
  const indexes = [];
  for (let index = 0; index < list.length; index += 1) {
    if (!isQuestionAnswered(list[index], answers?.[list[index].id])) {
      indexes.push(index);
    }
  }
  return indexes;
}

export function getNavigatorItems(questions, answers, currentIndex) {
  return (questions ?? []).map((question, index) => ({
    index,
    number: index + 1,
    answered: isQuestionAnswered(question, answers?.[question.id]),
    isCurrent: index === currentIndex
  }));
}

export function getPrevNextState(currentIndex, totalCount, pending = false) {
  const valid =
    Number.isInteger(currentIndex) &&
    Number.isInteger(totalCount) &&
    totalCount > 0 &&
    currentIndex >= 0 &&
    currentIndex < totalCount;
  return {
    canPrev: !pending && valid && currentIndex > 0,
    canNext: !pending && valid && currentIndex < totalCount - 1
  };
}

export function clampQuestionIndex(index, totalCount) {
  if (!Number.isInteger(totalCount) || totalCount <= 0) return 0;
  const value = Number.isInteger(index) ? index : 0;
  return Math.min(Math.max(value, 0), totalCount - 1);
}

export function isTimerLow(remainingSeconds) {
  return (
    Number.isFinite(remainingSeconds) &&
    remainingSeconds >= 0 &&
    remainingSeconds <= LOW_TIME_SECONDS
  );
}

export function formatTimer(totalSeconds) {
  const safeSeconds =
    Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0;
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function buildAnswersPayload(attempt, answers) {
  return attempt.questions.map((question) => {
    const selected = answers[question.id];
    if (question.type === 'mcq') {
      return {
        questionId: question.id,
        selectedOptionId: selected?.selectedOptionId ?? null
      };
    }
    return {
      questionId: question.id,
      selectedBool: selected?.selectedBool ?? null
    };
  });
}

export function extractAnswers(attempt) {
  const result = {};
  for (const question of attempt.questions) {
    if (question.type === 'mcq') {
      result[question.id] = { selectedOptionId: question.selectedOptionId ?? null };
    } else {
      result[question.id] = { selectedBool: question.selectedBool ?? null };
    }
  }
  return result;
}
