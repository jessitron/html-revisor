// The step port: step(name, fn) runs fn and returns what it returns. Tier II, and it imports
// nothing. The caller supplies step to observe each step, as a span, and hands fn a
// note(attributes) for what the step found out. A domain function takes it as a parameter that
// defaults to justRun: left out, the steps just run.
export const justRun = (name, fn) => fn(() => {});
