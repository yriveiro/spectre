# Blood best practices

Blood is a pre-alpha language: syntax and the standard library change between
toolchain releases, with no backward-compatibility promise before 1.0. The
installed `blood` command is the source of truth, not memory or a tutorial.

Blood's repository ships its own agent skill with the full language map:
`skills/blood/SKILL.md` beside `references/language.md`, `references/traps.md`,
and `references/errors.md`. Read that skill at the tag that matches the
project's toolchain before editing `.blood` code for the first time.

## Start

1. Read the project pin
2. Name the services
3. Write the change
4. Run the inner loop
5. Close with the gates

## Phase A: Read the project pin

Read `workspace.blood` when it exists, else `package.blood`. Its `toolchain: "X.Y.Z"`
field pins the compiler. `blood` switches to that version before it loads the
project and downloads it when missing. Run `blood --version` and confirm it
matches the pin. Do not assume newer syntax than the pin accepts.

## Phase B: Name the services

A function lists what it uses after `needs`, such as `std.sys.Fs`, `std.sys.Clock`,
or `std.sys.Env`. Tests replace those services with `provide { ... } { ... }`
instead of mocking modules. When a change adds a file-system, clock, or process
call, add the service to the function signature first.

## Phase C: Write the change

Keep one statement per line. Blood accepts `//` and `///` comments only and
refuses block comments. Match the file's spelling for `pub`, `priv`, `mut`,
`move`, and derive attributes instead of carrying syntax from another release.
When you need the exact signature of a standard-library function, ask the
toolchain:

```sh
blood map --sig 'std.text.*'
blood show --docs std.text.join
blood guide packages
```

## Phase D: Run the inner loop

Run `blood test` after each edit. It skips tests whose results cannot have
changed. A bare name that selects more than 500 tests, or widens past 500, needs
`--all-reaching` or `BLOOD_TEST_ALL_REACHING=1`. Exit code 2 means zero tests
matched, which is not a pass. `blood run FILE.blood` runs a program.

## Phase E: Close with the gates

Run `blood check` and `blood lint` once before you report done. Add `blood build`
for a binary. Do not claim Blood code works from a read or a partial test run.
Do not put Blood's crypto or TLS packages in production code. The project marks
them unaudited and pre-1.0.
