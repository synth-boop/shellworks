# Shellworks

Shellworks is a dark-mode Unix shell workshop for C on macOS, Linux, or WSL. It includes 25 lessons and 75 behavior checks. The lessons and checks define the Shellworks contract and use the compiled shell you provide.

## Demo

Watch the first lesson go from the C starter to three passing checks by printing and flushing the prompt before reading input.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="./assets/demo-poster.png">
  <img src="./assets/demo.gif" width="870" alt="Shellworks demo. The starter passes zero of three prompt checks. Printing and flushing the prompt before reading input makes all three checks pass.">
</picture>

## Start here

1. Unzip the download. Edit the included `shell.c` or replace it with your own C source.
2. On Mac, double-click **Start Shellworks.command**. On macOS, Linux, or WSL, you can also enter `python3 check.py` in the extracted folder.
3. Pick a lesson and click **Run checks**. After you edit the code, click it again. The checker automatically compiles your source and shows compiler output when needed.

The terminal prints the address if the browser does not open. Use `--port 8766` if the default port is busy. Python 3.9+ and a C compiler are required. Ctrl+C stops the local server.

Use `python3 check.py --source src/main.c` for another source path. Repeat `--source` for multiple C files. The compiler defaults to `cc`. Set `CC`, `CFLAGS`, and `LDLIBS` for other compilers, flags, or libraries. To use your own build, run `python3 check.py --exe ./myshell --serve`.

The checker runs the compiled code on your computer with your user permissions. It gives each case a temporary working directory and uses a pseudo-terminal for interactive checks.

## Run in a terminal

```sh
python3 check.py --list
python3 check.py --lesson prompt --report shellworks-report.json
```

Open **Setup → Import check report** to bring a terminal result into the hosted workshop. Reports and completions are stored in the current browser and site origin. The local and hosted versions have separate progress.

Source for the public topic outline: https://app.codecrafters.io/courses/shell/overview
