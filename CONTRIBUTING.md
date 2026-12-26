# Contributing

You need Node.js 20 or newer. There is nothing to install.

```
npm test
npm run benchmark
```

## Adding or changing a rule

1. Add the attack to `src/corpus.js`, and add at least one harmless sentence that looks similar.
2. Run `npm test` and check that the new attack fails.
3. Edit the rule in `src/engine.js`. Give it 5 points only if a match is enough to block on its own.
4. Run the tests again. One of them sends long hostile input to every rule, to catch slow patterns.
5. Run `npm run benchmark` and update the table in the README. A test compares the two.

Do not tune a rule on the samples marked `tuned: false` in `benchmark/gotestwaf.js`. They only measure something while nobody has looked at them to write rules.

If a sample is a limit you accept, mark it `known: true` and leave it in the list.
