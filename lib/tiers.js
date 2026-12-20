'use strict';
/** Basic / Premium plan for CP Runner (used by lib/premium.js and the dashboard). © 2026 Imudaypamu */
module.exports = {
  id: 'cp-runner',
  name: 'CP Runner',
  prefix: 'cpRunner',
  basic: [
    'Run every sample test with one key: Accepted, Wrong answer, Time limit, Runtime error, Compilation error',
    'Side-by-side expected vs your output, with the first difference pointed out',
    'One click import from Competitive Companion (Codeforces, AtCoder, CodeChef, LeetCode and 100+ sites)',
    'Paste a problem statement: sample inputs and outputs are found for you',
    'C++, C, Python, Java, JavaScript, Go, Rust, Kotlin and Ruby, with your own compiler flags',
    'Token, line, exact, case-insensitive and floating-point comparison'
  ],
  premium: [
    { id: 'stress', label: 'Stress testing', detail: 'Generator + brute force + your solution, hundreds of random tests until they disagree; keeps the smallest failing input and adds it as a test' },
    { id: 'checker', label: 'Custom checker', detail: 'Problems with many correct answers: plug in a testlib-style checker program' },
    { id: 'history', label: 'Run history', detail: 'Every run of every problem: verdict timeline, slowest test over time, and when a test first broke' },
    { id: 'watch', label: 'Run on save', detail: 'Tests run by themselves every time you save the file' }
  ],
  messages: { stress: 'stress', setChecker: 'checker', clearHistory: 'history' }
};
