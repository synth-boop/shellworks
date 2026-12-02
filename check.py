#!/usr/bin/env python3
"""Shellworks behavior checks for a locally compiled POSIX shell."""

import argparse
from contextlib import contextmanager
import errno
from functools import partial
import json
import os
from pathlib import Path
import pty
import re
import select
import shlex
import signal
import subprocess
import sys
import tempfile
import threading
import time
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

FORMAT = "shellworks/v1"
PROMPT = "$ "
OUTPUT_LIMIT = 256 * 1024
CASES = {}


def expect(condition, message, actual=""):
    if not condition:
        raise AssertionError(message + ("\nObserved: " + repr(actual[-1600:]) if actual else "\nObserved: (empty)"))


def includes(text, *parts):
    for part in parts:
        expect(part in text, "Expected to see " + repr(part), text)


def stop(proc):
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    proc.wait(timeout=2)


class Terminal:
    def __init__(self, proc, reader, writer):
        self.proc = proc
        self.reader = reader
        self.writer = writer
        self.buffer = b""

    def send(self, text):
        if isinstance(self.writer, int):
            os.write(self.writer, text.encode())
        else:
            self.writer.write(text.encode())
            self.writer.flush()

    def read_until(self, text, timeout=2.5, *, message=None):
        needle = text.encode()
        deadline = time.monotonic() + timeout
        while needle not in self.buffer:
            remaining = max(0, deadline - time.monotonic())
            if not select.select([self.reader], [], [], remaining)[0]:
                break
            try:
                chunk = os.read(self.reader, 4096)
            except OSError:
                break  # A closed PTY yields EIO on some systems.
            if not chunk:
                break
            self.buffer += chunk
            if len(self.buffer) > OUTPUT_LIMIT:
                raise AssertionError("Terminal output exceeded 256 KiB.")
        seen = self.buffer.decode(errors="replace").replace("\r\n", "\n")
        expect(needle in self.buffer, message or "Expected terminal text " + repr(text), seen)
        end = self.buffer.index(needle) + len(needle)
        result, self.buffer = self.buffer[:end], self.buffer[end:]
        return result.decode(errors="replace").replace("\r\n", "\n")

    def pending_output(self, timeout=0.15):
        if self.buffer:
            return self.buffer[:64].decode(errors="replace")
        if not select.select([self.reader], [], [], timeout)[0]:
            return ""
        try:
            self.buffer = os.read(self.reader, 64)
        except OSError as exc:
            if exc.errno != errno.EIO:
                raise
            # Some systems signal a closed PTY with EIO instead of an empty read.
        return self.buffer.decode(errors="replace")

    def command(self, line):
        self.send(line + "\n")
        return self.read_until(PROMPT)

    def output_line(self, line):
        # A submitted line is echoed by the terminal. Require a separate exact line.
        output = self.read_until("\r\n" + line + "\r\n")
        expect(output.endswith("\n" + line + "\n"), "Expected a separate output line " + repr(line), output)
        return output

    def exit(self, code=0):
        self.send("exit\n")
        observed = self.proc.wait(timeout=2.5)
        expect(observed == code, "Expected exit status " + str(code), str(observed))


def clean_stdout(text):
    return re.sub(r"(?m)^(?:\$ )+", "", text)


class Workshop:
    def __init__(self, argv, root):
        self.argv = argv
        self.root = Path(root).resolve()
        self.home = self.root / "home"
        self.home.mkdir()
        self.env = {key: val for key, val in os.environ.items() if key not in
                    {"HISTFILE", "BASH_ENV", "ENV", "ZDOTDIR", "INPUTRC", "CDPATH", "BASHOPTS", "SHELLOPTS", "PROMPT_COMMAND"}}
        self.env.update(HOME=str(self.home), TERM="dumb", LC_ALL="C", INPUTRC="/dev/null",
                        PS1=PROMPT, PATH="/usr/bin:/bin:/usr/sbin:/sbin")

    def file(self, name, text, mode=0o644):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        path.chmod(mode)
        return path

    def script(self, name, script):
        return self.file(name, "#!/bin/sh\n" + script + "\n", 0o755)

    def path(self, *names):
        self.env["PATH"] = os.pathsep.join([*(str(self.root / name) for name in names), self.env["PATH"]])

    def batch(self, commands, code=0):
        # Write to temporary files so output stays bounded in memory.
        with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
            proc = subprocess.Popen(self.argv, cwd=self.root, env=self.env, stdin=subprocess.PIPE,
                                    stdout=out, stderr=err, start_new_session=True)
            try:
                proc.communicate(commands.encode(), timeout=4)
                for stream in (out, err):
                    expect(stream.tell() <= OUTPUT_LIMIT, "Output exceeded 256 KiB.")
                    stream.seek(0)
                stdout = out.read().decode(errors="replace")
                stderr = err.read().decode(errors="replace")
                expect(proc.returncode == code, "Expected exit status " + str(code),
                       "status " + str(proc.returncode) + "\nstdout: " + stdout + "\nstderr: " + stderr)
                return stdout, stderr
            finally:
                stop(proc)

    def output(self, commands, expected, code=0):
        stdout, stderr = self.batch(commands, code)
        actual = clean_stdout(stdout)
        expect(actual == expected, "Expected stdout " + repr(expected), actual or stderr)

    @contextmanager
    def terminal(self, tty=True, *, stdout_only=False):
        if tty:
            master, slave = pty.openpty()
            try:
                proc = subprocess.Popen(self.argv, cwd=self.root, env=self.env, stdin=slave,
                                        stdout=slave, stderr=slave, start_new_session=True)
            except BaseException:
                os.close(master)
                raise
            finally:
                os.close(slave)
            reader = writer = master
        else:
            proc = subprocess.Popen(self.argv, cwd=self.root, env=self.env, stdin=subprocess.PIPE,
                                    stdout=subprocess.PIPE,
                                    stderr=subprocess.DEVNULL if stdout_only else subprocess.STDOUT,
                                    start_new_session=True)
            reader, writer = proc.stdout.fileno(), proc.stdin
        try:
            yield Terminal(proc, reader, writer)
        finally:
            stop(proc)
            if tty:
                os.close(master)
            else:
                proc.stdin.close()
                proc.stdout.close()


def case(lesson, title):
    def register(function):
        CASES.setdefault(lesson, []).append((title, function))
        return function
    return register


def output(lesson, title, commands, expected, code=0):
    case(lesson, title)(lambda w: w.output(commands, expected, code))


@case("prompt", "Exact prompt bytes")
def prompt_exact(w):
    with w.terminal(tty=False, stdout_only=True) as t:
        actual = t.read_until(PROMPT, message="Print '$ ' to standard output and flush it before reading input.")
        expect(actual == PROMPT, "Start standard output with exactly '$ '.", actual)
        following = t.pending_output()
        expect(not following, "Print '$ ' once, with no newline or extra text, then read from stdin.", following)


@case("prompt", "Prompt before input on a terminal")
def prompt_live(w):
    with w.terminal() as t:
        t.read_until(PROMPT, message="The prompt must be visible on a terminal before any input is sent.")
        following = t.pending_output()
        expect(not following, "Wait for input after the prompt. Call fgets() or getline() before printing it again.", following)
        expect(t.proc.poll() is None, "Keep the shell running while waiting for input.")


@case("prompt", "Accept a line and exit at EOF")
def prompt_reads(w):
    with w.terminal(tty=False) as t:
        t.read_until(PROMPT, message="Print and flush the prompt before trying to read a line.")
        following = t.pending_output()
        expect(not following, "Read from stdin after the prompt before producing more output.", following)
        expect(t.proc.poll() is None, "Keep stdin open long enough to accept a line.")
        try:
            os.write(t.writer.fileno(), b"shellworks probe\n")
        except BrokenPipeError as exc:
            raise AssertionError("The shell closed stdin before it could accept a line.") from exc
        t.writer.close()
        try:
            code = t.proc.wait(timeout=2)
        except subprocess.TimeoutExpired as exc:
            raise AssertionError(
                "The shell did not stop after stdin closed. "
                "Check for NULL from fgets() or -1 from getline(), then exit at EOF."
            ) from exc
        expect(code == 0, "Return exit status 0 when stdin reaches EOF after a line.", str(code))


def unknown(lesson, title, commands, expected, prompts=0):
    @case(lesson, title)
    def check(w):
        stdout, stderr = w.batch(commands)
        actual = clean_stdout(stdout)
        diagnostics = [line for line in (actual + stderr).splitlines() if line]
        expect(diagnostics == expected, "Expected diagnostic lines " + repr(expected), actual + stderr)
        if prompts:
            expect(stdout.count(PROMPT) == prompts, "Expected " + str(prompts) + " prompts", stdout)


unknown("input", "Unknown command includes its name", "mistbank\n", ["mistbank: command not found"])
unknown("input", "Strip the input newline", "quartzbay", ["quartzbay: command not found"])
unknown("input", "Blank line is quiet", "\n", [])
unknown("repl", "Two commands, one process", "mistbank\nquartzbay\n", ["mistbank: command not found", "quartzbay: command not found"])
unknown("repl", "Prompt after each command", "mistbank\n", ["mistbank: command not found"], 2)
unknown("repl", "Clean EOF", "", [], 1)

output("exit", "Bare exit returns zero", "exit\n", "")
output("exit", "Numeric exit status", "exit 7\n", "", 7)
output("exit", "Commands after exit do not run", "exit 3\nmistbank\n", "", 3)

output("builtins", "Echo spacing and arguments", "echo creek stone\n", "creek stone\n")
output("builtins", "Builtin registry", "type echo\ntype exit\ntype type\n", "echo is a shell builtin\nexit is a shell builtin\ntype is a shell builtin\n")


@case("builtins", "Type reports a missing command")
def builtin_missing(w):
    stdout, stderr = w.batch("type mistbank\n")
    expect(clean_stdout(stdout) + stderr == "mistbank: not found\n",
           "Expected a single type diagnostic for mistbank", stdout + stderr)


@case("lookup", "Search PATH from left to right")
def lookup_first(w):
    first = w.script("a/sw-probe", "echo first")
    w.script("b/sw-probe", "echo second")
    w.path("missing", "a", "b")
    w.output("type sw-probe\n", "sw-probe is " + str(first) + "\n")


@case("lookup", "Skip a non-executable candidate")
def lookup_skip(w):
    w.file("a/sw-probe", "no execute bit")
    second = w.script("b/sw-probe", "echo second")
    w.path("a", "b")
    w.output("type sw-probe\n", "sw-probe is " + str(second) + "\n")


@case("lookup", "Builtin takes precedence")
def lookup_builtin(w):
    w.script("a/echo", "echo should not run")
    w.path("a")
    w.output("type echo\n", "echo is a shell builtin\n")


@case("exec", "Run a fixture from PATH")
def exec_path(w):
    w.script("bin/sw-probe", "printf 'found\\n'")
    w.path("bin")
    w.output("sw-probe\n", "found\n")


@case("exec", "Preserve argv order")
def exec_arguments(w):
    w.script("bin/sw-probe", """printf '<%s>\\n' "$@" """)
    w.path("bin")
    w.output("sw-probe red green blue\n", "<red>\n<green>\n<blue>\n")


@case("exec", "Wait before printing the next prompt")
def exec_wait(w):
    w.script("bin/sw-probe", "sleep 0.15; printf 'child finished\\n'")
    w.path("bin")
    with w.terminal(tty=False) as t:
        t.read_until(PROMPT)
        actual = t.command("sw-probe")
        expect(actual == "child finished\n" + PROMPT, "Expected child output before the next prompt", actual)


@case("navigation", "Pwd and absolute navigation")
def nav_absolute(w):
    w.file("grove/marker", "")
    w.output("pwd\ncd " + str(w.root / "grove") + "\npwd\n",
             str(w.root) + "\n" + str(w.root / "grove") + "\n")


@case("navigation", "Relative navigation and home")
def nav_home(w):
    w.file("grove/marker", "")
    w.output("cd grove\npwd\ncd ~\npwd\ncd ..\ncd\npwd\n",
             str(w.root / "grove") + "\n" + (str(w.home) + "\n") * 2)


@case("navigation", "Failed cd preserves the directory")
def nav_failed(w):
    stdout, stderr = w.batch("cd no-such-grove\npwd\n")
    includes(clean_stdout(stdout), str(w.root) + "\n")
    includes(stdout + stderr, "no-such-grove")


output("quotes", "Preserve spaces, empty words, and joined fragments",
       """printf '<%s>\\n' 'a  b' "" c\\ d pine"cone"'s'\n""",
       "<a  b>\n<>\n<c d>\n<pinecones>\n")
output("quotes", "Single and double quote escape rules",
       r"""printf '<%s>\n' 'a\b' "a\q" "a\"b" "a\\b" a\|b""" + "\n",
       "<a\\b>\n<a\\q>\n<a\"b>\n<a\\b>\n<a|b>\n")


@case("quotes", "Run a quoted executable path")
def quotes_exec(w):
    w.script("my probe", "printf 'quoted executable\\n'")
    w.output("'./my probe'\n", "quoted executable\n")


@case("redirect", "Create and truncate output")
def redirect_truncate(w):
    file = w.file("notes", "old stuff\nstale line\n")
    w.output("echo fresh > notes\n", "")
    check_file(file, "fresh\n")


def check_file(path, expected):
    expect(path.is_file(), "Expected file " + path.name)
    actual = path.read_text(errors="replace")
    expect(actual == expected, "Expected " + path.name + " to contain " + repr(expected), actual)


@case("redirect", "Attached stdout redirect")
def redirect_attached(w):
    w.output("echo fresh 1>notes\n", "")
    check_file(w.root / "notes", "fresh\n")


@case("redirect", "Restore stdout and redirect an external command")
def redirect_restore(w):
    w.output("echo hidden > notes\nprintf '%s\\n' external > external.txt\necho back\n", "back\n")
    check_file(w.root / "notes", "hidden\n")
    check_file(w.root / "external.txt", "external\n")


@case("append", "Append stdout using both spellings")
def append_stdout(w):
    file = w.file("notes", "seed\n")
    w.output("echo alpha >> notes\necho beta 1>> notes\n", "")
    check_file(file, "seed\nalpha\nbeta\n")


@case("append", "Redirect and append stderr only")
def append_stderr(w):
    w.file("errors", "stale\n")
    w.script("probe", "printf 'out\\n'; printf 'err\\n' >&2")
    w.output("./probe 2> errors\n./probe 2>> errors\n", "out\nout\n")
    check_file(w.root / "errors", "err\nerr\n")


output("append", "Quoted operators stay literal", "echo '>>' \"2>\"\n", ">> 2>\n")
output("pipe", "External pipeline", "printf 'river\\n' | tr a-z A-Z\n", "RIVER\n")
output("pipe", "Builtin pipeline", "echo river | tr a-z A-Z\n", "RIVER\n")
@case("pipe", "Transfer more than a pipe buffer")
def pipe_large(w):
    w.file("payload", "a" * 262144)
    w.script("count", "wc -c | tr -d ' '")
    w.output("cat payload | ./count\n", "262144\n")


output("pipeline", "Four external stages",
       "printf 'cassia\\nmaple\\n' | grep maple | tr a-z A-Z | cut -c 1-3\n", "MAP\n")
output("pipeline", "Builtin starts a chain", "echo river | tr a-z A-Z | cut -c 1-3\n", "RIV\n")


@case("pipeline", "Redirect the last stage")
def pipeline_file(w):
    w.output("echo river | tr a-z A-Z | cut -c 1-3 > result\n", "")
    check_file(w.root / "result", "RIV\n")


@case("background", "Return without waiting for sleep")
def background_prompt(w):
    with w.terminal(tty=False) as t:
        t.read_until(PROMPT)
        t.send("sleep 3 &\n")
        t.read_until(PROMPT, timeout=1.25)


@case("background", "List distinct running jobs")
def background_table(w):
    stdout, _ = w.batch("sleep 3 &\nsleep 4 &\njobs\nexit\n")
    includes(stdout, "[1] Running sleep 3", "[2] Running sleep 4")


@case("background", "Background output remains visible")
def background_output(w):
    w.script("probe", "sleep 0.2; printf 'background says hi\\n'")
    with w.terminal(tty=False) as t:
        t.read_until(PROMPT)
        t.command("./probe &")
        t.read_until("background says hi\n")


@case("reap", "Remove a finished job")
def reap_finished(w):
    stdout, _ = w.batch("sleep 0.1 &\nsleep 0.4\njobs\nexit\n")
    expect("Running" not in stdout, "Expected no running jobs after the child exited", stdout)


@case("reap", "Leave a running sibling in the list")
def reap_sibling(w):
    stdout, _ = w.batch("sleep 0.1 &\nsleep 3 &\nsleep 0.4\njobs\nexit\n")
    includes(stdout, "[2] Running sleep 3")
    expect("Running sleep 0.1" not in stdout, "Expected finished job to be removed", stdout)


@case("reap", "Reuse the first identifier")
def reap_reuse(w):
    stdout, _ = w.batch("sleep 0.1 &\nsleep 0.4\nsleep 3 &\njobs\nexit\n")
    includes(stdout, "[1] Running sleep 3")


output("variables", "Store and inspect two names",
       "declare WOOD=cedar\ndeclare BOX=side=top\ndeclare -p WOOD\ndeclare -p BOX\n",
       'declare -- WOOD="cedar"\ndeclare -- BOX="side=top"\n')


@case("variables", "Report a missing name")
def variable_missing(w):
    stdout, stderr = w.batch("declare -p SW_MISSING\n")
    includes(stdout + stderr, "SW_MISSING", "not found")


@case("variables", "Reject an invalid identifier")
def variable_invalid(w):
    stdout, stderr = w.batch("declare 7WOOD=oak\ndeclare -p 7WOOD\n")
    expect('declare -- 7WOOD=' not in stdout + stderr, "Expected invalid name to be rejected", stdout + stderr)
    includes(stdout + stderr, "7WOOD")


@case("expansion", "Read local and environment values")
def expand_names(w):
    w.env["SW_ENV"] = "linen"
    w.output("declare WOOD=cedar\necho $WOOD ${SW_ENV}-wrap\n", "cedar linen-wrap\n")


output("expansion", "Respect the quote mode",
       "declare WOOD=cedar\necho '$WOOD' \"$WOOD\"\n", "$WOOD cedar\n")
output("expansion", "Keep a quoted empty argument",
       """printf '<%s>\\n' "before" "$SW_ABSENT_1842" "after"\n""", "<before>\n<>\n<after>\n")


def type_line(t, keys, expected):
    t.send(keys + "\n")
    t.output_line(expected)
    t.read_until(PROMPT)


@case("complete", "Complete a builtin")
def complete_builtin(w):
    with w.terminal() as t:
        t.read_until(PROMPT)
        type_line(t, "ec\ttidepool", "tidepool")


@case("complete", "Complete an executable from PATH")
def complete_path(w):
    w.script("bin/sw-probelight", "printf 'external %s\\n' \"$1\"")
    w.path("bin")
    with w.terminal() as t:
        t.read_until(PROMPT)
        type_line(t, "sw-pr\tamber", "external amber")


@case("complete", "Ambiguity and unmatched input")
def complete_many(w):
    for name in ("sw-river", "sw-rivet", "sw-riveoak"):
        w.script("bin/" + name, "printf 'oak selected\\n'")
    w.path("bin")
    with w.terminal() as t:
        t.read_until(PROMPT)
        t.send("sw-r\t\t\t")
        t.read_until("sw-river")
        t.read_until("sw-rivet")
        type_line(t, "oak", "oak selected")
        t.send("sw-z\t\n")
        t.read_until("sw-z: command not found")


@case("files", "Complete a file")
def files_plain(w):
    w.file("journal.txt", "field notes\n")
    with w.terminal() as t:
        t.read_until(PROMPT)
        type_line(t, "cat jour\t", "field notes")


@case("files", "Complete a directory then a nested file")
def files_nested(w):
    w.file("journal/entry.txt", "nested notes\n")
    with w.terminal() as t:
        t.read_until(PROMPT)
        type_line(t, "cat jour\tent\t", "nested notes")


@case("files", "Complete a later argument and a common prefix")
def files_multi(w):
    w.file("first", "first line\n")
    w.file("notes-ash", "second line\n")
    w.file("notes-elm", "other line\n")
    with w.terminal() as t:
        t.read_until(PROMPT)
        t.send("cat first no\tash\n")
        t.output_line("first line")
        t.read_until("second line\r\n")
        t.read_until(PROMPT)


@case("custom", "Register, inspect, and remove a provider")
def custom_lifecycle(w):
    w.script("bin/regions", "printf 'north\\n'")
    w.path("bin")
    stdout, stderr = w.batch("complete -C regions deploy\ncomplete -p deploy\ncomplete -r deploy\ncomplete -p deploy\n")
    text = clean_stdout(stdout)
    expect(re.search(r"(?m)^complete -C ['\"]?regions['\"]? deploy$", text) is not None,
           "Expected the registered specification for deploy", text + stderr)
    expect(len(re.findall(r"(?m)^complete -C ", text)) == 1,
           "Expected no specification after removal", text + stderr)


@case("custom", "Provider receives arguments and cursor context")
def custom_context(w):
    w.script("bin/deploy", """printf 'deployment <%s> <%s>\\n' "$1" "$2" """)
    w.script("bin/regions", '''[ "$1|$2|$3|$COMP_LINE|$COMP_POINT" = "deploy|no|west|deploy west no|14" ] &&
printf 'north\\n' ''')
    w.path("bin")
    with w.terminal() as t:
        t.read_until(PROMPT)
        t.command("complete -C regions deploy")
        type_line(t, "deploy west no\t", "deployment <west> <north>")


@case("custom", "Common prefix and no matches")
def custom_matches(w):
    w.script("bin/deploy", """printf 'picked <%s>\\n' "$1" """)
    w.script("bin/regions", '''case "$2" in no) printf 'north\\nnorthwest\\n' ;; esac''')
    w.path("bin")
    with w.terminal() as t:
        t.read_until(PROMPT)
        t.command("complete -C regions deploy")
        type_line(t, "deploy no\twest", "picked <northwest>")
        type_line(t, "deploy zz\t", "picked <zz>")


def history_entries(text):
    return re.findall(r"(?m)^[ \t]*(\d+)[ \t]+(.+)$", clean_stdout(text))


def check_history(text, expected):
    actual = history_entries(text)
    expect(actual == expected, "Expected numbered commands " + repr(expected), text)


@case("history", "List raw entries and the invocation")
def history_all(w):
    stdout, _ = w.batch("echo   pine\nhistory\n")
    check_history(stdout, [("1", "echo   pine"), ("2", "history")])


@case("history", "Limit the list")
def history_limit(w):
    stdout, _ = w.batch("echo cedar\necho pine\nhistory 1\n")
    check_history(stdout, [("3", "history 1")])


@case("history", "Retain sequence numbers")
def history_numbers(w):
    stdout, _ = w.batch("echo cedar\necho pine\nhistory 2\n")
    check_history(stdout, [("2", "echo pine"), ("3", "history 2")])


@case("recall", "Up recalls and executes the newest command")
def recall_up(w):
    with w.terminal() as t:
        t.read_until(PROMPT)
        type_line(t, "echo amber", "amber")
        type_line(t, "\x1b[A", "amber")


@case("recall", "Down moves toward newer entries")
def recall_down(w):
    with w.terminal() as t:
        t.read_until(PROMPT)
        type_line(t, "echo amber", "amber")
        type_line(t, "echo spruce", "spruce")
        type_line(t, "\x1b[A\x1b[A\x1b[B", "spruce")


@case("recall", "Down restores the draft")
def recall_draft(w):
    with w.terminal() as t:
        t.read_until(PROMPT)
        type_line(t, "echo amber", "amber")
        type_line(t, "echo unfinished\x1b[A\x1b[B", "unfinished")


@case("history-file", "Read a saved line")
def history_read(w):
    w.file("old", "echo from file\n")
    stdout, _ = w.batch("history -r old\nhistory\n")
    expect(any(line == "echo from file" for _, line in history_entries(stdout)),
           "Expected the imported command in history", stdout)


@case("history-file", "Write a history file")
def history_write(w):
    w.file("saved", "obsolete\n")
    w.batch("echo spring\nhistory -w saved\n")
    saved = (w.root / "saved").read_text()
    expect("echo spring" in saved.splitlines() and "obsolete" not in saved.splitlines(),
           "Expected a rewritten history file containing the new command", saved)


@case("history-file", "Append twice without duplicates")
def history_append(w):
    w.file("saved", "echo kept\n")
    w.batch("echo first\nhistory -a saved\necho second\nhistory -a saved\n")
    saved = (w.root / "saved").read_text()
    selected = [line for line in saved.splitlines() if not line.startswith("history ")]
    expect(selected == ["echo kept", "echo first", "echo second"], "Expected existing and new lines once each", saved)


@case("persist", "Read HISTFILE on startup")
def persist_read(w):
    w.env["HISTFILE"] = str(w.file("hist", "echo imported\n"))
    stdout, _ = w.batch("history\nexit\n")
    expect(any(line == "echo imported" for _, line in history_entries(stdout)),
           "Expected the imported command at startup", stdout)


@case("persist", "Save newly entered commands at exit")
def persist_save(w):
    path = w.file("hist", "")
    w.env["HISTFILE"] = str(path)
    w.batch("echo new-session-line\nexit\n")
    actual = path.read_text()
    expect("echo new-session-line" in actual.splitlines(), "Expected the new command in HISTFILE", actual)


@case("persist", "Preserve entries appended by another process")
def persist_merge(w):
    path = w.file("hist", "echo imported\n")
    w.env["HISTFILE"] = str(path)
    with w.terminal(tty=False) as t:
        t.read_until(PROMPT)
        t.command("echo current")
        with path.open("a") as file:
            file.write("echo other-session\n")
        t.exit()
    actual = path.read_text()
    selected = [line for line in actual.splitlines() if line.startswith("echo ")]
    expect(selected == ["echo imported", "echo other-session", "echo current"],
           "Expected imported, concurrent, and new commands once each", actual)


def recover(w, malformed):
    stdout, stderr = w.batch(malformed + "\necho recovered\n")
    clean = clean_stdout(stdout)
    expect(clean.splitlines()[-1:] == ["recovered"], "Expected the next command to run", clean + stderr)
    diagnostics = clean.removesuffix("recovered\n") + stderr
    expect(re.search(r"error|unclosed|unterminated|unexpected|missing|invalid|unmatched|syntax",
                     diagnostics, re.IGNORECASE) is not None, "Expected a syntax diagnostic", diagnostics)


@case("robust", "Recover from an unfinished quote")
def robust_quote(w):
    recover(w, "echo 'unterminated")


@case("robust", "Recover from a missing redirect target")
def robust_redirect(w):
    recover(w, "echo unfinished >")


@case("robust", "Combine quoting, expansion, pipes and redirection")
def robust_integrated(w):
    w.output('declare TREE=cedar\necho "$TREE|oak" | tr a-z A-Z > result\ncat result\n', "CEDAR|OAK\n")


def run_lesson(lesson, argv):
    results = []
    for name, run in CASES[lesson]:
        try:
            with tempfile.TemporaryDirectory(prefix="shellworks-") as root:
                run(Workshop(argv, root))
        except subprocess.TimeoutExpired:
            results.append({"name": name, "ok": False, "detail": "The shell did not finish in time."})
        except (AssertionError, OSError) as exc:
            results.append({"name": name, "ok": False, "detail": str(exc)})
        else:
            results.append({"name": name, "ok": True, "detail": ""})
    return {"format": FORMAT, "lesson": lesson, "cases": results}


class BuildError(Exception):
    def __init__(self, message, diagnostics=""):
        super().__init__(message)
        self.diagnostics = diagnostics


def check_project(lesson, executable, sources, build_dir):
    if executable is not None:
        return run_lesson(lesson, [str(executable)])
    for source in sources:
        if not source.is_file():
            raise BuildError("C source not found: " + str(source),
                             "Save your code as shell.c or start the checker with --source path/to/main.c.")

    with tempfile.TemporaryDirectory(prefix="shellworks-build-") as directory:
        binary = str(Path(directory) / "myshell")
        try:
            compiler = shlex.split(os.environ.get("CC") or "cc")
            flags = shlex.split(os.environ.get("CFLAGS", ""))
            libraries = shlex.split(os.environ.get("LDLIBS", ""))
        except ValueError as exc:
            raise BuildError("Check the quoting in CC, CFLAGS, or LDLIBS.", str(exc)) from exc
        command = [*compiler, "-std=c11", "-Wall", "-Wextra", "-g", *flags,
                   *(str(source) for source in sources), *libraries, "-o", binary]
        try:
            build = subprocess.run(command, cwd=build_dir, stdin=subprocess.DEVNULL,
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=30)
        except OSError as exc:
            raise BuildError("Could not start the C compiler.", str(exc)) from exc
        except subprocess.TimeoutExpired as exc:
            raise BuildError("Compilation took longer than 30 seconds.") from exc
        diagnostics = build.stdout.decode(errors="replace").strip()
        if len(diagnostics) > 12000:
            diagnostics = diagnostics[:12000] + "\n… compiler output truncated"
        if build.returncode != 0:
            raise BuildError("Compilation failed. Fix the errors and run the checks again.", diagnostics)
        report = run_lesson(lesson, [binary])
        if diagnostics:
            report["build_output"] = diagnostics
        return report


class Handler(SimpleHTTPRequestHandler):
    assets = {"/", "/index.html", "/style.css", "/app.js", "/lessons.js",
              "/starter.c", "/check.py", "/shellworks.zip"}

    def __init__(self, *args, directory, check, lock, **kwargs):
        self.check = check
        self.lock = lock
        super().__init__(*args, directory=directory, **kwargs)

    def do_GET(self):
        if self.path not in self.assets:
            self.send_error(404)
            return
        super().do_GET()

    def do_HEAD(self):
        if self.path not in self.assets:
            self.send_error(404)
            return
        super().do_HEAD()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; object-src 'none'; frame-ancestors 'none'")
        super().end_headers()

    def json_response(self, code, body):
        payload = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self):
        prefix = "/api/check/"
        host = "127.0.0.1:" + str(self.server.server_port)
        lesson = self.path[len(prefix):]
        if self.headers.get("Host") != host or self.headers.get("Origin") != "http://" + host or \
                self.headers.get("X-Shellworks-Check") != "1":
            self.json_response(403, {"error": "Open the loopback address printed by the checker."})
        elif not self.path.startswith(prefix) or lesson not in CASES:
            self.json_response(404, {"error": "Unknown lesson."})
        elif not self.lock.acquire(blocking=False):
            self.json_response(409, {"error": "Another check is already running."})
        else:
            try:
                self.json_response(200, self.check(lesson))
            except BuildError as exc:
                self.json_response(422, {"error": str(exc), "diagnostics": exc.diagnostics})
            finally:
                self.lock.release()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    project = parser.add_mutually_exclusive_group()
    project.add_argument("--exe", type=Path, help="use an executable you build yourself")
    project.add_argument("--source", type=Path, action="append", help="C source file, repeat for multiple files (default: shell.c)")
    parser.add_argument("--lesson", choices=CASES.keys(), help="run one lesson in the terminal")
    parser.add_argument("--report", type=Path, help="write a JSON report even when checks fail")
    parser.add_argument("--serve", action="store_true", help="open the workshop even with --exe")
    parser.add_argument("--no-browser", action="store_true", help="print the local address without opening a browser")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--list", action="store_true", help="list lesson IDs")
    args = parser.parse_args()
    if args.list:
        print("\n".join(CASES))
        return 0
    executable = args.exe.expanduser().absolute() if args.exe else None
    if executable and (not executable.is_file() or not os.access(executable, os.X_OK)):
        parser.error("--exe must point to an executable file. Compile your shell first.")
    directory = Path(__file__).resolve().parent
    build_dir = Path.cwd()
    sources = [source.expanduser().absolute() for source in args.source or [Path("shell.c")]]
    check = partial(check_project, executable=executable, sources=sources, build_dir=build_dir)
    has_workshop = (directory / "index.html").is_file()
    if args.serve or (has_workshop and not (args.lesson or args.report or executable)):
        if not has_workshop:
            parser.error("--serve requires the full workshop download. Use --lesson with the standalone checker.")
        handler = partial(Handler, directory=directory, check=check, lock=threading.Lock())
        try:
            with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
                address = "http://127.0.0.1:" + str(server.server_port) + "/"
                print("Shellworks is ready at " + address, flush=True)
                if not args.no_browser:
                    threading.Thread(target=webbrowser.open, args=(address,), daemon=True).start()
                server.serve_forever()
        except KeyboardInterrupt:
            return 0
        except OSError as exc:
            parser.error(str(exc))
    try:
        report = check(args.lesson or "prompt")
    except BuildError as exc:
        print(str(exc), file=sys.stderr)
        if exc.diagnostics:
            print(exc.diagnostics, file=sys.stderr)
        return 2
    if report.get("build_output"):
        print(report["build_output"], file=sys.stderr)
    for item in report["cases"]:
        print(("PASS " if item["ok"] else "FAIL ") + item["name"])
        if item["detail"]:
            print("     " + item["detail"].replace("\n", "\n     "))
    if args.report:
        args.report.write_text(json.dumps(report, indent=2) + "\n")
        print("Report written to " + str(args.report))
    passed = sum(item["ok"] for item in report["cases"])
    print(str(passed) + " of " + str(len(report["cases"])) + " checks passed")
    return 0 if passed == len(report["cases"]) else 1


if __name__ == "__main__":
    sys.exit(main())
