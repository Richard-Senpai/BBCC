/**
 * Calculate current streak and longest run for a member from their completions in memory.
 * Eliminates N+1 database queries on admin rosters and hub calculations.
 */
export function calculateMemberStreakFromCompletions(
  completedDayNumbers: number[],
  currentDay: number
): { currentStreak: number; longestRun: number } {
  if (!completedDayNumbers || completedDayNumbers.length === 0) {
    return { currentStreak: 0, longestRun: 0 }
  }

  const set = new Set(completedDayNumbers)
  const maxDay = Math.max(...completedDayNumbers)

  // 1. Longest run (maximum consecutive streak across the challenge)
  let longestRun = 0
  let tempRun = 0
  for (let d = 1; d <= maxDay; d++) {
    if (set.has(d)) {
      tempRun++
      if (tempRun > longestRun) longestRun = tempRun
    } else {
      tempRun = 0
    }
  }

  // 2. Current streak: consecutive days ending at currentDay (or currentDay - 1 if currentDay not yet completed)
  let currentStreak = 0
  if (currentDay > 0) {
    let checkDay = currentDay
    if (!set.has(checkDay)) {
      checkDay = currentDay - 1
    }
    while (checkDay > 0 && set.has(checkDay)) {
      currentStreak++
      checkDay--
    }
  }

  return { currentStreak, longestRun }
}
