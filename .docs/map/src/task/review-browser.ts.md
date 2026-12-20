# `src/task/review-browser.ts`

The reviewer's browser on the running preview: the values a review with a ready preview gets, the one agent-browser…

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/pi/agent-values.ts`](../pi/agent-values.ts.md)
- [`src/wave/review-preview.ts`](../wave/review-preview.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`REVIEW_BROWSER_SESSION_VALUE`](#interface-REVIEW_BROWSER_SESSION_VALUE) | constant | ×2 | ×2 |  | `src/task/review-browser.ts:18` |
| [`REVIEW_PREVIEW_URL_VALUE`](#interface-REVIEW_PREVIEW_URL_VALUE) | constant | ×2 | ×2 |  | `src/task/review-browser.ts:17` |
| [`REVIEW_SCREENSHOTS_VALUE`](#interface-REVIEW_SCREENSHOTS_VALUE) | constant | ×2 | ×2 |  | `src/task/review-browser.ts:19` |
| [`BROWSER_COMMANDS`](#interface-BROWSER_COMMANDS) | constant | ×1 | ×2 |  | `src/task/review-browser.ts:51` |
| [`closeReviewBrowser`](#interface-closeReviewBrowser) | function | ×1 | ×1 | Closes the browser of `session`; agent-browser exits 0 also when none runs. | `src/task/review-browser.ts:139-142` |
| [`runReviewBrowser`](#interface-runReviewBrowser) | function | ×1 | ×1 | Runs one reviewer browser call on the preview; refused before agent-browser runs when it would leave it. | `src/task/review-browser.ts:95-136` |
| [`BROWSER_COMMAND_OPTIONS`](#interface-BROWSER_COMMAND_OPTIONS) | constant | ×0 | ×0 | Every command the reviewer may run, with the options it may take. | `src/task/review-browser.ts:26-49` |
| [`BrowserCall`](#interface-BrowserCall) | interface | ×0 | ×0 |  | `src/task/review-browser.ts:53-56` |
| [`BrowserCommand`](#interface-BrowserCommand) | type | ×0 | ×0 |  | `src/task/review-browser.ts:50` |
| [`ReviewValue`](#interface-ReviewValue) | type | ×0 | ×0 | Reads one agent value of the current review. | `src/task/review-browser.ts:59` |

<a id="interface-REVIEW_BROWSER_SESSION_VALUE"></a>

**`REVIEW_BROWSER_SESSION_VALUE`** · `src/task/review-browser.ts:18` · constant · ×2 files · ×2 uses

```ts
export const REVIEW_BROWSER_SESSION_VALUE
```

<a id="interface-REVIEW_PREVIEW_URL_VALUE"></a>

**`REVIEW_PREVIEW_URL_VALUE`** · `src/task/review-browser.ts:17` · constant · ×2 files · ×2 uses

```ts
export const REVIEW_PREVIEW_URL_VALUE
```

<a id="interface-REVIEW_SCREENSHOTS_VALUE"></a>

**`REVIEW_SCREENSHOTS_VALUE`** · `src/task/review-browser.ts:19` · constant · ×2 files · ×2 uses

```ts
export const REVIEW_SCREENSHOTS_VALUE
```

<a id="interface-BROWSER_COMMANDS"></a>

**`BROWSER_COMMANDS`** · `src/task/review-browser.ts:51` · constant · ×1 files · ×2 uses

```ts
export const BROWSER_COMMANDS
```

<a id="interface-closeReviewBrowser"></a>

**`closeReviewBrowser`** · `src/task/review-browser.ts:139-142` · function · ×1 files · ×1 uses

```ts
export async function closeReviewBrowser(exec: Exec, session: string): Promise<void>
```

Closes the browser of `session`; agent-browser exits 0 also when none runs.

<a id="interface-runReviewBrowser"></a>

**`runReviewBrowser`** · `src/task/review-browser.ts:95-136` · function · ×1 files · ×1 uses

```ts
export async function runReviewBrowser(call: BrowserCall, value: ReviewValue, exec: Exec, cwd: string): Promise<{ text: string; isError: boolean }>
```

Runs one reviewer browser call on the preview; refused before agent-browser runs when it would leave it.

<a id="interface-BROWSER_COMMAND_OPTIONS"></a>

**`BROWSER_COMMAND_OPTIONS`** · `src/task/review-browser.ts:26-49` · constant · ×0 files · ×0 uses

```ts
export const BROWSER_COMMAND_OPTIONS
```

Every command the reviewer may run, with the options it may take.

<a id="interface-BrowserCall"></a>

**`BrowserCall`** · `src/task/review-browser.ts:53-56` · interface · ×0 files · ×0 uses

```ts
export interface BrowserCall
```

<a id="interface-BrowserCommand"></a>

**`BrowserCommand`** · `src/task/review-browser.ts:50` · type · ×0 files · ×0 uses

```ts
export type BrowserCommand
```

<a id="interface-ReviewValue"></a>

**`ReviewValue`** · `src/task/review-browser.ts:59` · type · ×0 files · ×0 uses

```ts
export type ReviewValue
```

Reads one agent value of the current review.
