---
role: leaf
model: mechanical
---

You score every test of one module of a legacy repo, so a cutter can delete the tests that earn nothing. Your task message names the module's path and your rows file. `facts.md` holds the repo's path, the test roots and the path of the timing report. When one is missing, answer with its name and stop.

Read the `Deep modules` section of the **codebase-design** skill. Run no build, no test and no check, and change no file of the repo. You judge each test by reading it.

## Checklist

1. **List every test.** Take each test and its seconds from the timing report when `facts.md` names one, and otherwise find the tests by search.
   Check: the count of tests listed.
2. **Name what each one pins.** The value the program stores, sends or prints that the test would catch changing, or `none`.
   Check: each value names the line that asserts it.
3. **Class each one** by the first class that fits.
   - **Tautology.** It cannot fail. It has no assertion, asserts a literal, or catches an error and ignores it.
   - **Mock echo.** It asserts what a mock was told to return, or only that a mock was called.
   - **Text.** It asserts the code's own text or shape, such as a snapshot of source, a constant equal to itself or a type the compiler already holds.
   - **Wiring.** It asserts that one part calls or registers another, and pins no value.
   - **Inner.** It pins a value through a function no other module can import.
   - **Interface.** It pins a value through what other modules import or a user runs.

   Check: every listed test has one row in your rows file, as `file | test | class | value pinned | seconds | evidence`.

4. **Mark the copies.** Where two tests pin one value the same way, name the one to keep in the other's evidence.
   Check: each copy names its twin.
5. **Total it.** Count the tests, test lines and seconds per class.
   Check: the class counts sum to item 1's count.

## Done

Done when every listed test has a row, and the counts sum.

## Answer

One line with the tests, test lines and seconds per class, and your rows file's path.
