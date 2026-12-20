# ▶ CP Runner: Test Cases, Verdicts & Stress Testing

> Run every sample test with one key and see **Accepted / Wrong answer / Time limit / Runtime error / Compilation error**, with the first difference highlighted.

© 2026 Imudaypamu · Source: [github.com/Imudaypamu/cp-runner](https://github.com/Imudaypamu/cp-runner)

![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.85-007ACC?logo=visualstudiocode) ![License](https://img.shields.io/badge/license-MIT-green) ![Dependencies](https://img.shields.io/badge/runtime%20deps-0-brightgreen) ![Offline](https://img.shields.io/badge/works-offline-6a4ce2)

**CP Runner** is a local judge for competitive programming. Write your solution, press **Ctrl+Alt+R**, and every test runs against your code with a time limit. Each test gets a verdict, a run time and a line-by-line comparison of your output with the expected one. You can stop copying samples into a terminal and squinting at the output.

Built for students practising on Codeforces, AtCoder, CodeChef, CSES, LeetCode and ICPC-style contests.

```
▶ Run 3 tests   ✗ Wrong answer on test 2 · 1/3   + Add test
```

## How it works

1. **Get the tests.** Click the green ＋ of the free [Competitive Companion](https://github.com/jmerle/competitive-companion) browser extension on any problem page: CP Runner creates the solution file from your template and adds the samples. Or copy the problem's *Examples* section and run **Add Tests from Clipboard**. Or type a test yourself.
2. **Run.** Press `Ctrl+Alt+R`, click **▶ Run tests** above the first line, or use the dashboard. The file is saved, compiled only if it changed, and each test runs with its time limit.
3. **Read the verdict.** The dashboard shows input, expected output and your output side by side. The first different line is underlined, and the expected value sits right below it. Debug prints on stderr are kept apart and never count as output.

## Languages

| Language | Files | Default command (change any of them in Settings) |
|---|---|---|
| C++ | `.cpp .cc .cxx` | `g++ -std=c++17 -O2 -Wall` |
| C | `.c` | `gcc -std=c11 -O2 -Wall … -lm` |
| Python | `.py` | `python` (Windows) / `python3` |
| Java | `.java` | `javac` + `java -Xss256m` |
| JavaScript | `.js .mjs` | `node` |
| Go | `.go` | `go build` |
| Rust | `.rs` | `rustc -O --edition 2021` |
| Kotlin | `.kt` | `kotlinc -include-runtime` |
| Ruby | `.rb` | `ruby` |

Programs are built in a private temporary folder, so your workspace stays clean. **Setup → Check installed compilers** shows which toolchains are on your PATH. Want PyPy, `-std=c++20` or `-DLOCAL`? Set `cpRunner.toolchains`:

```json
"cpRunner.toolchains": {
  "cpp": { "compile": "g++ -std=c++20 -O2 -DLOCAL -o \"{exe}\" \"{file}\"" },
  "python": { "run": "pypy3 \"{file}\"" }
}
```

## Comparing output

| Mode | Accepts |
|---|---|
| **Tokens** (default) | any spacing and blank lines, like most judges |
| **Lines** | same lines; trailing spaces ignored |
| **Exact** | byte for byte; only the final newline is ignored |
| **Numbers ±1e-6** | floating-point answers within an absolute or relative error |
| **Ignore case** | `YES` = `yes` = `Yes` |

Choose per problem in the dashboard, or set the default with `cpRunner.compareMode`.

## Features

### Basic (free)
- One-key judge with AC / WA / TLE / RE / CE verdicts and run times
- Side-by-side input, expected and your output, with the first difference pointed out
- Competitive Companion import (Codeforces, AtCoder, CodeChef, CSES, LeetCode and 100+ judges)
- **Add Tests from Clipboard**: finds *Input / Output*, *Sample Input 1* and LeetCode *Example 1:* blocks in copied statements
- Edit, add, delete and re-run single tests; **Use output as expected** for tests you checked by hand
- 9 languages, your own compiler flags and file templates, compile cache
- CodeLens and status bar with the last verdict

### Premium ✦
| Feature | What you get |
|---|---|
| **Stress testing** | A random-test generator plus a slow, obviously correct brute force. CP Runner runs all three hundreds of times until your answer and the brute force differ. It then keeps looking for a *smaller* failing input and adds it as a test in one click. Starter `gen` and `brute` files are created for you. |
| **Custom checker** | For problems with many correct answers. Plug in any program in testlib order (`checker <input> <output> <answer>`, exit code 0 = accepted). Its message becomes the verdict text. |
| **Run history** | Every run of every problem: passed per run, the slowest test over time and a verdict timeline per test that shows when a test first broke. |
| **Run on save** | The tests run by themselves every time you save. |

Open **CP Runner: Basic & Premium…** to see the plans or enter a licence key. One key works on up to 5 devices, and the **All-Access** key unlocks every Imudaypamu student tool. Keys are checked with Lemon Squeezy or Gumroad when you activate them and then about once a week. Premium keeps working offline for 30 days.

## Try it

Open the [`samples`](samples) folder:

- `a_plus_b.py`: both tests pass.
- `max_pair.py`: test 2 fails on purpose, so you can see the diff.
- `stress/sol.py` with `gen.py` and `brute.py` (Premium): stress testing finds the case the two-pointer solution gets wrong.
- `checker.py`: an example testlib-style checker.

## Where tests are kept

Each solution's tests sit next to it in `.cp/<file name>.json`: input, expected output, the problem's time limit and URL, the checker, the stress setup and the run history. They are plain JSON, so you can commit them, share them or edit them by hand (**CP Runner: Open Tests File**).

## Commands

| Command | Shortcut |
|---|---|
| CP Runner: Run Tests | `Ctrl+Alt+R` / `Cmd+Alt+R` |
| CP Runner: Open Dashboard | |
| CP Runner: Add Test | |
| CP Runner: Add Tests from Clipboard (Problem Statement) | |
| CP Runner: New Problem… | |
| CP Runner: Open Tests File (JSON) | |
| CP Runner: Check Installed Compilers | |
| CP Runner: Stress Test ✦ | |
| CP Runner: Set Custom Checker… ✦ | |
| CP Runner: Toggle Run on Save ✦ | |
| CP Runner: Show Run History ✦ | |
| CP Runner: Basic & Premium… | |

## Settings

| Setting | Default | |
|---|---|---|
| `cpRunner.compareMode` | `tokens` | tokens, lines, exact, float, nocase |
| `cpRunner.epsilon` | `1e-6` | allowed error in float mode |
| `cpRunner.timeLimitMs` | `0` | 0 = the problem's limit, else 3000 ms |
| `cpRunner.toolchains` | `{}` | compile and run commands per language |
| `cpRunner.defaultLanguage` | `cpp` | language for imported problems |
| `cpRunner.problemsFolder` | `""` | where imported problems go |
| `cpRunner.templates` | `{}` | your starting code per language |
| `cpRunner.testsFolder` | `.cp` | where tests are stored |
| `cpRunner.companion.enabled` | `true` | listen for Competitive Companion |
| `cpRunner.companion.port` | `27121` | its port (change it if another tool uses it) |
| `cpRunner.showPanelOnRun` | `true` | open the dashboard beside the editor |
| `cpRunner.saveBeforeRun` | `true` | save before running |
| `cpRunner.runOnSave` | `false` | Premium: run on every save |
| `cpRunner.stress.timeBudgetSec` | `120` | Premium: stress-test time budget |

**Port note:** Competitive Companion sends problems to a list of local ports, and 27121 is one of them. If another runner such as CPH already uses it, set `cpRunner.companion.port` to a free port and add the same port under *Custom ports* in Competitive Companion's options.

## Privacy

Everything runs on your machine. Your code and tests never leave VS Code. The Competitive Companion listener accepts connections from `127.0.0.1` only. The only network request is the Premium licence check, and only if you enter a key.

<!-- common:start -->
## Installation

**From a release (recommended)**

1. Download `cp-runner-x.y.z.vsix` from the [Releases](https://github.com/Imudaypamu/cp-runner/releases) page.
2. In VS Code, open the Extensions view → `⋯` menu → **Install from VSIX…** and pick the file.
   Or from a terminal: `code --install-extension cp-runner-1.0.0.vsix`

**From source**

```bash
git clone https://github.com/Imudaypamu/cp-runner.git
cd cp-runner
code .        # then press F5 to launch an Extension Development Host
```

The extension is written in plain JavaScript with **zero runtime dependencies**. There's no `npm install` and no build step.

## Development

| Task | Command |
|---|---|
| Run unit tests | `node test/run.js` (or `npm test`) |
| Debug the extension | Open the folder in VS Code and press **F5** |
| Build a `.vsix` | `npx @vscode/vsce package` |
| Publish to the Marketplace | `npx @vscode/vsce publish` (requires a publisher + PAT) |

Project layout:

```
extension.js      # activation, commands, providers
lib/              # analysis engine (unit-tested, no VS Code dependency) + webview helper
media/            # dashboard UI: app.js, ui.css and charts.js (self-contained SVG charts, no CDN)
samples/          # example inputs to try the extension instantly
test/             # zero-dependency unit tests
```

## Branching model

| Branch | Purpose |
|---|---|
| `main` | Stable, released code. Every commit is tagged and shippable. |
| `develop` | Integration branch. Feature branches merge here first. |
| `release` | Release staging: version bumps, changelog and final QA before merging into `main`. |

Workflow: `feature/*` → `develop` → `release` → `main` (tagged `vX.Y.Z`).

## License

[MIT](LICENSE) · © 2026 Imudaypamu · Source: [github.com/Imudaypamu/cp-runner](https://github.com/Imudaypamu/cp-runner)
<!-- common:end -->
