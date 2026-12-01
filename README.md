<h1 align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="./assets/banner-static.svg">
    <img src="./assets/banner.svg" alt="Shellworks" width="740">
  </picture>
</h1>

<p align="center"><strong>Build a Unix shell in C, one behavior at a time.</strong></p>
<p align="center">25 lessons · 75 behavior checks · macOS, Linux, and WSL</p>
<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#run-in-a-terminal">Terminal workflow</a> ·
  <a href="#demo">Watch the demo</a>
</p>

## Quick start

**You’ll need Python 3.9+ and a C compiler.**

1. **Edit the starter.** Unzip the workshop and open `shell.c`, or replace it with your own C source.
2. **Launch the workshop.** On macOS, double-click **Start Shellworks.command**. On macOS, Linux, or WSL, you can also run this from the extracted folder:

   ```sh
   python3 check.py
   ```

3. **Pick a lesson and click Run checks.** Shellworks compiles your code, tests the behavior described in the lesson, and shows compiler errors in the browser. Save your edits and run the checks again as you work through the lesson.

If the browser doesn’t open, use the address printed in your terminal. If the default port is busy, run `python3 check.py --port 8766`. Press **Ctrl+C** to stop the server.

## How the checks work

Each lesson defines the shell behavior it expects. The checker runs your compiled code with your user permissions, gives each case a fresh temporary directory, and uses a pseudo-terminal for interactive cases.

| To use… | Run… |
| --- | --- |
| A different source file | `python3 check.py --source src/main.c` |
| Multiple source files | `python3 check.py --source src/main.c --source src/parse.c` |
| A shell you already compiled | `python3 check.py --exe ./myshell --serve` |

The compiler defaults to `cc`. Use `CC`, `CFLAGS`, and `LDLIBS` to configure the compiler, flags, and libraries.

## Run in a terminal

```sh
python3 check.py --list
python3 check.py --lesson prompt --report shellworks-report.json
```

To bring a terminal result into the hosted workshop, open **Setup → Import check report**. Progress is stored in the current browser and site origin, so the local and hosted workshops track progress separately.

The public topic outline is based on the [CodeCrafters shell course](https://app.codecrafters.io/courses/shell/overview).

## Demo

In the first lesson, adding and flushing the shell prompt takes the C starter from **0 of 3** to **3 of 3** passing checks.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="./assets/demo-poster.png">
    <img src="./assets/demo.gif" width="870" alt="The first Shellworks lesson. Printing and flushing the prompt before reading input makes all three checks pass.">
  </picture>
</p>
