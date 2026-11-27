import { greet } from './spike-lib.ts';

interface Result {
  main: boolean;
  node: string;
}

const result: Result = { main: import.meta.main === true, node: process.versions.node };
if (import.meta.main) {
  console.log(greet('tpm-sprint-review-slide'), JSON.stringify(result));
}
