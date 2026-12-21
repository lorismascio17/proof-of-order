# Case format

Use one statement per line. A case asks which of two events came first. All example measurements are fictional.

```text
seen cam flash 100ms
seen led flash 497ms..503ms
seen led green 649ms
seen cam move 250ms
ask green move
```

Each clock runs at the same rate. Its zero point is unknown and constant within a case. Use different names on either side of a clock reset. Use a shared event name only for the same physical instant.

| Form | Meaning |
| --- | --- |
| `seen C E range` | Time of event E minus the zero point of clock C |
| `gap A B range` | Time of event B minus time of event A |
| `ask A B` | Compute every possible value of B minus A |

Exactly one question, anywhere. Mention both events in measurements. Repeating an event adds evidence about the same instant. Repeating a line has no effect on the answer. Names start with an ASCII letter, then use letters, digits, underscores or hyphens up to 32 characters total. Case matters. Clocks and events have separate namespaces. The clock named `cam` appears as `@cam` in a proof.

A range is one time or two times in ascending order joined with `..`, inclusive, with no spaces. Write each time as an optional sign, one to 24 integer digits, an optional decimal fraction, then a unit. Use a single 0 for an integer part of zero. Units are `s`, `ms`, `us` or `ns`. At most 9, 6, 3 or 0 fractional digits respectively. A range may mix units. All values are integral nanoseconds. No rounding, scientific notation, implied units or infinite endpoints.

A positive answer places A first, a negative answer places B first, and zero means simultaneous on this grid. All constraints must hold, even those outside the query's component. A conflict takes precedence. With no link the answer spans all integers. The evidence says nothing about causality.

## Input boundary

Use UTF-8. One optional initial byte order mark counts towards 65,536 bytes per file. Newlines may be LF, CRLF or CR. A line may have at most 1,024 UTF-16 code units excluding the newline and initial mark. Separate words with spaces or tabs. Everything from the first `#` to the newline is a comment. Unicode is welcome in comments, except control characters, embedded byte order marks, bidirectional formatting marks and Unicode line or paragraph separators. Controls forbidden in ordinary text are also forbidden in comments.

A maximum of 128 distinct nodes including clocks and 512 measurement lines keeps computation bounded. No implicit links, calendar dates, oscillator drift, uncertainty probabilities, or automatic alignment from raw signals. Time windows represent hard constraints supplied by the user. Whether those assumptions fit an instrument is a separate measurement question.
