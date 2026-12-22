# `scripts/answer-samples.ts`

Regenerates src/answer-samples.ts and src/answer-shapes.json from the view fixtures.

Run `bun scripts/answer-samples.ts` after changing a published answer or its fixture. Writes the typed ANSWER_SAMPLES module and the key-path shapes (via regeneratedShapes against the committed shapes, so versions track breaks). src/answers.test.ts fails until it is rerun.

Consumes:
- answerSamples, regeneratedShapes, sampleShapes from src/views/view-fixtures.ts
- existing src/answer-shapes.json

Provides:
- src/answer-samples.ts (generated)
- src/answer-shapes.json (generated)

Invariants:
- The generated module's type literal names each published answer (waves.list, brainstorm.get, plans.get, insights, workspaces.get, workspaces.list): a new published answer is added to this template too

## Directory

- [`scripts/`](../scripts.md)

## Imports

- [`src/views/view-fixtures.ts`](../src/views/view-fixtures.ts.md)
