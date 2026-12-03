# <Case id>: <what the fix does, in one line>

<Who asked, with the source of their word. Who prepared this runbook, when, read-only, on which
commit and build. The evidence files in this folder.>

## What is written, and nothing else

<Each write: the store, the table or action, how many rows, the product writer that makes it, and
the step that runs it. Then: nothing else is written.>

## Setup

```bash
X=<this runbook's folder>
CASE=<case id>
state() { (<open a read-only session the project's way> && psql -X -At -F' | ' -v case=$CASE -f $X/read.sql); }
rec() { local log=$1; shift; { echo "\$ $*"; "$@"; echo "exit=$?"; } 2>&1 | tee "$log"; }
```

<One line per helper: what it opens and what it prints.>

## Preconditions

- A reviewer's PASS names this file's sha256. Else stop.
- `(cd $X && sha256sum read.sql <every other file in this folder, runs/ aside>)` prints this block. Else stop: a file changed after review.

```sha256
<sha256>  read.sql
```

## Steps

### 1. Gate read [read]

```bash
rec $X/runs/1-gate.prod.log state
```

Expect:

```expect from=runs/1-gate.log
<the log's lines, each value that will differ as <name>>
exit=0
```

- Else, <another outcome>: <what to do>.

### 2. <The write> [write]

```bash
rec $X/runs/2-write.prod.log <command>
```

Expect:

```expect from=runs/2-write.log
<the lines of the local-stack run, or of the precedent>
```

Read-back: 3.

- Else, an error or no output: a failure does not prove that nothing was written. Run step 3 (read: 3) and take its Else.

### 3. Read back [read]

```bash
rec $X/runs/3-readback.prod.log state
```

Expect:

```expect from=runs/3-readback.log
<the lines of the local-stack read after the write>
```

- Else, <the write's old value>: the write did not commit (read: 3). <Rerun step 2, or stop.>

## Undo

<How each write is put back: the writer, the command, and the read that shows it. Or why it
stays, and who decides.>

## Safe to rerun after a crash

| Crash during | State left               | Rerun                                                     |
| ------------ | ------------------------ | --------------------------------------------------------- |
| 1            | nothing, a read          | step 1                                                    |
| 2            | <the write, done or not> | <the read that tells which, and what a second run writes> |
| 3            | the write as it landed   | step 3                                                    |

## Known after this

<What stays wrong or changes later, and who owns it.>
