# `src/wave/review-preview.ts`

The running preview around one task review (contracts review-preview, review-ui-checks): when the task's change touches…

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/config.ts`](../base/config.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slots-folder.ts`](../pool/pi-slots-folder.ts.md)
- [`src/task/review-browser.ts`](../task/review-browser.ts.md)

## Imported by

- [`src/wave/review-each.ts`](review-each.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`PreviewState`](#interface-PreviewState) | type | ×1 | ×4 | A user-visible review's preview: ready with its URL and the reviewer's browser values, or why not. | `src/wave/review-preview.ts:41` |
| [`TaskPreviewRequest`](#interface-TaskPreviewRequest) | interface | ×1 | ×1 | The task review a preview runs for. | `src/wave/review-preview.ts:27-38` |
| [`previewInstruction`](#interface-previewInstruction) | function | ×1 | ×1 | The reviewer's instruction line on the preview; none when no preview applies. | `src/wave/review-preview.ts:106-112` |
| [`recordedUiChecks`](#interface-recordedUiChecks) | function | ×1 | ×1 | The UI checks a task review records: the verdict's own without a preview; with one that did not come up, one… | `src/wave/review-preview.ts:119-127` |
| [`withTaskPreview`](#interface-withTaskPreview) | function | ×1 | ×1 | Runs `review` with the task's preview when its change is user-visible (null: no preview applies, today's review), then… | `src/wave/review-preview.ts:89-103` |
| [`isUserVisibleChange`](#interface-isUserVisibleChange) | function | ×0 | ×0 | Whether a changed path matches one of the declared user-visible globs. | `src/wave/review-preview.ts:44-47` |

<a id="interface-PreviewState"></a>

**`PreviewState`** · `src/wave/review-preview.ts:41` · type · ×1 files · ×4 uses

```ts
export type PreviewState
```

A user-visible review's preview: ready with its URL and the reviewer's browser values, or why not.

<a id="interface-TaskPreviewRequest"></a>

**`TaskPreviewRequest`** · `src/wave/review-preview.ts:27-38` · interface · ×1 files · ×1 uses

```ts
export interface TaskPreviewRequest
```

The task review a preview runs for.

<a id="interface-previewInstruction"></a>

**`previewInstruction`** · `src/wave/review-preview.ts:106-112` · function · ×1 files · ×1 uses

```ts
export function previewInstruction(preview: PreviewState | null): string[]
```

The reviewer's instruction line on the preview; none when no preview applies.

<a id="interface-recordedUiChecks"></a>

**`recordedUiChecks`** · `src/wave/review-preview.ts:119-127` · function · ×1 files · ×1 uses

```ts
export function recordedUiChecks(preview: PreviewState | null, uiProves: readonly string[], verdictChecks: readonly UiCheck[]): UiCheck[] | undefined
```

The UI checks a task review records: the verdict's own without a preview; with one that did not come up, one
`not_checked` check per `ui` test (`uiProves`, else one on the change's user-visible behaviour) carrying the
reason; with a ready one whose verdict holds none, one `not_checked` check saying so. Absent: no UI review ran.

<a id="interface-withTaskPreview"></a>

**`withTaskPreview`** · `src/wave/review-preview.ts:89-103` · function · ×1 files · ×1 uses

```ts
export async function withTaskPreview<T>(request: TaskPreviewRequest, deps: { exec: Exec; log: (text: string) => void }, review: (preview: PreviewState | null) => Promise<T>): Promise<T>
```

Runs `review` with the task's preview when its change is user-visible (null: no preview applies, today's review),
then closes the review's browser and stops the preview; a failing close or stop is logged, the verdict stays.

<a id="interface-isUserVisibleChange"></a>

**`isUserVisibleChange`** · `src/wave/review-preview.ts:44-47` · function · ×0 files · ×0 uses

```ts
export function isUserVisibleChange(userVisible: readonly string[], changed: readonly string[]): boolean
```

Whether a changed path matches one of the declared user-visible globs.
